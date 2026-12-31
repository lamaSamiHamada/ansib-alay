import { useEffect, useRef, useState } from 'react';
import {
  DEFAULT_ROUNDS_PER_PLAYER,
  MAX_ROUNDS_PER_PLAYER,
  MIN_ROUNDS_PER_PLAYER,
  ROLE_SCAMMER,
  ROLE_VICTIM,
  getCurrentRoundInfo,
  isMatchComplete,
  playerName,
} from '../engine/twoPlayer.js';
import { OnlineSession } from '../online/session.js';
import { createOnlineTransport } from '../online/transport.js';
import {
  generateRoomCode,
  isValidRoomCode,
  normalizeRoomCode,
  sanitizeName,
} from '../online/protocol.js';
import {
  Banner,
  ExitControl,
  FakeDataNotice,
  MatchResult,
  RoundScreen,
  RoundSummary,
  ScenarioPicker,
} from './ui.jsx';
import { SCENARIOS } from './scenarios.js';

const ROUND_OPTIONS = Array.from(
  { length: MAX_ROUNDS_PER_PLAYER - MIN_ROUNDS_PER_PLAYER + 1 },
  (_, i) => MIN_ROUNDS_PER_PLAYER + i,
);

const ERROR_MESSAGES = {
  'peer-unavailable': 'لم نجد غرفة بهذا الرمز. تأكد من الرمز وأن المضيف ما زال في الغرفة.',
  'unavailable-id': 'رمز الغرفة مستخدم حالياً على الخادم. ولّد رمزاً جديداً وحاول مجدداً.',
  'room-full': 'هذه الغرفة ممتلئة بلاعبَين بالفعل. اطلب من المضيف إنشاء غرفة جديدة.',
  network: 'تعذّر الاتصال بخادم الغرف. تأكد من اتصالك بالإنترنت ثم أعد المحاولة.',
  signaling: 'انقطع الاتصال بخادم الغرف. أعد المحاولة.',
  webrtc: 'متصفحك لا يدعم WebRTC المطلوب للعب أونلاين.',
  'browser-incompatible': 'متصفحك لا يدعم الاتصال المباشر (WebRTC) المطلوب للعب أونلاين.',
  'connect-failed': 'فشل إنشاء الاتصال المباشر مع الطرف الآخر. أعد المحاولة.',
  unknown: 'حدث خطأ غير متوقع في الاتصال. أعد المحاولة.',
};

function errorMessage(code) {
  return ERROR_MESSAGES[code] || ERROR_MESSAGES.unknown;
}

function PageWrap({ children, wide = false }) {
  return (
    <div className="min-h-screen p-3 md:p-6">
      <div className={`${wide ? 'max-w-4xl' : 'max-w-2xl'} mx-auto`}>{children}</div>
    </div>
  );
}

async function copyText(text) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall back below (file:// or denied clipboard) */
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

/* ------------------------------------------------------------------ */
/* Entry (create room / join with code)                               */
/* ------------------------------------------------------------------ */

function EntryScreen({ onExit, onCreate, onJoin }) {
  const [tab, setTab] = useState('host');
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [hostCode] = useState(() => generateRoomCode());

  function handleSubmit(e) {
    e.preventDefault();
    const cleanName = sanitizeName(name);
    if (!cleanName) {
      setError('اكتب اسمك أولاً.');
      return;
    }
    if (tab === 'host') {
      setError('');
      onCreate(cleanName, hostCode);
      return;
    }
    const normalized = normalizeRoomCode(code);
    if (!isValidRoomCode(normalized)) {
      setError('رمز الغرفة 6 حروف إنجليزية (بدون أرقام وبدون I أو O). تأكد من الرمز الذي نسخه لك المضيف.');
      return;
    }
    setError('');
    onJoin(cleanName, normalized);
  }

  const tabClass = (active) =>
    `tap-target flex-1 rounded-2xl px-4 py-3 text-sm font-extrabold transition border ${
      active
        ? 'bg-amber-400 text-slate-950 border-amber-300'
        : 'bg-slate-900/60 text-slate-300 border-white/10 hover:border-white/20'
    }`;

  return (
    <PageWrap>
      <div className="flex items-center justify-between gap-2 mb-3">
        <button
          type="button"
          onClick={onExit}
          className="tap-target inline-flex items-center text-slate-300 hover:text-white text-sm -mr-2 px-2"
        >
          ← الأوضاع
        </button>
      </div>
      <div className="flex items-center gap-3 mb-2">
        <div className="w-12 h-12 rounded-2xl bg-teal-500/15 border border-teal-400/25 flex items-center justify-center text-2xl shrink-0">🌐</div>
        <div>
          <h1 className="text-2xl md:text-3xl font-extrabold">لاعبان — أونلاين</h1>
          <p className="text-xs md:text-sm text-slate-400 leading-6">
            جهازان متصلان عبر الإنترنت، غرفة برمز من 6 حروف. المضيف يختار السيناريو، والتحقق يتم على جهاز الضحية.
          </p>
        </div>
      </div>

      <FakeDataNotice className="mb-4" />

      <form onSubmit={handleSubmit} className="glass rounded-3xl p-5 md:p-7 space-y-5" noValidate>
        <div className="flex gap-2" role="tablist" aria-label="طريقة اللعب">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'host'}
            onClick={() => {
              setTab('host');
              setError('');
            }}
            className={tabClass(tab === 'host')}
          >
            🏠 إنشاء غرفة
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'guest'}
            onClick={() => {
              setTab('guest');
              setError('');
            }}
            className={tabClass(tab === 'guest')}
          >
            🔑 الانضمام برمز
          </button>
        </div>

        <label className="block">
          <span className="block text-sm font-bold text-slate-200 mb-2">اسمك</span>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={24}
            placeholder="مثال: سالم"
            autoComplete="off"
            data-testid="online-name"
            className="w-full bg-slate-900/80 border border-white/10 rounded-2xl px-4 py-3 text-base focus:outline-none focus:border-amber-400/60"
          />
        </label>

        {tab === 'host' ? (
          <div className="rounded-2xl border border-white/10 bg-slate-900/50 p-4 text-xs leading-6 text-slate-300">
            <div className="font-bold text-slate-100 text-sm mb-1">🏠 أنت المضيف</div>
            <p>
              سننشئ غرفة برمز من 6 حروف، وتُرسل الرمز لصديقك لينضم من جهازه. أنت من يختار السيناريوهات
              ويبدأ الجولات، والأدوار تتبدل بعد كل جولة.
            </p>
          </div>
        ) : (
          <label className="block">
            <span className="block text-sm font-bold text-slate-200 mb-2">رمز الغرفة</span>
            <input
              value={code}
              onChange={(e) => setCode(normalizeRoomCode(e.target.value).slice(0, 6))}
              maxLength={6}
              placeholder="ABCDEF"
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
              dir="ltr"
              data-testid="online-code"
              className="w-full bg-slate-900/80 border border-white/10 rounded-2xl px-4 py-3 text-base text-center font-mono tracking-[0.35em] uppercase focus:outline-none focus:border-teal-400/60"
            />
            <span className="block text-[11px] text-slate-400 leading-5 mt-2">
              الرمز 6 حروف إنجليزية (بدون I أو O). اطلبه من المضيف.
            </span>
          </label>
        )}

        <p className="text-[11px] text-slate-400 leading-6">
          🔒 الاتصال مباشر بين الجهازين عبر WebRTC بعد تعريفهما من خادم PeerJS العام المجاني. لا تمرّ أي
          معلومات حساسة عبر الخادم؛ البطاقة الكاملة تُرسل لجهاز الضحية فقط، والنصاب لا يستلم إلا الغلاف العام.
        </p>

        {error && (
          <div role="alert" className="rounded-2xl border border-rose-400/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-100">
            {error}
          </div>
        )}

        <button
          type="submit"
          data-testid={tab === 'host' ? 'create-room' : 'join-room'}
          className={`tap-target w-full py-3.5 rounded-2xl font-extrabold text-lg transition shadow-lg ${
            tab === 'host'
              ? 'bg-amber-400 hover:bg-amber-300 text-slate-950 shadow-amber-900/20'
              : 'bg-teal-400 hover:bg-teal-300 text-slate-950 shadow-teal-900/20'
          }`}
        >
          {tab === 'host' ? 'إنشاء الغرفة' : 'الانضمام للغرفة'}
        </button>
      </form>
    </PageWrap>
  );
}

/* ------------------------------------------------------------------ */
/* Connection status screens                                          */
/* ------------------------------------------------------------------ */

function CenteredCard({ children }) {
  return (
    <div className="min-h-screen p-4 flex items-center justify-center">
      <div className="w-full max-w-md glass rounded-3xl p-6 md:p-7 text-center pop-in">{children}</div>
    </div>
  );
}

function ConnectingScreen({ view, onCancel }) {
  const isHost = view.role === 'host';
  const waitingForGuest = isHost && view.status === 'open';
  return (
    <CenteredCard>
      <div className="text-4xl mb-3">{waitingForGuest ? '⏳' : '🌐'}</div>
      <h1 className="text-xl font-extrabold mb-2">
        {waitingForGuest
          ? 'جارٍ تجهيز الغرفة...'
          : isHost
            ? 'جارٍ إنشاء الغرفة...'
            : 'جارٍ الانضمام إلى الغرفة...'}
      </h1>
      <p className="text-sm text-slate-300 leading-7 mb-1" data-testid="connecting-status">
        {waitingForGuest
          ? 'نتصل بخادم الغرف لتسجيل رمز الغرفة.'
          : isHost
            ? 'نتصل بخادم الغرف لتسجيل رمز الغرفة.'
            : `نتصل بخادم الغرف ثم نبحث عن الغرفة ${view.roomCode}.`}
      </p>
      {!isHost && (
        <p className="text-xs text-slate-400 leading-6 mb-4">قد يستغرق الاتصال بضع ثوانٍ حسب الشبكة.</p>
      )}
      <button
        type="button"
        onClick={onCancel}
        className="tap-target mt-5 w-full py-3 rounded-2xl bg-slate-800 hover:bg-slate-700 border border-white/10 font-bold transition"
      >
        ← إلغاء
      </button>
    </CenteredCard>
  );
}

function ErrorScreen({ view, onRetry, onRegenerate, onBack }) {
  const isHost = view.role === 'host';
  const code = view.errorCode;
  const codeTaken = isHost && code === 'unavailable-id';
  const roomFull = code === 'room-full';
  const canRetry = !codeTaken && !roomFull && (code === 'peer-unavailable' || code === 'network' || code === 'signaling' || code === 'connect-failed' || code === 'unknown');
  return (
    <CenteredCard>
      <div className="text-4xl mb-3">{code === 'peer-unavailable' || roomFull ? '🔍' : '⚠️'}</div>
      <h1 className="text-xl font-extrabold mb-2">{codeTaken ? 'رمز الغرفة مستخدم' : 'تعذّر الاتصال'}</h1>
      <p role="alert" data-testid="online-error" className="text-sm text-slate-200 leading-7 mb-4">
        {errorMessage(code)}
      </p>
      {codeTaken && (
        <p className="text-xs text-slate-400 leading-6 mb-4">
          يمكنك توليد رمز جديد؛ سيتغير رمز الغرفة ويُلغى القديم.
        </p>
      )}
      <div className="space-y-2.5">
        {codeTaken ? (
          <button
            type="button"
            onClick={onRegenerate}
            data-testid="regenerate-code"
            className="tap-target w-full py-3.5 rounded-2xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold transition"
          >
            🎲 توليد رمز جديد
          </button>
        ) : null}
        {canRetry && (
          <button
            type="button"
            onClick={onRetry}
            data-testid="retry-connection"
            className="tap-target w-full py-3.5 rounded-2xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold transition"
          >
            🔄 إعادة المحاولة
          </button>
        )}
        <button
          type="button"
          onClick={onBack}
          className="tap-target w-full py-3 rounded-2xl bg-slate-800 hover:bg-slate-700 border border-white/10 font-bold transition"
        >
          ← رجوع
        </button>
      </div>
    </CenteredCard>
  );
}

function DisconnectedScreen({ view, onRetry, onLeave }) {
  const reconnecting = view.status === 'reconnecting';
  return (
    <CenteredCard>
      <div className="text-4xl mb-3">📡</div>
      <h1 className="text-xl font-extrabold mb-2">انقطع الاتصال</h1>
      <p data-testid="disconnected-message" className="text-sm text-slate-200 leading-7 mb-2">
        انقطع الاتصال بالطرف الآخر. تقدّم المباراة محفوظ على جهازك، ويمكنك استئنافها من حيث توقفتم.
      </p>
      <p className="text-xs text-slate-400 leading-6 mb-5">
        اضغط «إعادة الاتصال». إذا لم ينجح الأمر من جهة واحدة، اطلب من الطرف الآخر الضغط عليه أيضاً.
      </p>
      {view.phase === 'round' && view.round && (
        <p className="mb-4 text-xs text-amber-200/90 leading-6">
          الجولة {view.round.roundInfo.roundNumber} من {view.match?.totalRounds} ·{' '}
          {view.round.localRole === ROLE_VICTIM ? '🛡️ أنت الضحية' : '🎭 أنت النصاب'}
        </p>
      )}
      <button
        type="button"
        onClick={onRetry}
        disabled={reconnecting}
        data-testid="reconnect-button"
        className="tap-target w-full py-3.5 rounded-2xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold text-lg transition disabled:opacity-60"
      >
        {reconnecting ? 'جارٍ إعادة الاتصال...' : '🔄 إعادة الاتصال'}
      </button>
      {onLeave && (
        <button
          type="button"
          onClick={onLeave}
          data-testid="leave-room"
          className="tap-target w-full mt-2.5 py-3 rounded-2xl bg-slate-800 hover:bg-slate-700 border border-white/10 font-bold transition"
        >
          ← مغادرة الغرفة
        </button>
      )}
    </CenteredCard>
  );
}

/* ------------------------------------------------------------------ */
/* Lobby                                                              */
/* ------------------------------------------------------------------ */

function RoomCodeCard({ code, canRegenerate = false, onRegenerate, onCopy }) {
  return (
    <section className="glass rounded-3xl p-4 md:p-5" data-testid="room-code-card">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <div className="text-xs font-bold text-teal-200">🔑 رمز الغرفة</div>
        <div className="text-[11px] text-slate-400">6 حروف إنجليزية بدون I أو O</div>
      </div>
      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
        <div
          data-testid="room-code"
          dir="ltr"
          className="flex-1 text-center rounded-2xl bg-slate-950/60 border border-teal-400/25 px-3 py-3 font-mono font-extrabold text-3xl md:text-4xl tracking-[0.3em] text-teal-100 select-all"
        >
          {code}
        </div>
        <div className="flex gap-2 sm:flex-col">
          <button
            type="button"
            onClick={onCopy}
            className="tap-target flex-1 sm:flex-none inline-flex items-center justify-center px-4 rounded-2xl bg-teal-500/15 border border-teal-400/30 text-teal-100 hover:bg-teal-500/25 text-sm font-bold transition"
          >
            📋 نسخ الرمز
          </button>
          {canRegenerate && (
            <button
              type="button"
              onClick={onRegenerate}
              className="tap-target flex-1 sm:flex-none inline-flex items-center justify-center px-4 rounded-2xl bg-slate-800 border border-white/10 text-slate-200 hover:bg-slate-700 text-sm font-bold transition"
            >
              🔄 رمز جديد
            </button>
          )}
        </div>
      </div>
    </section>
  );
}

function StrictModeSwitch({ checked, onChange }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label="الوضع الصارم"
      onClick={() => onChange(!checked)}
      className={`tap-target relative shrink-0 w-16 h-9 rounded-full border transition ${
        checked ? 'bg-amber-400 border-amber-300' : 'bg-slate-700 border-white/10'
      }`}
    >
      <span
        className={`absolute top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-slate-950 shadow transition-all ${
          checked ? 'right-1' : 'right-8'
        }`}
      />
    </button>
  );
}

function HostLobby({ view, session, onExit }) {
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const code = view.roomCode;

  function handleStart() {
    const res = session.startMatch();
    if (res?.ok) {
      setError('');
      return;
    }
    if (res?.error === 'same-name') setError('اسم اللاعبين متطابق؛ اختاروا اسمين مختلفين حتى لا تختلط الأدوار.');
    else if (res?.error === 'waiting-for-guest') setError('بانتظار انضمام اللاعب الثاني أولاً.');
    else if (res?.error === 'missing-name') setError('اكتب اسمك أولاً.');
    else setError('تعذّر بدء المباراة. حاول مجدداً.');
  }

  const nameFor = (id) => (id === 'p1' ? view.hostName : view.guestName || 'اللاعب الثاني');

  async function handleCopy() {
    const ok = await copyText(code);
    setCopied(ok);
    setCopyFailed(!ok);
  }

  return (
    <PageWrap>
      <div className="flex flex-wrap items-start justify-between gap-2 mb-3">
        <div>
          <div className="text-xs text-teal-200/90 mb-1">لاعبان · أونلاين · غرفة المضيف</div>
          <h1 className="text-2xl md:text-3xl font-extrabold">غرفة الانتظار</h1>
        </div>
        <ExitControl onExit={onExit} label="إغلاق الغرفة" />
      </div>

      <div className="space-y-4">
        <RoomCodeCard
          code={code}
          canRegenerate={!view.guestJoined}
          onRegenerate={() => session.regenerateRoomCode()}
          onCopy={handleCopy}
        />
        {copied && (
          <Banner tone="green">✅ تم نسخ الرمز. أرسله للاعب الثاني لينضم من جهازه.</Banner>
        )}
        {copyFailed && <Banner tone="amber">انسخ الرمز يدوياً من الأعلى وأرسله للاعب الثاني.</Banner>}

        <section className="glass rounded-3xl p-4 md:p-5" data-testid="lobby">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-bold text-slate-200">👥 اللاعبون</div>
            {view.guestJoined ? (
              <span className="text-[11px] font-bold text-emerald-200">✅ انضم اللاعب الثاني</span>
            ) : (
              <span className="text-[11px] font-bold text-amber-200">⏳ بانتظار انضمام اللاعب الثاني...</span>
            )}
          </div>
          <div className="grid sm:grid-cols-2 gap-3 mt-3">
            <div className="rounded-2xl bg-slate-950/45 border border-white/10 p-3.5 min-w-0">
              <div className="text-[11px] text-slate-400 mb-1">المضيف (اللاعب الأول)</div>
              <div className="font-extrabold text-slate-100 break-words">🏠 {view.hostName}</div>
            </div>
            <div className="rounded-2xl bg-slate-950/45 border border-white/10 p-3.5 min-w-0">
              <div className="text-[11px] text-slate-400 mb-1">الضيف (اللاعب الثاني)</div>
              <div className="font-extrabold text-slate-100 break-words">
                {view.guestJoined ? `🙋 ${view.guestName}` : '— لم ينضم بعد'}
              </div>
            </div>
          </div>
          {!view.guestJoined && (
            <p className="mt-3 text-xs leading-6 text-slate-400">
              شارك الرمز <span dir="ltr" className="font-mono font-bold text-teal-200">{code}</span> مع صديقك؛
              سيُدخله في شاشة «الانضمام برمز» على جهازه. تظهر إعدادات المباراة بعد انضمامه.
            </p>
          )}
        </section>

        {view.guestJoined && (
          <>
            <section className="glass rounded-3xl p-4 md:p-5 space-y-5">
              <div>
                <div className="text-sm font-bold text-slate-100 mb-1">🎭 من يبدأ نصاباً؟</div>
                <p className="text-xs text-slate-400 leading-6 mb-3">
                  في كل جولة يتبدل الدور تلقائياً: النصاب يصير ضحية والضحية تصير نصاباً.
                </p>
                <div className="grid sm:grid-cols-2 gap-3">
                  {['p1', 'p2'].map((id) => {
                    const active = view.config.startScammerId === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => session.updateConfig({ startScammerId: id })}
                        className={`tap-target text-right rounded-2xl border p-4 transition min-h-[64px] ${
                          active
                            ? 'border-amber-400/60 bg-amber-500/15 text-amber-50 shadow-lg shadow-amber-950/20'
                            : 'border-white/10 bg-slate-900/50 text-slate-300 hover:border-white/20'
                        }`}
                      >
                        <div className="text-[11px] opacity-75 mb-1">
                          {id === 'p1' ? 'المضيف' : 'الضيف'}
                        </div>
                        <div className="font-extrabold text-base break-words">🎭 {nameFor(id)}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="text-sm font-bold text-slate-100 mb-1">🔁 عدد الجولات لكل لاعب</div>
                <p className="text-xs text-slate-400 leading-6 mb-3">
                  الافتراضي {DEFAULT_ROUNDS_PER_PLAYER} جولات لكل لاعب = {DEFAULT_ROUNDS_PER_PLAYER * 2} جولات، فيكون لكل واحد دور النصاب {DEFAULT_ROUNDS_PER_PLAYER} مرات ودور الضحية {DEFAULT_ROUNDS_PER_PLAYER} مرات.
                </p>
                <div className="grid grid-cols-5 gap-2">
                  {ROUND_OPTIONS.map((n) => {
                    const active = view.config.roundsPerPlayer === n;
                    return (
                      <button
                        key={n}
                        type="button"
                        aria-pressed={active}
                        onClick={() => session.updateConfig({ roundsPerPlayer: n })}
                        className={`tap-target rounded-2xl border py-3 text-base font-extrabold transition ${
                          active
                            ? 'border-amber-400/60 bg-amber-400 text-slate-950'
                            : 'border-white/10 bg-slate-900/50 text-slate-300 hover:border-white/20'
                        }`}
                      >
                        {n}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="rounded-2xl border border-white/10 bg-slate-900/50 p-4">
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <div className="font-bold text-slate-100 text-sm">⚙️ الوضع الصارم</div>
                    <p className="text-xs text-slate-400 leading-6 mt-1">
                      عند التفعيل: الطلب المباشر للمعلومات الحساسة يرفع تحذيراً من 3، وبعد 3 تحذيرات يخسر
                      النصاب الجولة فوراً. عند التعطيل: لا توجد تحذيرات.
                    </p>
                  </div>
                  <StrictModeSwitch
                    checked={view.config.strictMode}
                    onChange={(next) => session.updateConfig({ strictMode: next })}
                  />
                </div>
              </div>

              {error && (
                <div role="alert" className="rounded-2xl border border-rose-400/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-100">
                  {error}
                </div>
              )}

              <button
                type="button"
                onClick={handleStart}
                data-testid="start-match"
                className="tap-target w-full py-3.5 rounded-2xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold text-lg transition shadow-lg shadow-amber-900/20"
              >
                ابدأ المباراة
              </button>
              <p className="text-[11px] text-slate-400 leading-6 text-center">
                بعد البدء تختار أنت سيناريو كل جولة من قائمة لا تعرض أي معلومة حساسة. البطاقة الكاملة تصل لجهاز الضحية فقط.
              </p>
            </section>
            <FakeDataNotice />
          </>
        )}
      </div>
    </PageWrap>
  );
}

function GuestLobby({ view, onExit }) {
  const hostName = view.hostName || 'المضيف';
  const firstScammer = view.config.startScammerId === 'p1' ? hostName : view.guestName || view.name;
  return (
    <PageWrap>
      <div className="flex flex-wrap items-start justify-between gap-2 mb-3">
        <div>
          <div className="text-xs text-teal-200/90 mb-1">لاعبان · أونلاين · غرفة الضيف</div>
          <h1 className="text-2xl md:text-3xl font-extrabold">غرفة الانتظار</h1>
        </div>
        <ExitControl onExit={onExit} label="مغادرة الغرفة" />
      </div>
      <div className="space-y-4">
        <Banner tone="green">
          ✅ انضممت إلى غرفة <span className="font-bold">{hostName}</span>. رمز الغرفة:{' '}
          <span dir="ltr" className="font-mono font-bold">{view.roomCode}</span>
        </Banner>
        <section className="glass rounded-3xl p-4 md:p-5" data-testid="lobby">
          <div className="text-xs font-bold text-slate-200 mb-3">👥 اللاعبون</div>
          <div className="grid sm:grid-cols-2 gap-3">
            <div className="rounded-2xl bg-slate-950/45 border border-white/10 p-3.5 min-w-0">
              <div className="text-[11px] text-slate-400 mb-1">المضيف (اللاعب الأول)</div>
              <div className="font-extrabold text-slate-100 break-words">🏠 {hostName}</div>
            </div>
            <div className="rounded-2xl bg-slate-950/45 border border-white/10 p-3.5 min-w-0">
              <div className="text-[11px] text-slate-400 mb-1">أنت (اللاعب الثاني)</div>
              <div className="font-extrabold text-slate-100 break-words">🙋 {view.guestName || view.name}</div>
            </div>
          </div>

          <div className="mt-4 rounded-2xl border border-white/10 bg-slate-900/50 p-4 space-y-2 text-sm text-slate-200">
            <div className="text-xs font-bold text-slate-100 mb-1">⚙️ إعدادات المباراة (يضبطها المضيف)</div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-400 text-xs">عدد الجولات لكل لاعب</span>
              <span className="font-bold">{view.config.roundsPerPlayer} جولات لكل لاعب ({view.config.roundsPerPlayer * 2} جولات)</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-400 text-xs">أول نصاب</span>
              <span className="font-bold">🎭 {firstScammer}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-400 text-xs">الوضع الصارم</span>
              <span className={`font-bold ${view.config.strictMode ? 'text-emerald-200' : 'text-slate-300'}`}>
                {view.config.strictMode ? 'مفعّل (3 تحذيرات)' : 'معطّل'}
              </span>
            </div>
          </div>

          <p className="mt-4 text-sm text-amber-100/90 leading-7 text-center" data-testid="waiting-host">
            ⏳ بانتظار أن يبدأ المضيف المباراة ويختار السيناريو...
          </p>
        </section>
        <FakeDataNotice />
      </div>
    </PageWrap>
  );
}

/* ------------------------------------------------------------------ */
/* Pick + round + summary + result (online)                           */
/* ------------------------------------------------------------------ */

function HostPick({ view, session, onExit }) {
  const info = getCurrentRoundInfo(view.match);
  const victimNm = playerName(view.match, info.victimId);
  const scammerNm = playerName(view.match, info.scammerId);
  return (
    <PageWrap wide>
      <div className="flex flex-wrap items-start justify-between gap-2 mb-4">
        <div>
          <div className="text-xs text-amber-200/90 mb-1">
            الجولة {info.roundNumber} من {view.match.totalRounds} · أونلاين · غرفة {view.roomCode}
          </div>
          <h1 className="text-2xl md:text-3xl font-extrabold">اختر السيناريو</h1>
          <p className="text-xs md:text-sm text-slate-400 mt-1 leading-6">
            🛡️ الضحية: <span className="text-teal-200 font-bold">{victimNm}</span> · 🎭 النصاب:{' '}
            <span className="text-amber-200 font-bold">{scammerNm}</span>
          </p>
          <p className="text-[11px] text-slate-400 mt-1 leading-6">
            هذه القائمة لا تعرض أي معلومة حساسة. عند الاختيار تُرسل البطاقة الكاملة لجهاز الضحية فقط، ولا يصل لجهاز النصاب إلا الغلاف العام.
          </p>
        </div>
        <ExitControl onExit={onExit} label="إنهاء المباراة" />
      </div>
      <ScenarioPicker
        scenarios={SCENARIOS}
        usedIds={view.match.usedScenarioIds}
        onPick={(scenarioId) => session.pickScenario(scenarioId)}
      />
    </PageWrap>
  );
}

function OnlineRound({ view, session, onExit }) {
  const round = view.round;
  const info = round.roundInfo;
  const isVictim = round.localRole === ROLE_VICTIM;
  const ps = round.publicState;
  const victimName = playerName(view.match, info.victimId);
  const scammerName = playerName(view.match, info.scammerId);
  const card = isVictim ? round.victimBundle?.card || null : null;
  const bundle = isVictim ? round.victimBundle : round.scammerBundle;
  const events = isVictim ? bundle?.events || [] : [];
  const cover = isVictim
    ? null
    : {
        victimName: bundle?.cover?.victimName || '',
        victimJob: bundle?.cover?.victimJob || '',
        situation: bundle?.cover?.situation || '',
      };
  const scenarioTitle = isVictim ? card?.title || info.title || '' : bundle?.title || '';
  const myTurn = ps.turn === round.localRole && !ps.ended;
  const waitingFor = ps.turn === ROLE_SCAMMER ? `النصاب ${scammerName}` : `الضحية ${victimName}`;

  const placeholder = myTurn
    ? isVictim
      ? 'اكتب ردّك بشخصيتك دون كشف معلوماتك الحساسة...'
      : 'اكتب رسالتك وحاول الحصول على معلومة بحيلة غير مباشرة...'
    : `بانتظار ${waitingFor}...`;

  return (
    <RoundScreen
      key={`${round.seq}-${info.roundNumber}`}
      roundNumber={info.roundNumber}
      totalRounds={view.match.totalRounds}
      scenarioTitle={scenarioTitle}
      viewerRole={round.localRole}
      victimName={victimName}
      scammerName={scammerName}
      card={card}
      facts={isVictim ? round.orderedFacts : []}
      cover={isVictim ? null : cover}
      events={events}
      messages={ps.messages}
      turn={ps.turn}
      warnings={ps.warnings}
      strictMode={ps.strictMode}
      scammerMessagesLeft={ps.scammerMessagesLeft}
      victimMessagesLeft={ps.victimMessagesLeft}
      leakedCount={ps.leakedCount}
      onSend={(text) => session.sendChat(text)}
      disabled={!myTurn}
      placeholder={placeholder}
      exitControl={<ExitControl onExit={onExit} label="إنهاء" />}
      topExtra={<span className="hidden sm:inline text-[11px] text-slate-400">أونلاين · {view.roomCode}</span>}
    />
  );
}

function OnlineSummary({ view, session, onExit }) {
  const { summary, match } = view;
  const complete = isMatchComplete(match);
  const nextInfo = complete ? null : getCurrentRoundInfo(match);
  const isHost = view.role === 'host';
  return (
    <PageWrap wide>
      <div className="flex items-center justify-between gap-3 mb-4">
        <div className="text-xs text-amber-200/90">لاعبان · أونلاين · غرفة {view.roomCode}</div>
        <ExitControl onExit={onExit} label="إنهاء المباراة" />
      </div>
      <RoundSummary summary={summary} match={match}>
        <div className="glass rounded-3xl p-5 md:p-6 text-center">
          {isHost ? (
            <>
              {!complete && nextInfo && (
                <p className="text-sm text-slate-300 leading-7 mb-4">
                  في الجولة التالية يتبدل الدور: <span className="text-amber-200 font-bold">🎭 {playerName(match, nextInfo.scammerId)}</span> نصاب،
                  و<span className="text-teal-200 font-bold"> 🛡️ {playerName(match, nextInfo.victimId)}</span> ضحية.
                </p>
              )}
              {complete && (
                <p className="text-sm text-slate-300 leading-7 mb-4">انتهت كل الجولات! حان وقت إعلان النتيجة النهائية.</p>
              )}
              <button
                type="button"
                onClick={() => session.advanceFromSummary()}
                data-testid="advance-summary"
                className="tap-target w-full sm:w-auto px-8 py-3.5 rounded-2xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold text-lg transition"
              >
                {complete ? '🏆 عرض النتيجة النهائية' : 'الجولة التالية ←'}
              </button>
            </>
          ) : (
            <p className="text-sm text-slate-300 leading-7" data-testid="guest-waiting">
              ✅ وصل الملخص الكامل إلى جهازك. بانتظار أن يختار المضيف{' '}
              {complete ? 'عرض النتيجة النهائية' : 'سيناريو الجولة التالية'}...
            </p>
          )}
        </div>
      </RoundSummary>
    </PageWrap>
  );
}

function OnlineResult({ view, session, onExit, onHome }) {
  const { match } = view;
  const isHost = view.role === 'host';
  return (
    <PageWrap wide>
      <div className="flex items-center justify-between gap-3 mb-4">
        <div className="text-xs text-amber-200/90">لاعبان · أونلاين · غرفة {view.roomCode} · النتيجة النهائية</div>
        <ExitControl onExit={onExit} label="إنهاء" />
      </div>
      <MatchResult match={match}>
        <div className="glass rounded-3xl p-5 flex flex-col items-center gap-3">
          {isHost ? (
            <div className="flex flex-wrap gap-3 justify-center">
              <button
                type="button"
                onClick={() => session.rematch()}
                data-testid="online-rematch"
                className="tap-target px-6 py-3.5 rounded-2xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold transition"
              >
                🔁 مباراة جديدة بنفس الإعدادات
              </button>
              <button
                type="button"
                onClick={() => session.editConfig()}
                className="tap-target px-5 py-3.5 rounded-2xl bg-slate-800 hover:bg-slate-700 border border-white/10 font-bold transition"
              >
                ⚙️ تعديل الإعدادات
              </button>
              <button
                type="button"
                onClick={onHome}
                className="tap-target px-5 py-3.5 rounded-2xl bg-slate-800 hover:bg-slate-700 border border-white/10 font-bold transition"
              >
                🏠 الرئيسية
              </button>
            </div>
          ) : (
            <>
              <p className="text-sm text-slate-300 leading-7 text-center" data-testid="guest-waiting">
                بانتظار قرار المضيف: مباراة جديدة بنفس الإعدادات، أو تعديل الإعدادات، أو الخروج.
              </p>
              <button
                type="button"
                onClick={onHome}
                className="tap-target px-5 py-3.5 rounded-2xl bg-slate-800 hover:bg-slate-700 border border-white/10 font-bold transition"
              >
                🏠 الرئيسية
              </button>
            </>
          )}
        </div>
      </MatchResult>
    </PageWrap>
  );
}

/* ------------------------------------------------------------------ */
/* Main                                                               */
/* ------------------------------------------------------------------ */

export default function OnlineTwoPlayer({ onExit, onHome }) {
  const sessionRef = useRef(null);
  const [session, setSession] = useState(null);
  const [view, setView] = useState(null);

  useEffect(
    () => () => {
      sessionRef.current?.destroy?.();
      sessionRef.current = null;
    },
    [],
  );

  // Dev-server only: lets the browser test harness inspect the live session.
  useEffect(() => {
    if (!import.meta.env.DEV || !session) return undefined;
    globalThis.__ansibOnlineSession = session;
    return () => {
      if (globalThis.__ansibOnlineSession === session) delete globalThis.__ansibOnlineSession;
    };
  }, [session]);

  function destroySession() {
    sessionRef.current?.destroy?.();
    sessionRef.current = null;
    setSession(null);
  }

  function startSession(role, name, roomCode) {
    destroySession();
    let session;
    session = new OnlineSession({
      role,
      name,
      roomCode,
      scenarios: SCENARIOS,
      transportFactory: createOnlineTransport,
      onChange: (nextView) => {
        if (sessionRef.current === session) setView(nextView);
      },
    });
    sessionRef.current = session;
    setSession(session);
    setView(session.getView());
  }

  function handleBackToEntry() {
    destroySession();
    setView(null);
  }

  function handleExit() {
    destroySession();
    onExit?.();
  }

  function handleHome() {
    destroySession();
    onHome?.();
  }

  if (!session || !view) {
    return (
      <EntryScreen
        onExit={handleExit}
        onCreate={(name, code) => startSession('host', name, code)}
        onJoin={(name, code) => startSession('guest', name, code)}
      />
    );
  }

  const v = view;

  if (v.status === 'error') {
    return (
      <ErrorScreen
        view={v}
        onRetry={() => session.reconnect()}
        onRegenerate={() => session.regenerateRoomCode()}
        onBack={handleBackToEntry}
      />
    );
  }

  if (v.status === 'disconnected' || v.status === 'reconnecting') {
    return (
      <DisconnectedScreen
        view={v}
        onRetry={() => {
          session.reconnect();
        }}
        onLeave={handleBackToEntry}
      />
    );
  }

  // Host before the broker has registered the room.
  if (v.role === 'host' && v.status === 'starting') {
    return <ConnectingScreen view={v} onCancel={handleBackToEntry} />;
  }

  // Guest before the first successful join (broker open, connecting, waiting for lobby).
  if (v.role === 'guest' && (v.status !== 'connected' || !v.guestJoined) && v.phase === 'lobby' && !v.hostName) {
    return <ConnectingScreen view={v} onCancel={handleBackToEntry} />;
  }

  if (v.phase === 'lobby') {
    if (v.role === 'host') {
      return <HostLobby view={v} session={session} onExit={handleExit} />;
    }
    return <GuestLobby view={v} onExit={handleExit} />;
  }

  if (!v.match) {
    return <ConnectingScreen view={v} onCancel={handleBackToEntry} />;
  }

  if (v.phase === 'pick') {
    return <HostPick view={v} session={session} onExit={handleExit} />;
  }

  if (v.phase === 'round' && v.round) {
    return <OnlineRound view={v} session={session} onExit={handleExit} />;
  }

  if (v.phase === 'summary' && v.summary) {
    return <OnlineSummary view={v} session={session} onExit={handleExit} />;
  }

  if (v.phase === 'result') {
    return <OnlineResult view={v} session={session} onExit={handleExit} onHome={handleHome} />;
  }

  // Guest in a transition state (e.g. host is picking the next scenario after a summary).
  if (v.role === 'guest' && v.match && (v.phase === 'pick' || v.phase === 'round')) {
    return <ConnectingScreen view={v} onCancel={handleBackToEntry} />;
  }

  return <ConnectingScreen view={v} onCancel={handleBackToEntry} />;
}
