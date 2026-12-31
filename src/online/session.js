import {
  DEFAULT_ROUNDS_PER_PLAYER,
  MAX_MESSAGE_LENGTH,
  ROLE_SCAMMER,
  ROLE_VICTIM,
  clampRoundsPerPlayer,
  createMatch,
  createRoundState,
  isMatchComplete,
  recordRound,
  scenarioFromVictimBundle,
  summarizeRound,
} from '../engine/twoPlayer.js';
import {
  MSG,
  applyVerifierMessage,
  buildOnlineRoundSetup,
  buildStateSyncMessage,
  createInitialPublicState,
  generateRoomCode,
  lobbyConfig,
  normalizeRoomCode,
  sanitizeName,
  shuffledCopy,
  toPublicRoundState,
} from './protocol.js';

/**
 * The online two-player game session. It is transport-agnostic: the PeerJS transport is
 * injected (transportFactory) so the whole protocol can be exercised in Node with a fake
 * transport. React renders the immutable view returned by getView().
 *
 * Roles:
 *   host  = p1, owns the match/config, always picks the scenario
 *   guest = p2
 * For every round the victim's device is the verifier (it holds the victim bundle and runs
 * leak/request checks); the scammer's device only ever receives the scammer bundle, the public
 * round state (counts, not values) and, once the round is over, the full reveal summary.
 */
export class OnlineSession {
  constructor({
    role,
    name,
    roomCode,
    scenarios = [],
    transportFactory,
    onChange,
    rng = Math.random,
  } = {}) {
    if (role !== 'host' && role !== 'guest') throw new Error('role must be host or guest');
    if (typeof transportFactory !== 'function') throw new Error('transportFactory is required');

    this.role = role;
    this.localId = role === 'host' ? 'p1' : 'p2';
    this.name = sanitizeName(name);
    this.roomCode = normalizeRoomCode(roomCode);
    this.scenarios = scenarios;
    this.transportFactory = transportFactory;
    this.onChange = onChange;
    this.rng = rng;

    this.destroyed = false;
    this.transport = null;
    this.hasJoinedOnce = false;
    this.roundSeq = 0;
    this.matchCounter = 0;

    this.state = {
      status: 'starting',
      errorCode: null,
      disconnectReason: null,
      phase: 'lobby',
      hostName: role === 'host' ? this.name : '',
      guestName: '',
      guestJoined: false,
      config: {
        roundsPerPlayer: DEFAULT_ROUNDS_PER_PLAYER,
        startScammerId: 'p1',
        strictMode: true,
      },
      match: null,
      round: null,
      summary: null,
    };

    this._startTransport();
  }

  /* ------------------------------------------------------------------ */
  /* Transport plumbing                                                 */
  /* ------------------------------------------------------------------ */

  _startTransport() {
    this.transport?.destroy?.();
    this.transport = this.transportFactory({
      role: this.role,
      roomCode: this.roomCode,
      onEvent: (event) => this._onTransportEvent(event),
    });
  }

  _onTransportEvent(event) {
    if (this.destroyed || !event) return;
    switch (event.type) {
      case 'open': {
        if (this.state.status === 'connected') break;
        this.state.status = 'open';
        this.state.errorCode = null;
        this._emit();
        break;
      }
      case 'connected': {
        this.state.status = 'connected';
        this.state.errorCode = null;
        this.state.disconnectReason = null;
        if (this.role === 'guest') {
          const type = this.hasJoinedOnce ? MSG.REJOIN : MSG.JOIN;
          this._send({ type, name: this.name });
        }
        this._emit();
        break;
      }
      case 'disconnected': {
        this.state.status = 'disconnected';
        this.state.disconnectReason = event.reason || 'closed';
        this._emit();
        break;
      }
      case 'error': {
        this.state.status = 'error';
        this.state.errorCode = event.code || 'unknown';
        this._emit();
        break;
      }
      case 'message': {
        this._handleMessage(event.message);
        break;
      }
      default:
        break;
    }
  }

  _send(message) {
    if (this.destroyed || !this.transport) return false;
    try {
      return this.transport.send(message) !== false;
    } catch {
      return false;
    }
  }

  _emit() {
    if (this.destroyed) return;
    this.onChange?.(this.getView());
  }

  /* ------------------------------------------------------------------ */
  /* Views                                                              */
  /* ------------------------------------------------------------------ */

  getView() {
    const s = this.state;
    const r = s.round;
    const inRound = s.phase === 'round' && r;
    return {
      role: this.role,
      localId: this.localId,
      name: this.name,
      roomCode: this.roomCode,
      status: s.status,
      errorCode: s.errorCode,
      disconnectReason: s.disconnectReason,
      phase: s.phase,
      hostName: s.hostName,
      guestName: s.guestName,
      guestJoined: s.guestJoined,
      config: { ...s.config },
      match: s.match,
      summary: s.summary,
      round: inRound
        ? {
            seq: r.seq,
            roundInfo: r.roundInfo,
            localRole: r.localRole,
            guestRole: r.guestRole,
            // Each peer only ever receives/keeps the bundle for its own role.
            victimBundle: r.localRole === ROLE_VICTIM ? r.victimBundle : null,
            scammerBundle: r.localRole === ROLE_SCAMMER ? r.scammerBundle : null,
            orderedFacts: r.localRole === ROLE_VICTIM ? r.orderedFacts : [],
            publicState: r.publicState,
          }
        : null,
    };
  }

  _lobbyConfig() {
    return lobbyConfig({
      hostName: this.state.hostName,
      guestName: this.state.guestName,
      config: this.state.config,
    });
  }

  _sendLobby() {
    this._send({ type: MSG.LOBBY, config: this._lobbyConfig() });
  }

  /* ------------------------------------------------------------------ */
  /* Host actions                                                       */
  /* ------------------------------------------------------------------ */

  updateConfig(patch = {}) {
    if (this.role !== 'host' || this.state.phase !== 'lobby') return;
    const c = this.state.config;
    this.state.config = {
      roundsPerPlayer:
        patch.roundsPerPlayer !== undefined ? clampRoundsPerPlayer(patch.roundsPerPlayer) : c.roundsPerPlayer,
      startScammerId:
        patch.startScammerId === 'p2' ? 'p2' : patch.startScammerId === 'p1' ? 'p1' : c.startScammerId,
      strictMode: patch.strictMode !== undefined ? !!patch.strictMode : c.strictMode,
    };
    this._sendLobby();
    this._emit();
  }

  _newMatch() {
    this.matchCounter += 1;
    const match = createMatch({
      players: {
        p1: { name: this.state.hostName },
        p2: { name: this.state.guestName },
      },
      roundsPerPlayer: this.state.config.roundsPerPlayer,
      startScammerId: this.state.config.startScammerId,
      strictMode: this.state.config.strictMode,
    });
    return { ...match, matchId: `${this.roomCode}-m${this.matchCounter}` };
  }

  startMatch() {
    if (this.role !== 'host' || this.state.phase !== 'lobby') return { ok: false, error: 'not-in-lobby' };
    if (!this.state.guestName || !this.state.guestJoined) return { ok: false, error: 'waiting-for-guest' };
    if (!this.state.hostName) return { ok: false, error: 'missing-name' };
    if (this.state.hostName === this.state.guestName) return { ok: false, error: 'same-name' };
    this.state.match = this._newMatch();
    this.state.summary = null;
    this.state.round = null;
    this.state.phase = 'pick';
    this._emit();
    return { ok: true };
  }

  pickScenario(scenarioId) {
    if (this.role !== 'host' || this.state.phase !== 'pick' || !this.state.match) {
      return { ok: false, error: 'not-picking' };
    }
    const scenario = this.scenarios.find((s) => s.id === scenarioId);
    if (!scenario) return { ok: false, error: 'scenario-not-found' };
    const setup = buildOnlineRoundSetup({ scenario, match: this.state.match });
    const round = {
      seq: ++this.roundSeq,
      matchId: this.state.match.matchId,
      roundInfo: setup.roundInfo,
      localRole: setup.hostRole,
      guestRole: setup.guestRole,
      // Safe guest-scoped setup is cached only when the guest is the scammer.
      guestSetup: setup.guestRole === ROLE_SCAMMER ? setup.guestMessage : null,
      guestVictimScenarioId: setup.guestRole === ROLE_VICTIM ? scenario.id : null,
      publicState: setup.initialPublicState,
      rawState: null,
      scenario: null,
      victimBundle: null,
      scammerBundle: null,
      orderedFacts: [],
    };

    if (setup.hostRole === ROLE_VICTIM) {
      round.victimBundle = setup.hostBundle.bundle;
      round.scenario = scenarioFromVictimBundle(round.victimBundle);
      round.rawState = createRoundState(round.scenario, {
        strictMode: setup.strictMode,
        maxMessages: setup.maxMessages,
      });
      round.orderedFacts = shuffledCopy(round.victimBundle.card?.facts || [], this.rng);
      round.publicState = toPublicRoundState(round.rawState);
    } else {
      round.scammerBundle = setup.hostBundle.bundle;
    }

    const sent = this._send(setup.guestMessage);
    this.state.round = round;
    this.state.summary = null;
    this.state.phase = 'round';
    this._emit();
    return { ok: true, sent };
  }

  /** Host-only: leave the summary for the next scenario picker, or reveal the final result. */
  advanceFromSummary() {
    if (this.role !== 'host' || this.state.phase !== 'summary' || !this.state.match) return;
    if (isMatchComplete(this.state.match)) {
      this.state.phase = 'result';
      this.state.round = null;
      this._send({ type: MSG.RESULT, match: this.state.match });
    } else {
      this.state.phase = 'pick';
      this.state.round = null;
    }
    this._emit();
  }

  rematch() {
    if (this.role !== 'host' || this.state.phase !== 'result' || !this.state.match) return;
    this.state.match = this._newMatch();
    this.state.summary = null;
    this.state.round = null;
    this.state.phase = 'pick';
    this._emit();
  }

  editConfig() {
    if (this.role !== 'host' || this.state.phase !== 'result') return;
    this.state.match = null;
    this.state.summary = null;
    this.state.round = null;
    this.state.phase = 'lobby';
    this._sendLobby();
    this._emit();
  }

  /* ------------------------------------------------------------------ */
  /* Shared actions                                                     */
  /* ------------------------------------------------------------------ */

  sendChat(rawText) {
    if (this.state.phase !== 'round' || !this.state.round) return false;
    const text = String(rawText ?? '').trim().slice(0, MAX_MESSAGE_LENGTH);
    if (!text) return false;
    const round = this.state.round;
    if (!round.publicState || round.publicState.ended) return false;

    if (round.localRole === ROLE_SCAMMER) {
      if (round.publicState.turn !== ROLE_SCAMMER) return false;
      if (round.publicState.scammerMessagesLeft <= 0) return false;
      // The scammer device only sends the raw text; the victim device verifies it.
      return this._send({ type: MSG.CHAT, text });
    }

    // Victim device = verifier: process locally, then send the public result to the scammer.
    if (!round.rawState || !round.scenario) return false;
    if (round.rawState.turn !== ROLE_VICTIM) return false;
    if (round.rawState.victimMessagesLeft <= 0) return false;
    return this._applyToVerifierRound(ROLE_VICTIM, text);
  }

  reconnect() {
    if (this.destroyed) return;
    this.state.errorCode = null;
    this.state.status = 'reconnecting';
    this._emit();
    try {
      this.transport?.reconnect?.();
    } catch {
      this.state.status = 'error';
      this.state.errorCode = 'network';
      this._emit();
    }
  }

  /** Host-only: abandon a room code that is already taken on the broker and start over. */
  regenerateRoomCode() {
    if (this.role !== 'host' || this.state.phase !== 'lobby' || this.state.guestJoined) return;
    this.roomCode = generateRoomCode(this.rng);
    this.roundSeq = 0;
    this.state.status = 'starting';
    this.state.errorCode = null;
    this.state.disconnectReason = null;
    this.state.guestName = '';
    this._startTransport();
    this._emit();
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    try {
      this.transport?.destroy?.();
    } catch {
      /* ignore */
    }
    this.transport = null;
  }

  /* ------------------------------------------------------------------ */
  /* Incoming messages                                                  */
  /* ------------------------------------------------------------------ */

  _handleMessage(msg) {
    if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') return;
    if (this.role === 'host') this._handleHostMessage(msg);
    else this._handleGuestMessage(msg);
  }

  _handleHostMessage(msg) {
    switch (msg.type) {
      case MSG.JOIN: {
        if (this.state.phase !== 'lobby' || this.state.match) {
          this._send({ type: MSG.ROOM_FULL });
          return;
        }
        this.state.guestName = sanitizeName(msg.name, 'اللاعب الثاني');
        this.state.guestJoined = true;
        this._sendLobby();
        this._emit();
        return;
      }
      case MSG.REJOIN: {
        if (!this.state.guestName) {
          this.state.guestName = sanitizeName(msg.name, 'اللاعب الثاني');
        }
        this.state.guestJoined = true;
        this._send(this._snapshotForGuest());
        this._emit();
        return;
      }
      case MSG.CHAT: {
        // The host is the verifier only when the host is the victim this round.
        const round = this.state.round;
        if (this.state.phase !== 'round' || !round) return;
        if (round.localRole !== ROLE_VICTIM || !round.rawState) return;
        if (round.rawState.ended) {
          this._resyncVerifierRound();
          return;
        }
        if (round.rawState.turn !== ROLE_SCAMMER) {
          this._resyncVerifierRound();
          return;
        }
        const text = String(msg.text ?? '').trim().slice(0, MAX_MESSAGE_LENGTH);
        if (!text) return;
        this._applyToVerifierRound(ROLE_SCAMMER, text);
        return;
      }
      case MSG.ROUND_SYNC: {
        // The host is the scammer when the guest is the victim/verifier.
        this._receiveRoundSync(msg);
        return;
      }
      default:
        return;
    }
  }

  _handleGuestMessage(msg) {
    switch (msg.type) {
      case MSG.LOBBY: {
        this._applyLobby(msg.config);
        return;
      }
      case MSG.ROOM_FULL: {
        this.state.status = 'error';
        this.state.errorCode = 'room-full';
        this._emit();
        return;
      }
      case MSG.CHAT: {
        // The guest is the verifier when the guest is the victim this round.
        const round = this.state.round;
        if (this.state.phase !== 'round' || !round) return;
        if (round.localRole !== ROLE_VICTIM || !round.rawState) return;
        if (round.rawState.ended) {
          this._resyncVerifierRound();
          return;
        }
        if (round.rawState.turn !== ROLE_SCAMMER) {
          this._resyncVerifierRound();
          return;
        }
        const text = String(msg.text ?? '').trim().slice(0, MAX_MESSAGE_LENGTH);
        if (!text) return;
        this._applyToVerifierRound(ROLE_SCAMMER, text);
        return;
      }
      case MSG.ROUND_SETUP: {
        this._guestEnterRound(msg);
        return;
      }
      case MSG.ROUND_SYNC: {
        this._receiveRoundSync(msg);
        return;
      }
      case MSG.RESULT: {
        if (!msg.match) return;
        this._markJoined();
        this.state.match = msg.match;
        this.state.round = null;
        this.state.summary = null;
        this.state.phase = 'result';
        this._emit();
        return;
      }
      case MSG.STATE_SYNC: {
        this._handleStateSync(msg);
        return;
      }
      default:
        return;
    }
  }

  _markJoined() {
    this.state.guestJoined = true;
    this.hasJoinedOnce = true;
  }

  _applyLobby(config = {}) {
    this._markJoined();
    this.state.hostName = sanitizeName(config.hostName, 'المضيف');
    this.state.guestName = sanitizeName(config.guestName, this.name);
    this.state.config = {
      roundsPerPlayer: clampRoundsPerPlayer(config.roundsPerPlayer),
      startScammerId: config.startScammerId === 'p2' ? 'p2' : 'p1',
      strictMode: config.strictMode !== false,
    };
    this.state.match = null;
    this.state.round = null;
    this.state.summary = null;
    this.state.phase = 'lobby';
    this._emit();
  }

  /* ------------------------------------------------------------------ */
  /* Round lifecycle                                                    */
  /* ------------------------------------------------------------------ */

  _guestEnterRound(msg) {
    this._markJoined();
    const role = msg.role === ROLE_VICTIM ? ROLE_VICTIM : ROLE_SCAMMER;
    const match = msg.match;
    const roundInfo = msg.roundInfo;
    if (!match || !roundInfo) return;
    const strictMode = msg.strictMode !== false && match.strictMode !== false;
    const maxMessages = msg.maxMessages;

    const round = {
      seq: ++this.roundSeq,
      matchId: match.matchId ?? null,
      roundInfo,
      localRole: role,
      guestRole: role,
      publicState: null,
      rawState: null,
      scenario: null,
      victimBundle: null,
      scammerBundle: null,
      orderedFacts: [],
    };

    if (role === ROLE_VICTIM) {
      if (!msg.victimBundle) return;
      round.victimBundle = msg.victimBundle;
      round.scenario = scenarioFromVictimBundle(msg.victimBundle);
      round.rawState = createRoundState(round.scenario, { strictMode, maxMessages });
      round.orderedFacts = shuffledCopy(msg.victimBundle.card?.facts || [], this.rng);
      round.publicState = toPublicRoundState(round.rawState);
    } else {
      if (!msg.scammerBundle) return;
      round.scammerBundle = msg.scammerBundle;
      round.publicState =
        msg.initialPublicState || createInitialPublicState({ maxMessages, strictMode });
    }

    this.state.match = match;
    this.state.round = round;
    this.state.summary = null;
    this.state.phase = 'round';
    this._emit();
  }

  _handleStateSync(msg) {
    this._markJoined();
    const phase = msg.phase;

    if (phase === 'lobby') {
      this._applyLobby(msg.config);
      return;
    }

    if (phase === 'result' && msg.match) {
      this.state.match = msg.match;
      this.state.round = null;
      this.state.summary = null;
      this.state.phase = 'result';
      this._emit();
      return;
    }

    if (phase === 'summary' && msg.match && msg.summary) {
      const localCount = this.state.match?.rounds?.length || 0;
      const remoteCount = msg.match.rounds?.length || 0;
      const verifierRound =
        this.state.round && this.state.round.rawState && this.state.round.matchId === msg.match.matchId
          ? this.state.round
          : null;
      if (!verifierRound || remoteCount > localCount) {
        this.state.match = msg.match;
        this.state.summary = msg.summary;
      }
      this.state.phase = 'summary';
      if (!verifierRound) {
        this.state.round = null;
      } else if (!this.state.summary) {
        this.state.summary = msg.summary;
      }
      this._emit();
      return;
    }

    if (phase === 'round' && msg.roundSetup && msg.match) {
      const setup = msg.roundSetup;
      const existing = this.state.round;
      const isSameVerifierRound =
        existing &&
        existing.localRole === ROLE_VICTIM &&
        existing.rawState &&
        existing.scenario &&
        this.state.match?.matchId === msg.match.matchId &&
        existing.matchId === msg.match.matchId &&
        existing.roundInfo?.roundNumber === setup.roundInfo?.roundNumber;
      if (isSameVerifierRound) {
        // The victim device is the verifier: keep its local state as the source of truth.
        existing.publicState = toPublicRoundState(existing.rawState);
        if ((msg.match.rounds?.length || 0) > (this.state.match?.rounds?.length || 0)) {
          this.state.match = msg.match;
        }
        this.state.phase = existing.rawState.ended && this.state.summary ? 'summary' : 'round';
        const summary = existing.rawState.ended
          ? summarizeRound(existing.scenario, existing.rawState)
          : null;
        this._sendRoundSync(existing, summary);
        this._emit();
        return;
      }

      this._guestEnterRound({ ...setup, type: MSG.ROUND_SETUP, match: msg.match });
      const round = this.state.round;
      if (!round) return;
      if (round.localRole === ROLE_SCAMMER && msg.publicState) {
        round.publicState = msg.publicState;
        this._emit();
      }
      return;
    }
  }

  _sendRoundSync(round, summary = null) {
    const message = { type: MSG.ROUND_SYNC, publicState: round.publicState };
    if (summary) message.summary = summary;
    return this._send(message);
  }

  _resyncVerifierRound() {
    const round = this.state.round;
    if (!round || !round.rawState || !round.publicState) return;
    const summary = round.rawState.ended ? summarizeRound(round.scenario, round.rawState) : null;
    this._sendRoundSync(round, summary);
  }

  /**
   * Process a message on the victim's device (verifier), broadcast the public result to the
   * other device, and record the round locally if it just ended.
   */
  _applyToVerifierRound(role, text) {
    const round = this.state.round;
    if (!round || !round.rawState || !round.scenario) return false;
    const outcome = applyVerifierMessage({
      state: round.rawState,
      scenario: round.scenario,
      role,
      text,
    });
    if (!outcome.ok) return false;

    round.rawState = outcome.state;
    round.publicState = outcome.publicState;
    const ended = outcome.state.ended;
    const rawSummary = ended ? outcome.summary : null;

    this._sendRoundSync(round, rawSummary);

    if (ended) {
      const recordedMatch = recordRound(this.state.match, rawSummary);
      const recordedSummary = recordedMatch.rounds[recordedMatch.rounds.length - 1];
      this.state.match = recordedMatch;
      this.state.summary = recordedSummary;
      this.state.phase = 'summary';
      // The round (with the private state) is kept internally for a possible rejoin resync.
    }
    this._emit();
    return true;
  }

  /** Scammer device receives the public state (and, once the round ends, the reveal summary). */
  _receiveRoundSync(msg) {
    if (this.state.phase !== 'round' || !this.state.round) return;
    const round = this.state.round;
    if (round.localRole !== ROLE_SCAMMER) return;
    if (!msg.publicState || typeof msg.publicState !== 'object') return;
    round.publicState = msg.publicState;
    if (msg.summary) {
      const recordedMatch = recordRound(this.state.match, msg.summary);
      this.state.match = recordedMatch;
      this.state.summary = recordedMatch.rounds[recordedMatch.rounds.length - 1];
      this.state.phase = 'summary';
    }
    this._emit();
  }

  /* ------------------------------------------------------------------ */
  /* Reconnect snapshot (host → rejoining guest)                        */
  /* ------------------------------------------------------------------ */

  _snapshotForGuest() {
    const s = this.state;
    const config = this._lobbyConfig();
    if (s.phase === 'round' && s.round) {
      let guestSetup = s.round.guestSetup;
      if (!guestSetup && s.round.guestVictimScenarioId) {
        // Rebuild the victim-scoped setup (guest is the victim in this round).
        const scenario = this.scenarios.find((sc) => sc.id === s.round.guestVictimScenarioId);
        if (scenario) {
          guestSetup = buildOnlineRoundSetup({ scenario, match: s.match }).guestMessage;
        }
      }
      return buildStateSyncMessage({
        phase: 'round',
        config,
        match: s.match,
        round: { guestSetup, publicState: s.round.publicState },
        summary: null,
      });
    }
    return buildStateSyncMessage({
      phase: s.phase,
      config,
      match: s.match,
      round: null,
      summary: s.summary,
    });
  }
}
