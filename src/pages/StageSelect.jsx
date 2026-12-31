import { CHARACTERS } from '../data/characters/index.js';
import Badge from '../components/Badge.jsx';

export default function StageSelect({ progress, onBack, onSelect }) {
  return (
    <div className="min-h-screen p-4 md:p-8">
      <div className="max-w-5xl mx-auto">
        <div className="flex items-center justify-between gap-4 mb-6">
          <div>
            <button onClick={onBack} className="tap-target inline-flex items-center text-slate-300 hover:text-white text-sm mb-2 -mr-2 px-2">← الرجوع</button>
            <h2 className="text-3xl font-extrabold">اختر المرحلة</h2>
            <p className="text-slate-400 mt-1">كل شخصية أصعب من اللي قبلها. افتح المراحل بالترتيب.</p>
          </div>
          <Badge tone="amber">مفتوح حتى المرحلة {progress.unlockedStage}</Badge>
        </div>

        <div className="grid md:grid-cols-2 gap-4">
          {CHARACTERS.map((c) => {
            const unlocked = c.stage <= progress.unlockedStage;
            const won = !!progress.wins[c.id];
            return (
              <button
                key={c.id}
                onClick={() => unlocked && onSelect(c.id)}
                className={`text-right glass rounded-3xl p-5 border transition ${unlocked ? 'hover:border-amber-400/40 hover:bg-slate-800/60' : 'opacity-60 cursor-not-allowed'} ${won ? 'border-emerald-400/20' : 'border-white/5'}`}
              >
                <div className="flex items-start gap-4">
                  <div className="w-14 h-14 rounded-2xl bg-slate-900/70 flex items-center justify-center text-3xl border border-white/10">
                    {unlocked ? c.avatar : '🔒'}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap mb-1">
                      <span className="text-xs text-slate-400">المرحلة {c.stage}</span>
                      {won && <Badge tone="green">✓ تم الاختراق</Badge>}
                      {!unlocked && <Badge>مقفلة</Badge>}
                    </div>
                    <div className="text-xl font-bold text-slate-100">{c.name}</div>
                    <div className="text-sm text-amber-200/90 mb-2">{c.title}</div>
                    <p className="text-sm text-slate-400 leading-6 line-clamp-2">{c.background}</p>
                    <div className="mt-3 flex flex-wrap gap-2 text-xs">
                      <Badge>الثقة الابتدائية: {c.trustStart}</Badge>
                      <Badge>الشك الابتدائي: {c.suspicionStart}</Badge>
                    </div>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
