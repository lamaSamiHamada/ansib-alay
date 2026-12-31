import { Peer } from 'peerjs';
import { normalizeRoomCode, peerIdForRoom } from './protocol.js';

/**
 * Thin PeerJS wrapper for the online mode. PeerJS is bundled from npm (no CDN) and uses its
 * default free public broker (0.peerjs.com) only to introduce the two browsers; chat and all
 * game data travel directly over the WebRTC data channel between the two devices.
 *
 * Events emitted to the session:
 *   { type: 'open' }                          our peer id is registered on the broker
 *   { type: 'connected' }                     a data channel to the other device is open
 *   { type: 'message', message }              JSON message from the other device
 *   { type: 'disconnected', reason }          an established data channel was lost
 *   { type: 'error', code }                   fatal setup error (room not found, network, ...)
 *
 * The returned transport: { send(message), reconnect(), destroy() }.
 */
export function createOnlineTransport({ role, roomCode, onEvent }) {
  const isHost = role === 'host';
  const hostPeerId = peerIdForRoom(normalizeRoomCode(roomCode));
  const emit = (event) => {
    if (!destroyed) onEvent?.(event);
  };

  let peer = null;
  let conn = null;
  let destroyed = false;
  let everConnected = false;

  function detachConnection(connection) {
    if (!connection) return;
    try {
      // PeerJS connections are EventEmitters; handlers also guard on `conn`, so this is best-effort.
      connection.removeAllListeners?.();
    } catch {
      /* ignore */
    }
  }

  function attachConnection(connection) {
    conn = connection;

    connection.on('open', () => {
      if (destroyed || conn !== connection) return;
      everConnected = true;
      emit({ type: 'connected' });
    });

    connection.on('data', (data) => {
      if (destroyed || conn !== connection) return;
      emit({ type: 'message', message: data });
    });

    const handleGone = (reason) => {
      if (conn !== connection) return;
      conn = null;
      detachConnection(connection);
      if (destroyed) return;
      if (everConnected) emit({ type: 'disconnected', reason });
    };
    connection.on('close', () => handleGone('closed'));
    connection.on('error', (err) => handleGone(err?.type || 'connection-error'));
  }

  function connectAsGuest(localPeer) {
    if (destroyed || !localPeer || localPeer.destroyed || localPeer.disconnected) return;
    if (conn && conn.open) return;
    if (!localPeer.open) return; // 'open' event will call us again
    try {
      const connection = localPeer.connect(hostPeerId, { reliable: true, serialization: 'json' });
      attachConnection(connection);
    } catch {
      emit({ type: 'error', code: 'connect-failed' });
    }
  }

  function handlePeerError(localPeer, code) {
    if (code === 'peer-unavailable') {
      emit({ type: 'error', code: 'peer-unavailable' });
      return;
    }
    if (code === 'unavailable-id') {
      emit({ type: 'error', code: 'unavailable-id' });
      return;
    }
    if (code === 'browser-incompatible' || code === 'invalid-id' || code === 'invalid-key' || code === 'ssl-unavailable') {
      emit({ type: 'error', code });
      return;
    }
    // Network / server / socket errors: the broker connection dropped.
    if (!everConnected) {
      emit({ type: 'error', code: code || 'network' });
      return;
    }
    if (conn && conn.open) {
      // Direct data channel is still alive; try to restore the broker quietly.
      try {
        if (localPeer.disconnected && !localPeer.destroyed) localPeer.reconnect();
      } catch {
        /* ignore */
      }
      return;
    }
    emit({ type: 'disconnected', reason: code || 'network' });
    try {
      if (localPeer.disconnected && !localPeer.destroyed) localPeer.reconnect();
    } catch {
      /* ignore */
    }
  }

  function createPeerInstance() {
    if (destroyed) return;
    let localPeer;
    try {
      // Default PeerJS options: host 0.peerjs.com, secure 443, key 'peerjs'.
      localPeer = isHost ? new Peer(hostPeerId, { debug: 0 }) : new Peer({ debug: 0 });
    } catch {
      emit({ type: 'error', code: 'webrtc' });
      return;
    }
    peer = localPeer;

    localPeer.on('open', () => {
      if (destroyed || peer !== localPeer) return;
      emit({ type: 'open' });
      if (!isHost) connectAsGuest(localPeer);
    });

    if (isHost) {
      localPeer.on('connection', (incoming) => {
        if (destroyed || peer !== localPeer) return;
        // A reconnecting guest replaces a stale connection.
        if (conn) {
          const old = conn;
          conn = null;
          detachConnection(old);
          try {
            old.close();
          } catch {
            /* ignore */
          }
        }
        attachConnection(incoming);
      });
    }

    localPeer.on('disconnected', () => {
      if (destroyed || peer !== localPeer) return;
      // Lost the broker connection. Data channels may still work, so try to recover quietly.
      try {
        if (!localPeer.destroyed) localPeer.reconnect();
      } catch {
        /* ignore */
      }
      if (!(conn && conn.open)) emit({ type: 'disconnected', reason: 'signaling' });
    });

    localPeer.on('error', (err) => {
      if (destroyed || peer !== localPeer) return;
      handlePeerError(localPeer, err?.type);
    });
  }

  function send(message) {
    if (destroyed || !conn || !conn.open) return false;
    try {
      conn.send(message);
      return true;
    } catch {
      return false;
    }
  }

  function reconnect() {
    if (destroyed) return;
    if (!peer || peer.destroyed) {
      peer = null;
      conn = null;
      createPeerInstance();
      return;
    }
    if (peer.disconnected) {
      try {
        peer.reconnect();
        return;
      } catch {
        /* fall through to a fresh peer below */
      }
    }
    if (!isHost) {
      if (conn && conn.open) return;
      if (!peer.open) {
        // Still connecting: when 'open' fires it will create the connection.
        return;
      }
      connectAsGuest(peer);
    }
    // Host: wait for the guest to reconnect; its rejoin triggers the state sync.
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    const oldConn = conn;
    conn = null;
    detachConnection(oldConn);
    try {
      oldConn?.close();
    } catch {
      /* ignore */
    }
    const oldPeer = peer;
    peer = null;
    try {
      oldPeer?.destroy();
    } catch {
      /* ignore */
    }
  }

  createPeerInstance();

  const api = { send, reconnect, destroy };
  // Dev-server only helper so end-to-end tests can drop the real data channel and exercise reconnect.
  if (import.meta.env.DEV) {
    api.debugClose = () => {
      try {
        conn?.close();
      } catch (err) {
        console.warn('debugClose failed', err);
      }
    };
  }
  return api;
}
