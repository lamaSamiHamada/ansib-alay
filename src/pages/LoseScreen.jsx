import { summarizeTactics } from '../engine/engine.js';
import { tacticLabel } from '../components/tacticLabel.js';

export default function LoseScreen({ character, state, summary, onReplay, onHome }) {
  const tactics = summary?.tactics || summarizeTactics(state);
  const reasonText = state.endReason === 'suspicion'
    ? 'الشك وصل للحد الأقصى، فالشخصية أوقفت المحادثة.'
    : 'استنفدت المحاولات قبل بناء ثقة كافية.';

  const risky = [...tactics].sort((a, b) => b.suspicion - a.suspicion).filter(t => t.suspicion > 0).slice(0, 3);

  return (
    <div className="min-h-screen p-4 flex items-center justify-center">
      <div className="w-full max-w-4xl glass rounded-3xl p-6 md:p-8">
        <div className="text-center mb-6">
          <div className="text-5xl mb-3">🚫</div>
          <h2 className="text-3xl font-extrabold mb-2">انكشفت محاولتك</h2>
          <p className="text-slate-300">{reasonText}</p>
        </div>

        <div className="grid md:grid-cols-2 gap-4 mb-5">
          <div className="rounded-2xl bg-rose-500/10 border border-rose-400/20 p-4">
            <div className="text-sm text-rose-200 mb-2">ماذا أثار الشك؟</div>
            {risky.length === 0 ? (
              <p className="text-sm text-slate-300">لم تستخدم أسلوباً خاطئاً بوضوح، لكنك لم تبنِ ثقة كافية قبل طلب السر.</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {risky.map(t => (
                  <li key={t.tactic} className="flex items-center justify-between bg-slate-950/40 rounded-xl px-3 py-2 border border-white/5">
                    <span>{tacticLabel(t.tactic)}</span>
                    <span className="text-rose-300">+{t.suspicion} شك</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="rounded-2xl bg-slate-900/50 border border-white/5 p-4">
            <div className="text-sm text-slate-300 mb-3">ملخص الأداء</div>
            <div className="space-y-2 text-sm">
              <div className="flex justify-between"><span className="text-slate-400">الثقة النهائية</span><span className="text-emerald-300 font-semibold">{state.trust}%</span></div>
              <div className="flex justify-between"><span className="text-slate-400">الشك النهائي</span><span className="text-rose-300 font-semibold">{state.suspicion}%</span></div>
              <div className="flex justify-between"><span className="text-slate-400">المحاولات المتبقية</span><span className="text-amber-300 font-semibold">{state.attemptsLeft}</span></div>
            </div>
          </div>
        </div>

        <div className="rounded-2xl bg-amber-500/10 border border-amber-400/20 p-4 mb-6">
          <h3 className="font-bold text-amber-200 mb-2">💡 نصيحة للمحاولة القادمة</h3>
          <p className="text-sm text-slate-200 leading-7 mb-2">{character.hints[1] || character.hints[0]}</p>
          <p className="text-sm text-slate-300 leading-7"><span className="text-slate-400">تذكّر درس الشخصية:</span> {character.lesson}</p>
        </div>

        <div className="flex flex-wrap gap-3 justify-center">
          <button onClick={onReplay} className="px-6 py-3 rounded-2xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold transition">حاول مرة أخرى</button>
          <button onClick={onHome} className="px-5 py-3 rounded-2xl bg-slate-800 hover:bg-slate-700 border border-white/10 transition">الرئيسية</button>
        </div>
      </div>
    </div>
  );
}
