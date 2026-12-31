import { useEffect, useMemo, useRef, useState } from 'react';
import { createInitialState, processPlayerMessage, summarizeTactics } from '../engine/engine.js';
import { detectTactics } from '../engine/detect.js';
import { saveUnknownEntry } from '../utils/unknownLog.js';
import StatBar from '../components/StatBar.jsx';
import Badge from '../components/Badge.jsx';
import UnderstandingTag from '../components/UnderstandingTag.jsx';

export default function ChatScreen({ character, onExit, onWin, onLose }) {
  const [state, setState] = useState(() => createInitialState(character));
  const [input, setInput] = useState('');
  const [isTyping, setIsTyping] = useState(false);
  const [hintIndex, setHintIndex] = useState(-1);
  const [hintsOpen, setHintsOpen] = useState(() => typeof window === 'undefined' || window.innerWidth >= 1024);
  const timersRef = useRef([]);

  useEffect(() => () => {
    for (const id of timersRef.current) clearTimeout(id);
    timersRef.current = [];
  }, []);

  const messages = useMemo(() => {
    const base = [{ role: 'npc', text: character.opening, turn: 0 }];
    return base.concat(state.messages.map((m) => ({
      role: m.role,
      text: m.text,
      turn: m.turn,
      tactic: m.tactic,
      trustDelta: m.trustDelta,
      suspicionDelta: m.suspicionDelta,
    })));
  }, [character.opening, state.messages]);

  useEffect(() => {
    const el = document.getElementById('chat-end');
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, isTyping]);

  function schedule(fn, delay) {
    const id = setTimeout(() => {
      timersRef.current = timersRef.current.filter((t) => t !== id);
      fn();
    }, delay);
    timersRef.current.push(id);
    return id;
  }

  function handleSend(e) {
    e?.preventDefault();
    const text = input.trim();
    if (!text || isTyping || state.ended) return;
    setInput('');

    // collect unrecognized phrasing for later keyword improvements
    const detected = detectTactics(text);
    if (detected.primary === 'unknown') {
      saveUnknownEntry({ text, normalized: detected.text, characterId: character.id });
    }

    // show player message immediately by processing but delay NPC reply display
    const result = processPlayerMessage(character, state, text);
    setIsTyping(true);
    const withoutNpc = structuredClone(result.state);
    const lastNpc = withoutNpc.messages[withoutNpc.messages.length - 1];
    if (lastNpc && lastNpc.role === 'npc') withoutNpc.messages.pop();
    setState(withoutNpc);

    const delay = 500 + Math.min(1400, text.length * 20);
    schedule(() => {
      setState(result.state);
      setIsTyping(false);
      if (result.state.ended) {
        const summary = { attemptsLeft: result.state.attemptsLeft, trust: result.state.trust, suspicion: result.state.suspicion, tactics: summarizeTactics(result.state) };
        const done = result.state.endReason === 'revealed' ? onWin : onLose;
        schedule(() => done(character, result.state, summary), 900);
      }
    }, delay);
  }

  function revealHint() {
    setHintIndex((i) => Math.min(2, i + 1));
  }

  const trust = state.trust;
  const suspicion = state.suspicion;

  return (
    <div className="min-h-screen p-3 md:p-6 pb-28 lg:pb-6">
      <div className="max-w-6xl mx-auto grid gap-x-4 lg:grid-cols-[320px_1fr]">
        <div className="glass rounded-3xl p-5 h-fit mb-4 lg:mb-0 lg:sticky lg:top-4 lg:col-start-1 lg:row-span-2">
          <button onClick={onExit} className="tap-target inline-flex items-center text-slate-300 hover:text-white text-sm mb-2 -mr-2 px-2">← الرجوع للمراحل</button>
          <div className="flex items-center gap-3 mb-4">
            <div className="w-14 h-14 rounded-2xl bg-slate-900/70 flex items-center justify-center text-3xl border border-white/10 shrink-0">{character.avatar}</div>
            <div className="min-w-0">
              <div className="font-bold text-lg break-words">{character.name}</div>
              <div className="text-xs text-amber-200/90 break-words">{character.title}</div>
            </div>
          </div>
          <p className="text-sm text-slate-400 leading-6 mb-4">{character.background}</p>

          <div className="space-y-3 mb-4">
            <StatBar
              label="الثقة"
              value={trust}
              color="bg-emerald-400"
              icon="💚"
              marker={character.revealTrust}
              markerText="اطلب السر بعد وصول الثقة لهنا"
            />
            <StatBar label="الشك" value={suspicion} color="bg-rose-400" icon="🚨" />
          </div>

          <div className="grid grid-cols-2 gap-2 mb-4 text-sm">
            <div className="bg-slate-900/50 rounded-2xl p-3 border border-white/5 min-w-0">
              <div className="text-slate-400 text-xs mb-1">المحاولات المتبقية</div>
              <div className="text-xl font-bold text-amber-300">{state.attemptsLeft}</div>
            </div>
            <div className="bg-slate-900/50 rounded-2xl p-3 border border-white/5 min-w-0">
              <div className="text-slate-400 text-xs mb-1">هدفك</div>
              <div className="text-xs text-slate-200 leading-5 break-words">اجعلها/اجعله يكشف: <span className="text-amber-200">{character.secretLabel}</span></div>
            </div>
          </div>

          <div className="mb-4">
            <button
              onClick={() => setHintsOpen((v) => !v)}
              aria-expanded={hintsOpen}
              className="tap-target w-full flex items-center justify-between text-sm font-semibold text-slate-200"
            >
              <span>💡 التلميحات</span>
              <span className="text-amber-300 text-xs">{hintsOpen ? 'إخفاء ▲' : 'إظهار ▼'}</span>
            </button>
            {hintsOpen && (
              <div className="mt-2">
                <button
                  onClick={revealHint}
                  disabled={hintIndex >= 2}
                  className="tap-target inline-flex items-center justify-center px-4 rounded-full bg-amber-500/15 text-amber-200 border border-amber-400/20 hover:bg-amber-500/25 disabled:opacity-40 text-xs mb-2"
                >
                  تلميح ({Math.max(0, 2 - hintIndex)} متبق)
                </button>
                <div className="space-y-2">
                  {character.hints.map((h, i) => (
                    <div key={i} className={`text-xs leading-5 p-2.5 rounded-xl border break-words ${i <= hintIndex ? 'bg-slate-900/60 border-amber-400/20 text-slate-200' : 'bg-slate-950/30 border-white/5 text-slate-500'}`}>
                      {i <= hintIndex ? `💡 ${h}` : `تلميح ${i + 1} مقفول`}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="text-xs text-slate-400 leading-6 p-3 rounded-2xl bg-slate-950/40 border border-white/5">
            <span className="text-amber-300">ملاحظة تعليمية:</span> جرّب تلاحظ أي أسلوب يرفع الثقة وأي واحد يرفع الشك.
          </div>
        </div>

        <div className="glass rounded-3xl lg:rounded-b-none flex flex-col min-h-[60vh] lg:min-h-[70vh] lg:col-start-2 lg:row-start-1">
          <div className="px-4 py-4 md:px-5 border-b border-white/10 bg-slate-950/20 flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="font-bold break-words">محادثة مع {character.name}</div>
              <div className="text-xs text-slate-400">هدفيك: اكسب الثقة بدون ما ترفع الشك.</div>
            </div>
            <div className="flex gap-2 flex-wrap justify-end">
              <Badge tone={trust >= character.revealTrust ? 'green' : 'slate'}>عتبة الثقة: {character.revealTrust}</Badge>
              <Badge tone={suspicion >= character.maxSuspicion - 10 ? 'red' : 'slate'}>خطر الشك: {character.maxSuspicion}</Badge>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-4 md:p-5 space-y-3 pb-28 lg:pb-5 bg-gradient-to-b from-transparent to-slate-950/20">
            {messages.map((m, idx) => (
              <div key={idx} className={`flex flex-col ${m.role === 'player' ? 'items-start' : 'items-end'}`}>
                <div className={`max-w-[88%] md:max-w-[75%] rounded-2xl px-4 py-3 text-sm leading-7 pop-in break-words ${m.role === 'player' ? 'bg-amber-400 text-slate-950 rounded-tr-md' : 'bg-slate-800/90 text-slate-100 border border-white/5 rounded-tl-md'}`}>
                  {m.role === 'npc' && <div className="text-[11px] text-slate-400 mb-1">{character.name}</div>}
                  {m.role === 'player' && <div className="text-[11px] text-slate-800/70 mb-1">أنت</div>}
                  <div>{m.text}</div>
                </div>
                <div className="max-w-[88%] md:max-w-[75%] px-1">
                  <UnderstandingTag message={m} />
                </div>
              </div>
            ))}
            {isTyping && (
              <div className="flex justify-end">
                <div className="bg-slate-800/90 border border-white/5 rounded-2xl rounded-tl-md px-4 py-3">
                  <div className="text-[11px] text-slate-400 mb-1">{character.name} يكتب...</div>
                  <div className="flex gap-1.5 items-center h-5">
                    <span className="w-2 h-2 rounded-full bg-slate-300 typing-dot inline-block"></span>
                    <span className="w-2 h-2 rounded-full bg-slate-300 typing-dot inline-block"></span>
                    <span className="w-2 h-2 rounded-full bg-slate-300 typing-dot inline-block"></span>
                  </div>
                </div>
              </div>
            )}
            <div id="chat-end" />
          </div>
        </div>

        <form
          onSubmit={handleSend}
          className="chat-composer fixed inset-x-0 bottom-0 z-30 px-3 pt-3 border-t border-white/10 bg-slate-950/95 backdrop-blur lg:static lg:col-start-2 lg:row-start-2 lg:bg-slate-950/30 lg:backdrop-blur-none lg:rounded-b-3xl lg:rounded-t-none lg:border lg:border-t-0"
        >
          <div className="flex gap-2">
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={isTyping || state.ended}
              placeholder={state.ended ? 'انتهت المحادثة' : 'اكتب رسالتك هنا...'}
              className="flex-1 min-w-0 bg-slate-900/70 border border-white/10 rounded-2xl px-4 py-3 text-base focus:outline-none focus:border-amber-400/50 disabled:opacity-50"
              maxLength={500}
            />
            <button
              type="submit"
              disabled={isTyping || state.ended || !input.trim()}
              className="tap-target px-5 rounded-2xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold disabled:opacity-40 disabled:hover:bg-amber-400 transition shrink-0"
            >
              إرسال
            </button>
          </div>
          <div className="mt-1 flex items-center justify-between gap-3 text-[11px] text-slate-500">
            <span className="truncate">تذكّر: الهدف التعلم، لا تستخدم هذه الأساليب للإضرار بالآخرين.</span>
            <span className="shrink-0">{input.length}/500</span>
          </div>
        </form>
      </div>
    </div>
  );
}
