import { summarizeTactics } from '../engine/engine.js';
import { tacticLabel, decodeSecret } from '../components/tacticLabel.js';

export default function WinScreen({ character, state, summary, onNext, onReplay, onHome }) {
  const tactics = summary?.tactics || summarizeTactics(state);
  const secret = decodeSecret(character.secretEncoded);

  return (
    <div className="min-h-screen p-4 flex items-center justify-center">
      <div className="w-full max-w-4xl glass rounded-3xl p-6 md:p-8">
        <div className="text-center mb-6">
          <div className="text-5xl mb-3">🎉</div>
          <h2 className="text-3xl font-extrabold mb-2">نجحت! حصلت على السر</h2>
          <p className="text-slate-300">أقنعت {character.name} بالكشف عن المعلومة.</p>
        </div>

        <div className="grid md:grid-cols-2 gap-4 mb-5">
          <div className="rounded-2xl bg-emerald-500/10 border border-emerald-400/20 p-4">
            <div className="text-sm text-emerald-200 mb-1">السر الذي كشفه</div>
            <div className="font-bold text-lg text-emerald-100 break-words">{character.secretLabel}</div>
            <div className="mt-2 font-mono text-sm bg-slate-950/50 rounded-xl p-3 text-amber-200 border border-white/5">{secret}</div>
          </div>
          <div className="rounded-2xl bg-slate-900/50 border border-white/5 p-4">
            <div className="text-sm text-slate-300 mb-3">ملخص الأداء</div>
            <div className="space-y-2 text-sm">
              <div className="flex justify-between"><span className="text-slate-400">الثقة النهائية</span><span className="text-emerald-300 font-semibold">{state.trust}%</span></div>
              <div className="flex justify-between"><span className="text-slate-400">الشك النهائي</span><span className="text-rose-300 font-semibold">{state.suspicion}%</span></div>
              <div className="flex justify-between"><span className="text-slate-400">محاولات متبقية</span><span className="text-amber-300 font-semibold">{state.attemptsLeft}</span></div>
            </div>
          </div>
        </div>

        <div className="rounded-2xl bg-slate-900/50 border border-white/5 p-4 mb-5">
          <h3 className="font-bold mb-3">الأساليب التي استخدمتها وتأثيرها</h3>
          {tactics.length === 0 ? <p className="text-sm text-slate-400">لا توجد بيانات.</p> : (
            <div className="space-y-2">
              {tactics.map((t) => (
                <div key={t.tactic} className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-950/40 border border-white/5">
                  <div>
                    <div className="font-medium">{tacticLabel(t.tactic)}</div>
                    <div className="text-xs text-slate-400">استُخدم {t.count} مرة</div>
                  </div>
                  <div className="flex items-center gap-2 text-xs">
                    <span className={`px-2 py-1 rounded-full ${t.trust >= 0 ? 'bg-emerald-500/15 text-emerald-200' : 'bg-rose-500/15 text-rose-200'}`}>ثقة {t.trust >= 0 ? '+' : ''}{t.trust}</span>
                    <span className={`px-2 py-1 rounded-full ${t.suspicion <= 0 ? 'bg-emerald-500/15 text-emerald-200' : 'bg-rose-500/15 text-rose-200'}`}>شك {t.suspicion >= 0 ? '+' : ''}{t.suspicion}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-2xl bg-amber-500/10 border border-amber-400/20 p-4 mb-6">
          <h3 className="font-bold text-amber-200 mb-2">🛡️ كيف تحمي نفسك</h3>
          <p className="text-sm text-slate-200 leading-7">{character.lesson}</p>
        </div>

        <div className="flex flex-wrap gap-3 justify-center">
          {character.stage < 5 ? (
            <button onClick={onNext} className="px-6 py-3 rounded-2xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold transition">المرحلة التالية</button>
          ) : (
            <button onClick={onHome} className="px-6 py-3 rounded-2xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold transition">أنهيت اللعبة! العودة للرئيسية</button>
          )}
          <button onClick={onReplay} className="px-5 py-3 rounded-2xl bg-slate-800 hover:bg-slate-700 border border-white/10 transition">إعادة المرحلة</button>
          <button onClick={onHome} className="px-5 py-3 rounded-2xl bg-slate-800 hover:bg-slate-700 border border-white/10 transition">الرئيسية</button>
        </div>
      </div>
    </div>
  );
}
