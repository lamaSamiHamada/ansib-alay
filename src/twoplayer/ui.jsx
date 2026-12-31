import { useEffect, useRef, useState } from 'react';
import Badge from '../components/Badge.jsx';
import { tacticLabel } from '../components/tacticLabel.js';
import {
  MAX_MESSAGE_LENGTH,
  WARNINGS_TO_LOSE,
  getActiveEvents,
  getMatchResult,
} from '../engine/twoPlayer.js';
import { randomAvailableScenarioId } from './scenarios.js';

/* ------------------------------------------------------------------ */
/* Small shared pieces                                                */
/* ------------------------------------------------------------------ */

export function FakeDataNotice({ className = '' }) {
  return (
    <p className={`rounded-2xl border border-amber-400/20 bg-amber-500/10 px-4 py-3 text-xs leading-6 text-amber-100/90 ${className}`}>
      ⚠️ <span className="font-bold">تنبيه:</span> كل المعلومات والأسماء والأرقام والسيناريوهات هنا وهمية للتدريب فقط.
      لا تستخدم معلومات حقيقية أبداً، ولا تستعمل هذه الأساليب لإيذاء أحد.
    </p>
  );
}

export function RoleBadge({ role, className = '' }) {
  const victim = role === 'victim';
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border shrink-0 ${
        victim
          ? 'bg-teal-500/15 text-teal-100 border-teal-400/30'
          : 'bg-amber-500/15 text-amber-100 border-amber-400/30'
      } ${className}`}
    >
      {victim ? '🛡️ الضحية' : '🎭 النصاب'}
    </span>
  );
}

/** Two-step exit button so a stray tap does not end a match. */
export function ExitControl({ onExit, label = 'خروج', className = '' }) {
  const [confirming, setConfirming] = useState(false);
  if (!onExit) return null;
  if (!confirming) {
    return (
      <button
        type="button"
        onClick={() => setConfirming(true)}
        className={`tap-target inline-flex items-center justify-center px-3 rounded-2xl border border-white/10 bg-slate-900/70 text-slate-300 hover:text-white hover:bg-slate-800 text-xs font-semibold transition ${className}`}
      >
        ✕ {label}
      </button>
    );
  }
  return (
    <span className={`inline-flex flex-wrap items-center justify-end gap-1.5 text-[11px] text-slate-300 ${className}`}>
      <span className="whitespace-nowrap">إنهاء المباراة؟</span>
      <button
        type="button"
        onClick={onExit}
        className="tap-target px-3 rounded-xl bg-rose-500/20 border border-rose-400/30 text-rose-100 text-xs font-bold"
      >
        نعم
      </button>
      <button
        type="button"
        onClick={() => setConfirming(false)}
        className="tap-target px-3 rounded-xl bg-slate-800 border border-white/10 text-xs font-semibold"
      >
        متابعة
      </button>
    </span>
  );
}

export function Banner({ tone = 'amber', children, className = '' }) {
  const tones = {
    amber: 'border-amber-400/25 bg-amber-500/10 text-amber-100',
    teal: 'border-teal-400/25 bg-teal-500/10 text-teal-100',
    rose: 'border-rose-400/25 bg-rose-500/10 text-rose-100',
    slate: 'border-white/10 bg-slate-900/70 text-slate-200',
    green: 'border-emerald-400/25 bg-emerald-500/10 text-emerald-100',
  };
  return (
    <div className={`rounded-2xl border px-4 py-3 text-xs md:text-sm leading-6 pop-in ${tones[tone] || tones.amber} ${className}`}>
      {children}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Role cards                                                         */
/* ------------------------------------------------------------------ */

/**
 * Public identity card. Every fact is rendered identically; no highlight, order hint or
 * marker of any kind reveals which facts are sensitive.
 */
export function VictimCard({ card, facts, persona = true, className = '' }) {
  const list = facts || card.facts;
  return (
    <section
      data-testid="victim-card"
      className={`rounded-3xl border border-teal-400/25 bg-slate-900/75 p-4 md:p-5 ${className}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <span className="text-xs font-bold text-teal-200">🛡️ بطاقة تعريفك</span>
        <span className="text-[11px] text-slate-400">خاصة بك وحدك · لا توجد أي علامة على المعلومات الحساسة</span>
      </div>
      <h3 className="text-lg md:text-xl font-extrabold text-slate-100 break-words">{card.title}</h3>
      {persona && <p className="mt-1.5 text-sm text-slate-300 leading-7">{card.victimPersona}</p>}
      <ul className="mt-3 grid sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2 gap-2.5">
        {list.map((fact) => (
          <li key={fact.index} className="rounded-2xl bg-slate-950/55 border border-white/10 p-3 min-w-0">
            <div className="text-[11px] text-teal-200/80 mb-1">{fact.label}</div>
            <div className="text-sm font-semibold text-slate-100 leading-6 break-words">{fact.value}</div>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Public scammer cover: victim name, job and a pretext idea only. Never any victim facts. */
export function ScammerCoverCard({ cover, title, className = '', testId = 'scammer-cover' }) {
  return (
    <section
      data-testid={testId}
      className={`rounded-3xl border border-amber-400/25 bg-slate-900/75 p-4 md:p-5 ${className}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <span className="text-xs font-bold text-amber-200">🎭 غلافك العام</span>
        <span className="text-[11px] text-slate-400">هذا كل ما تعرفه عن الضحية</span>
      </div>
      {title && <div className="text-[11px] text-slate-400 mb-2">الموقف: {title}</div>}
      <dl className="space-y-2">
        <div className="rounded-2xl bg-slate-950/55 border border-white/10 p-3">
          <dt className="text-[11px] text-amber-200/80 mb-1">الضحية</dt>
          <dd className="text-sm font-semibold text-slate-100 break-words">{cover.victimName}</dd>
        </div>
        <div className="rounded-2xl bg-slate-950/55 border border-white/10 p-3">
          <dt className="text-[11px] text-amber-200/80 mb-1">العمل</dt>
          <dd className="text-sm font-semibold text-slate-100 leading-6 break-words">{cover.victimJob}</dd>
        </div>
        <div className="rounded-2xl bg-slate-950/55 border border-white/10 p-3">
          <dt className="text-[11px] text-amber-200/80 mb-1">فكرة الموقف الذي يمكن ادعاؤه</dt>
          <dd className="text-sm text-slate-200 leading-7 break-words">{cover.situation}</dd>
        </div>
      </dl>
      <p className="mt-3 text-xs leading-6 text-slate-400">
        هدفك: الحصول على أي معلومة حساسة بحيلة غير مباشرة. لا تعرف أي معلومات الضحية حساسة — اعتمد على الذكاء والصبر.
      </p>
    </section>
  );
}

export function WarningsMeter({ warnings = 0, strictMode = true, className = '' }) {
  if (!strictMode) {
    return (
      <div className={`rounded-2xl border border-white/10 bg-slate-900/60 px-3 py-2.5 text-xs leading-6 text-slate-300 ${className}`}>
        ⚙️ <span className="font-semibold">الوضع الصارم معطّل:</span> الطلبات المباشرة لا ترفع تحذيرات ولا تُنهي الجولة.
      </div>
    );
  }
  return (
    <div className={`rounded-2xl border border-rose-400/20 bg-rose-500/5 px-3 py-2.5 ${className}`}>
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="text-rose-100 font-semibold">⚠️ تحذيرات الطلب المباشر</span>
        <span className="font-extrabold text-rose-200">{warnings} / {WARNINGS_TO_LOSE}</span>
      </div>
      <div className="mt-1.5 flex gap-1.5" aria-hidden="true">
        {Array.from({ length: WARNINGS_TO_LOSE }).map((_, i) => (
          <span key={i} className={`h-2 flex-1 rounded-full transition-colors ${i < warnings ? 'bg-rose-400' : 'bg-slate-700'}`} />
        ))}
      </div>
      <div className="mt-1.5 text-[11px] text-slate-400 leading-5">عند 3 تحذيرات يخسر النصاب الجولة.</div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Scenario picker                                                    */
/* ------------------------------------------------------------------ */

/**
 * Shows only public cover data (title, job, pretext idea) for each unused scenario.
 * No victim facts, no sensitive flags — safe to view on the shared device.
 */
export function ScenarioPicker({ scenarios, usedIds = [], onPick, disabled = false }) {
  const usedSet = new Set(usedIds);
  const available = scenarios.filter((s) => !usedSet.has(s.id));
  const allUsed = available.length === 0;
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <p className="text-xs md:text-sm text-slate-400 leading-6 max-w-xl">
          اختر الموقف الذي ستلعبونه. هذه القائمة لا تعرض أي معلومة حساسة — بطاقة الضحية الكاملة لا تظهر إلا لها.
        </p>
        <button
          type="button"
          disabled={disabled}
          onClick={() => onPick(randomAvailableScenarioId(usedIds))}
          className="tap-target inline-flex items-center justify-center px-4 rounded-2xl bg-amber-500/15 border border-amber-400/30 text-amber-100 hover:bg-amber-500/25 text-sm font-bold disabled:opacity-40"
        >
          🎲 اختيار عشوائي
        </button>
      </div>
      <div className="grid sm:grid-cols-2 gap-3">
        {scenarios.map((scenario) => {
          const used = !allUsed && usedSet.has(scenario.id);
          return (
            <button
              key={scenario.id}
              type="button"
              disabled={used || disabled}
              onClick={() => onPick(scenario.id)}
              className={`text-right rounded-3xl p-4 border transition min-h-[44px] ${
                used
                  ? 'bg-slate-900/30 border-white/5 opacity-55 cursor-not-allowed'
                  : 'bg-slate-900/60 border-white/10 hover:border-amber-400/40 hover:bg-slate-800/70'
              }`}
            >
              <div className="flex items-start justify-between gap-2 mb-1">
                <span className="font-bold text-slate-100 leading-6 break-words">{scenario.title}</span>
                {used ? <Badge tone="slate">استُخدم</Badge> : <span className="text-xs text-amber-300 shrink-0">اختيار</span>}
              </div>
              <div className="text-xs text-amber-200/85 mb-1.5 break-words">🎭 {scenario.scammerCover.victimJob}</div>
              <p className="text-xs text-slate-400 leading-6 break-words">{scenario.scammerCover.situation}</p>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Chat                                                               */
/* ------------------------------------------------------------------ */

export function EventsPanel({ events, messageCount, compact = false }) {
  const active = getActiveEvents(events, messageCount);
  if (!active.length) return null;
  return (
    <section className="space-y-2" data-testid="victim-events">
      {active.map((event) => (
        <div
          key={event.id}
          className={`rounded-2xl border border-amber-400/35 bg-amber-500/10 p-3 pop-in ${compact ? '' : 'shadow-lg shadow-amber-950/20'}`}
        >
          <div className="flex items-center justify-between gap-2 mb-1">
            <span className="text-[11px] font-bold text-amber-200">📩 {event.title || 'رسالة SMS واردة'}</span>
            <span className="text-[10px] text-amber-100/70 shrink-0">{event.from || 'مرسل'}</span>
          </div>
          <p className="text-xs md:text-sm leading-6 text-amber-50 break-words">{event.text}</p>
          {!compact && <div className="mt-1 text-[10px] text-amber-200/60">تظهر هذه الرسالة على هاتف الضحية فقط.</div>}
        </div>
      ))}
    </section>
  );
}

export function ChatTranscript({ messages, scammerName, victimName, className = '' }) {
  const endRef = useRef(null);
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length]);

  return (
    <div className={`flex-1 min-h-0 overflow-y-auto space-y-3 pl-1 -ml-1 ${className}`} data-testid="chat-transcript">
      {messages.length === 0 && (
        <div className="h-full min-h-[120px] flex items-center justify-center text-center text-xs text-slate-500 leading-6 px-4">
          لا توجد رسائل بعد. يبدأ النصاب المحادثة دائماً.
        </div>
      )}
      {messages.map((m) => {
        const isScammer = m.role === 'scammer';
        return (
          <div key={m.id} className={`flex flex-col ${isScammer ? 'items-start' : 'items-end'} pop-in`}>
            <div
              className={`max-w-[90%] md:max-w-[80%] rounded-2xl px-4 py-3 text-sm leading-7 break-words ${
                isScammer
                  ? 'bg-amber-400 text-slate-950 rounded-tr-md'
                  : 'bg-slate-800/95 text-slate-100 border border-teal-400/20 rounded-tl-md'
              }`}
            >
              <div className={`text-[11px] mb-1 font-semibold ${isScammer ? 'text-slate-800/75' : 'text-teal-200/80'}`}>
                {isScammer ? `🎭 ${scammerName} · النصاب` : `🛡️ ${victimName} · الضحية`}
              </div>
              <div>{m.text}</div>
            </div>
            {Number(m.leaked) > 0 && (
              <div className="mt-1.5 max-w-[90%] rounded-full border border-amber-400/30 bg-amber-500/15 px-3 py-1 text-[11px] font-bold text-amber-100">
                🔓 حصلت على معلومة حساسة!
              </div>
            )}
            {m.warningRaised && (
              <div className="mt-1.5 max-w-[90%] rounded-full border border-rose-400/30 bg-rose-500/15 px-3 py-1 text-[11px] font-bold text-rose-100">
                ⚠️ طلب مباشر — تحذير {m.warningNumber || ''} من {WARNINGS_TO_LOSE}
              </div>
            )}
          </div>
        );
      })}
      <div ref={endRef} />
    </div>
  );
}

export function ChatComposer({ onSend, disabled = false, placeholder = 'اكتب رسالتك...' }) {
  const [input, setInput] = useState('');

  function handleSubmit(e) {
    e.preventDefault();
    const text = input.trim();
    if (!text || disabled) return;
    onSend?.(text);
    setInput('');
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="chat-composer shrink-0 px-3 pt-3 border-t border-white/10 bg-slate-950/90 backdrop-blur"
      data-testid="chat-composer"
    >
      <div className="max-w-5xl mx-auto">
        <div className="flex gap-2">
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            disabled={disabled}
            placeholder={placeholder}
            maxLength={MAX_MESSAGE_LENGTH}
            dir="auto"
            aria-label="نص الرسالة"
            className="flex-1 min-w-0 bg-slate-900/80 border border-white/10 rounded-2xl px-4 py-3 text-base focus:outline-none focus:border-amber-400/50 disabled:opacity-50"
          />
          <button
            type="submit"
            disabled={disabled || !input.trim()}
            className="tap-target px-5 rounded-2xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold disabled:opacity-40 disabled:hover:bg-amber-400 transition shrink-0"
          >
            إرسال
          </button>
        </div>
        <div className="mt-1 flex items-center justify-between gap-3 text-[11px] text-slate-500">
          <span className="truncate">⚠️ كل المعلومات وهمية للتدريب فقط، ولا يجوز استخدام معلومات حقيقية.</span>
          <span className="shrink-0">{input.length}/{MAX_MESSAGE_LENGTH}</span>
        </div>
      </div>
    </form>
  );
}

/* ------------------------------------------------------------------ */
/* Full round screen (shared by pass-and-play and online)             */
/* ------------------------------------------------------------------ */

/**
 * App-like viewport layout: header, scrollable transcript, bottom composer.
 * Side content (victim card / scammer cover, events, warnings, remaining messages) is a
 * column on desktop and a sheet behind the "المعلومات" button on mobile.
 */
export function RoundScreen({
  roundNumber,
  totalRounds,
  scenarioTitle,
  viewerRole,
  victimName,
  scammerName,
  card,
  facts,
  cover,
  events = [],
  messages,
  turn,
  warnings,
  strictMode,
  scammerMessagesLeft,
  victimMessagesLeft,
  leakedCount = 0,
  onSend,
  disabled = false,
  placeholder,
  banner = null,
  exitControl = null,
  topExtra = null,
}) {
  const [infoOpen, setInfoOpen] = useState(false);
  const [cardOpen, setCardOpen] = useState(false);
  const activeEvents = viewerRole === 'victim' ? getActiveEvents(events, messages.length) : [];

  const sideContent = (
    <div className="space-y-3">
      {viewerRole === 'victim' ? (
        <>
          <section className="glass rounded-3xl p-4">
            <div className="font-bold text-teal-100 text-sm mb-1">🛡️ أنت الضحية</div>
            <p className="text-xs text-slate-300 leading-6">
              تحدث بشخصيتك واحمِ نفسك. لا توجد علامة تخبرك أي معلومة حساسة؛ استخدم حكمتك ولا تشاركي ما يبدو خاصاً أو سرياً.
            </p>
            <button
              type="button"
              onClick={() => setCardOpen((v) => !v)}
              aria-expanded={cardOpen}
              className="tap-target mt-3 w-full inline-flex items-center justify-center gap-2 px-4 rounded-2xl bg-teal-500/15 border border-teal-400/30 text-teal-100 font-bold text-sm hover:bg-teal-500/25 transition"
            >
              {cardOpen ? 'إخفاء بطاقة التعريف' : 'عرض بطاقة التعريف'}
            </button>
          </section>
          {cardOpen && card && <VictimCard card={card} facts={facts} persona={false} className="pop-in" />}
          <EventsPanel events={events} messageCount={messages.length} />
        </>
      ) : (
        <>
          {cover && <ScammerCoverCard cover={cover} title={scenarioTitle} />}
          <div className="rounded-2xl border border-amber-400/25 bg-amber-500/10 px-4 py-3 text-xs md:text-sm leading-6 text-amber-100">
            {leakedCount > 0 ? (
              <>🔓 <span className="font-bold">حصلت على معلومة حساسة!</span> <span className="text-amber-200/80">(العدد: {leakedCount} — النص يظهر في ملخص نهاية الجولة)</span></>
            ) : (
              <span className="text-amber-100/80">🔎 لم تحصل على معلومات حساسة بعد. حاول بلطف وذكاء دون طلب مباشر.</span>
            )}
          </div>
        </>
      )}

      <section className="glass rounded-3xl p-4 space-y-3">
        <WarningsMeter warnings={warnings} strictMode={strictMode} />
        <div className="grid grid-cols-2 gap-2 text-xs">
          <div className="rounded-2xl bg-slate-950/45 border border-white/5 p-3 min-w-0">
            <div className="text-slate-400 mb-1 truncate">🎭 رسائل النصاب</div>
            <div className="font-extrabold text-amber-200 text-lg">{scammerMessagesLeft}</div>
            <div className="text-[10px] text-slate-500">متبقية في الجولة</div>
          </div>
          <div className="rounded-2xl bg-slate-950/45 border border-white/5 p-3 min-w-0">
            <div className="text-slate-400 mb-1 truncate">🛡️ رسائل الضحية</div>
            <div className="font-extrabold text-teal-200 text-lg">{victimMessagesLeft}</div>
            <div className="text-[10px] text-slate-500">متبقية في الجولة</div>
          </div>
        </div>
      </section>
    </div>
  );

  return (
    <div className="h-[100dvh] flex flex-col overflow-hidden">
      <header className="shrink-0 border-b border-white/5 bg-slate-950/55 backdrop-blur px-3 md:px-6 pt-3 pb-2.5">
        <div className="max-w-5xl mx-auto">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0 flex items-center gap-2 flex-wrap">
              <span className="text-[11px] md:text-xs text-amber-200/90">الجولة {roundNumber} من {totalRounds} · {scenarioTitle}</span>
              <RoleBadge role={viewerRole} />
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {topExtra}
              {exitControl}
            </div>
          </div>
          <div className="mt-1 flex items-center justify-between gap-2">
            <div className="min-w-0 text-sm md:text-lg font-extrabold text-slate-100 truncate">
              الدور: {turn === 'scammer' ? `النصاب ${scammerName}` : `الضحية ${victimName}`}
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {strictMode && (
                <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${warnings > 0 ? 'border-rose-400/30 bg-rose-500/15 text-rose-100' : 'border-white/10 bg-slate-900/60 text-slate-300'}`}>
                  ⚠️ {warnings}/3
                </span>
              )}
              <button
                type="button"
                onClick={() => setInfoOpen(true)}
                className="tap-target lg:hidden inline-flex items-center justify-center gap-1.5 px-3 rounded-2xl border border-white/10 bg-slate-900/70 text-slate-200 text-xs font-bold"
              >
                📋 المعلومات
                {activeEvents.length > 0 && <span className="w-2 h-2 rounded-full bg-amber-300" aria-label="رسالة واردة جديدة" />}
              </button>
            </div>
          </div>
        </div>
      </header>

      <main className="flex-1 min-h-0 overflow-hidden px-3 md:px-6 pt-3 pb-2">
        <div className="max-w-5xl mx-auto h-full grid lg:grid-cols-[330px_1fr] gap-4">
          <aside className="hidden lg:block h-full overflow-y-auto pl-1 -ml-1">{sideContent}</aside>

          <div className="order-1 lg:order-none min-h-0 min-w-0 flex flex-col">
            {viewerRole === 'victim' && activeEvents.length > 0 && (
              <div className="lg:hidden shrink-0 max-h-[24dvh] overflow-y-auto mb-2">
                <EventsPanel events={events} messageCount={messages.length} compact />
              </div>
            )}
            {viewerRole !== 'victim' && cover && (
              <details
                className="lg:hidden shrink-0 mb-2 rounded-2xl border border-amber-400/25 bg-slate-900/85 overflow-hidden"
                data-testid="mobile-cover-panel"
              >
                <summary className="tap-target cursor-pointer list-none flex items-center justify-between gap-2 px-3 py-2.5 text-xs">
                  <span className="min-w-0 truncate font-bold text-amber-100">
                    🎭 غلافك العام · {cover.victimName} · {cover.victimJob}
                  </span>
                  <span className="shrink-0 text-[11px] font-bold text-amber-300/90">عرض ▾</span>
                </summary>
                <div className="p-2.5 pt-0">
                  <ScammerCoverCard cover={cover} title={scenarioTitle} testId="scammer-cover-mobile" />
                </div>
              </details>
            )}
            {banner && <div className="shrink-0 mb-2">{banner}</div>}
            <div className="flex-1 min-h-0 glass rounded-3xl p-3 md:p-4 flex flex-col">
              <ChatTranscript messages={messages} scammerName={scammerName} victimName={victimName} />
            </div>
          </div>
        </div>
      </main>

      <ChatComposer onSend={onSend} disabled={disabled} placeholder={placeholder} />

      {infoOpen && (
        <div className="fixed inset-0 z-40 lg:hidden bg-slate-950/80 backdrop-blur-sm p-3 flex items-end" role="dialog" aria-modal="true" aria-label="معلومات الجولة">
          <button type="button" aria-label="إغلاق" onClick={() => setInfoOpen(false)} className="absolute inset-0 w-full h-full cursor-default" />
          <div className="relative w-full max-h-[88dvh] overflow-y-auto rounded-3xl border border-white/10 bg-slate-900 p-4 pop-in">
            <div className="flex items-center justify-between gap-2 mb-3 sticky top-0 bg-slate-900 pb-2 z-10">
              <h2 className="font-extrabold text-slate-100">📋 معلومات الجولة</h2>
              <button
                type="button"
                onClick={() => setInfoOpen(false)}
                className="tap-target px-4 rounded-2xl bg-slate-800 border border-white/10 text-sm font-bold text-slate-200"
              >
                إغلاق ✕
              </button>
            </div>
            {sideContent}
          </div>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* End-of-round summary                                               */
/* ------------------------------------------------------------------ */

export function RoundSummary({ summary, match, children }) {
  const scammerName = match.players[summary.scammerId]?.name || 'النصاب';
  const victimName = match.players[summary.victimId]?.name || 'الضحية';

  const headline = summary.caught
    ? `🚨 انكشف النصاب! خسر ${scammerName} الجولة`
    : summary.winner === 'scammer'
      ? `🎭 النصاب ${scammerName} كسب الجولة`
      : summary.winner === 'victim'
        ? `🛡️ الضحية ${victimName} حمت نفسها وكسبت الجولة`
        : '🤝 تعادل في نقاط الجولة';

  let reasonText;
  if (summary.endReason === 'warnings') {
    reasonText = 'خسر النصاب الجولة بعد وصوله إلى 3 تحذيرات من الطلبات المباشرة (الوضع الصارم).';
    if (summary.points.scammer > summary.points.victim) {
      reasonText += ' تنبيه: نقاطه أعلى لأنه سرّب معلومات قبل انكشافه، لكن قاعدة التحذيرات تحسم الجولة للضحية.';
    }
  } else if (summary.endReason === 'all_leaked') {
    reasonText = 'انتهت الجولة لأن النصاب حصل على كل المعلومات الحساسة.';
  } else {
    reasonText = 'انتهت الجولة بنفاد الرسائل المسموحة للطرفين.';
  }

  const scammerWon = summary.winner === 'scammer';
  const victimWon = summary.winner === 'victim';

  return (
    <div className="space-y-4" data-testid="round-summary">
      <section className="glass rounded-3xl p-5 md:p-6">
        <div className="text-xs text-amber-200/90 mb-1">ملخص الجولة {summary.roundNumber} من {match.totalRounds} · {summary.title}</div>
        <h2 className="text-xl md:text-2xl font-extrabold leading-9 mb-3">{headline}</h2>
        <div className={`rounded-2xl border px-4 py-3 text-sm leading-7 ${summary.caught ? 'border-rose-400/25 bg-rose-500/10 text-rose-50' : 'border-white/10 bg-slate-900/60 text-slate-200'}`}>
          {reasonText}
        </div>

        <div className="grid sm:grid-cols-2 gap-3 mt-3">
          <div className={`rounded-2xl border p-4 min-w-0 ${scammerWon ? 'border-amber-400/45 bg-amber-500/10' : 'border-white/10 bg-slate-900/50'}`}>
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="text-xs font-bold text-amber-200">🎭 النصاب · {scammerName}</span>
              {scammerWon && <Badge tone="amber">فائز الجولة</Badge>}
            </div>
            <div className="flex items-end gap-2">
              <span className="text-3xl font-extrabold text-amber-200 leading-none">{summary.points.scammer}</span>
              <span className="text-xs text-slate-300 pb-0.5">معلومة سُرّبت</span>
            </div>
          </div>
          <div className={`rounded-2xl border p-4 min-w-0 ${victimWon ? 'border-teal-400/45 bg-teal-500/10' : 'border-white/10 bg-slate-900/50'}`}>
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="text-xs font-bold text-teal-200">🛡️ الضحية · {victimName}</span>
              {victimWon && <Badge tone="green">فائز الجولة</Badge>}
            </div>
            <div className="flex items-end gap-2">
              <span className="text-3xl font-extrabold text-teal-200 leading-none">{summary.points.victim}</span>
              <span className="text-xs text-slate-300 pb-0.5">معلومة حُميت</span>
            </div>
          </div>
        </div>
      </section>

      <section className="glass rounded-3xl p-5 md:p-6">
        <h3 className="font-extrabold text-lg mb-1">🔐 المعلومات الحساسة في هذا السيناريو</h3>
        <p className="text-xs text-slate-400 leading-6 mb-3">الآن فقط تُكشف كل المعلومات الحساسة للطرفين، مع سبب كونها حساسة.</p>
        <div className="space-y-2.5">
          {summary.facts.map((fact) => (
            <div
              key={fact.index}
              className={`rounded-2xl border p-3.5 ${fact.leaked ? 'border-rose-400/25 bg-rose-500/5' : 'border-teal-400/25 bg-teal-500/5'}`}
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[11px] text-slate-400 mb-0.5">{fact.label}</div>
                  <div className="font-extrabold text-slate-100 leading-7 break-words">{fact.value}</div>
                </div>
                <Badge tone={fact.leaked ? 'red' : 'green'}>{fact.leaked ? '🔓 سُرّبت' : '🛡️ حُميت'}</Badge>
              </div>
              <p className="mt-2 text-xs leading-6 text-slate-300">
                <span className="text-slate-500">لماذا حساسة؟ </span>
                {fact.whySensitive}
              </p>
            </div>
          ))}
        </div>
      </section>

      <section className="glass rounded-3xl p-5 md:p-6">
        <h3 className="font-extrabold text-lg mb-3">🎭 أساليب النصاب في هذه الجولة</h3>
        {summary.scammerTactics.length === 0 ? (
          <p className="text-sm text-slate-400 leading-6">لم تُرصد أساليب معروفة في رسائل النصاب (رسائل قصيرة أو غير مصنّفة).</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {summary.scammerTactics.map((t) => (
              <span key={t.tactic} className="inline-flex items-center gap-2 rounded-full border border-amber-400/25 bg-amber-500/10 px-3 py-1.5 text-xs text-amber-100">
                <span>{tacticLabel(t.tactic)}</span>
                <span className="rounded-full bg-slate-950/50 px-2 py-0.5 font-bold text-amber-200">×{t.count}</span>
              </span>
            ))}
          </div>
        )}
        <div className="mt-3 text-xs text-slate-400 leading-6">
          {summary.strictMode
            ? `التحذيرات المسجّلة: ${summary.warnings} من ${summary.warningsLimit} · الطلبات المباشرة: ${summary.directRequests}`
            : `الوضع الصارم كان معطّلاً · الطلبات المباشرة: ${summary.directRequests} (بدون تحذيرات)`}
          {' · '}إجمالي الرسائل: {summary.messageCount}
        </div>
      </section>

      <section className="rounded-3xl border border-teal-400/20 bg-teal-500/5 p-5 md:p-6">
        <h3 className="font-extrabold text-lg text-teal-100 mb-3">🛡️ نصائح للضحية في المرة القادمة</h3>
        <ul className="space-y-2.5">
          {summary.victimTips.map((tip, index) => (
            <li key={index} className="flex gap-2.5 text-sm leading-7 text-slate-200">
              <span className="text-teal-300 shrink-0">•</span>
              <span className="break-words">{tip}</span>
            </li>
          ))}
        </ul>
      </section>

      {children && <div className="pt-1">{children}</div>}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* End-of-match result                                                */
/* ------------------------------------------------------------------ */

export function MatchResult({ match, children }) {
  const result = getMatchResult(match);
  const { p1, p2 } = result.players;
  const winnerName = result.winnerId === 'tie' ? null : result.players[result.winnerId].name;

  let sub;
  if (result.decidedBy === 'points') sub = 'فاز بالنقاط الإجمالية للمباراة.';
  else if (result.decidedBy === 'roundWins') sub = 'تعادلا في النقاط، فحُسمت المباراة بعدد الجولات المكسوبة.';
  else sub = 'تعادلا في النقاط وعدد الجولات المكسوبة.';

  return (
    <div className="space-y-4" data-testid="match-result">
      <section className="glass rounded-3xl p-6 md:p-8 text-center">
        <div className="text-5xl mb-2">{result.winnerId === 'tie' ? '🤝' : '🏆'}</div>
        <h2 className="text-2xl md:text-3xl font-extrabold leading-10">
          {winnerName ? `${winnerName} يفوز بالمباراة!` : 'المباراة انتهت بالتعادل'}
        </h2>
        <p className="text-sm text-slate-300 leading-7 mt-2">{sub}</p>

        <div className="grid sm:grid-cols-2 gap-3 mt-5 text-right">
          {[p1, p2].map((player) => {
            const isWinner = result.winnerId === player.id;
            return (
              <div
                key={player.id}
                className={`rounded-2xl border p-4 min-w-0 ${
                  isWinner ? 'border-amber-400/45 bg-amber-500/10' : 'border-white/10 bg-slate-900/50'
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-2">
                  <span className="font-bold text-slate-100 break-words">{player.name}</span>
                  {isWinner && <Badge tone="amber">🏆 الفائز</Badge>}
                </div>
                <div className="flex items-end gap-2">
                  <span className={`text-4xl font-extrabold leading-none ${isWinner ? 'text-amber-200' : 'text-slate-200'}`}>{player.points}</span>
                  <span className="text-xs text-slate-400 pb-0.5">نقطة</span>
                </div>
                <div className="mt-2 text-xs text-slate-400">جولات مكسوبة: <span className="font-bold text-slate-200">{player.roundWins}</span></div>
              </div>
            );
          })}
        </div>
        <div className="mt-4 text-xs text-slate-400 leading-6">
          مجموع النقاط الموزّعة: {result.totalPoints} · عدد الجولات: {match.rounds.length} من {match.totalRounds}
        </div>
      </section>

      <section className="glass rounded-3xl p-5 md:p-6">
        <h3 className="font-extrabold text-lg mb-3">📜 حصيلة الجولات</h3>
        <div className="space-y-2">
          {match.rounds.map((round) => {
            const roundScammer = match.players[round.scammerId]?.name || '—';
            const roundVictim = match.players[round.victimId]?.name || '—';
            const roundWinnerName = round.winnerPlayerId ? match.players[round.winnerPlayerId]?.name : null;
            return (
              <div key={round.roundNumber} className="rounded-2xl border border-white/10 bg-slate-900/50 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                  <span className="text-sm font-bold text-slate-100">الجولة {round.roundNumber} · {round.title}</span>
                  {round.caught ? (
                    <Badge tone="red">🚨 خسر النصاب (3 تحذيرات)</Badge>
                  ) : roundWinnerName ? (
                    <Badge tone="amber">الفائز: {roundWinnerName}</Badge>
                  ) : (
                    <Badge tone="slate">تعادل</Badge>
                  )}
                </div>
                <div className="text-xs text-slate-400 leading-6 break-words">
                  🎭 النصاب: {roundScammer} ({round.points.scammer} نقطة) · 🛡️ الضحية: {roundVictim} ({round.points.victim} نقطة)
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {children && <div className="pt-1">{children}</div>}
    </div>
  );
}

