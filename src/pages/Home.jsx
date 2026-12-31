import { CHARACTERS } from '../data/characters/index.js';

export default function Home({ onStart, onTwoPlayer, progress, onReset }) {
  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <div className="w-full max-w-4xl grid md:grid-cols-2 gap-6 items-stretch">
        <div className="glass rounded-3xl p-8 md:p-10 shadow-2xl">
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-amber-500/10 border border-amber-400/20 text-amber-200 text-sm mb-5">
            <span>🎭</span><span>لعبة توعية بالهندسة الاجتماعية</span>
          </div>
          <h1 className="text-4xl md:text-5xl font-extrabold leading-tight mb-4">
            انصب <span className="text-amber-400">عليّ</span>
          </h1>
          <p className="text-slate-300 text-lg leading-8 mb-6">
            هل تقدر تقنع الناس يكشفوا أسرارهم؟ جرّب أساليب الإقناع والخداع في محادثات آمنة،
            وتعلّم كيف تحمي نفسك من الهندسة الاجتماعية في الواقع.
          </p>
          <div className="space-y-3 text-sm text-slate-300 mb-8">
            <div className="flex gap-2"><span className="text-amber-300">●</span><span>5 شخصيات مختلفة، لكل واحدة نقطة ضعف وأسلوب دفاع.</span></div>
            <div className="flex gap-2"><span className="text-amber-300">●</span><span>بدون ذكاء اصطناعي: كل شخصية تعمل بمنطق قواعد واضح.</span></div>
            <div className="flex gap-2"><span className="text-amber-300">●</span><span>هدفنا تعليمي: افهم الحيلة لتعرف كيف توقفها.</span></div>
          </div>
          <div className="mb-2 text-sm font-bold text-slate-200">اختر وضع اللعب</div>
          <div className="grid sm:grid-cols-2 gap-3 mb-4">
            <button
              type="button"
              onClick={onStart}
              className="tap-target text-right px-5 py-4 rounded-2xl bg-amber-400 hover:bg-amber-300 text-slate-950 transition shadow-lg shadow-amber-900/20"
            >
              <span className="block text-[11px] font-semibold opacity-70 mb-1">🎭 وضع الشخصيات</span>
              <span className="block font-extrabold text-lg leading-7">ابدأ اللعبة</span>
              <span className="block text-xs font-medium opacity-80 mt-0.5">ضد 5 شخصيات بخوارزمية قواعد</span>
            </button>
            <button
              type="button"
              onClick={onTwoPlayer}
              className="tap-target text-right px-5 py-4 rounded-2xl bg-teal-500/15 hover:bg-teal-500/25 text-teal-50 border border-teal-400/30 transition"
            >
              <span className="block text-[11px] font-semibold text-teal-200/80 mb-1">👥 نصاب ضد ضحية</span>
              <span className="block font-extrabold text-lg leading-7">لاعبان</span>
              <span className="block text-xs font-medium text-teal-100/70 mt-0.5">جهاز واحد أو جهازان أونلاين</span>
            </button>
          </div>
          <div className="flex flex-wrap gap-3">
            <button onClick={onReset} className="tap-target px-5 py-3 rounded-2xl bg-slate-800/80 hover:bg-slate-700 text-slate-200 border border-white/10 transition">
              إعادة التقدم
            </button>
            <a
              href="https://github.com/lamaSamiHamada/ansib-alay"
              target="_blank"
              rel="noreferrer"
              className="tap-target inline-flex items-center gap-2 px-5 py-3 rounded-2xl bg-slate-800/80 hover:bg-slate-700 text-slate-200 border border-white/10 transition"
            >
              <span>💻</span><span>صفحة المشروع على GitHub</span>
            </a>
          </div>
          <p className="mt-6 text-xs text-slate-400 leading-6 border-t border-white/10 pt-4">
            ⚠️ تنبيه: هذه اللعبة للتوعية والتعليم فقط. كل الشخصيات والأسرار وهمية، ولا تهدف لتعليم استغلال الناس بل لحمايتهم.
          </p>
        </div>

        <div className="glass rounded-3xl p-6 md:p-8 flex flex-col justify-between">
          <div>
            <h2 className="text-xl font-bold mb-4">ماذا ستتعلم؟</h2>
            <div className="space-y-3">
              {[
                ['🎭', 'انتحال الصفة', 'كيف يدّعي المهاجم أنه "من الدعم الفني" أو "المدير".'],
                ['⏱️', 'الاستعجال', 'لماذا الضغط بالوقت يجعلك تتخذ قراراً سيئاً.'],
                ['🧠', 'المبرر المنطقي', 'كيف تبدو القصة مقنعة عندما تحتوي تفاصيل صغيرة.'],
                ['🛡️', 'الدفاع', 'التحقق من الهوية عبر قناة ثانية هو خط الدفاع الأول.'],
              ].map(([icon, title, desc]) => (
                <div key={title} className="flex gap-3 p-3 rounded-2xl bg-slate-900/40 border border-white/5">
                  <div className="text-2xl">{icon}</div>
                  <div>
                    <div className="font-semibold text-slate-100">{title}</div>
                    <div className="text-sm text-slate-400">{desc}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
          <div className="mt-6 p-4 rounded-2xl bg-slate-950/40 border border-white/5">
            <div className="flex items-center justify-between text-sm">
              <span className="text-slate-300">التقدم</span>
              <span className="text-amber-300 font-semibold">{Object.keys(progress.wins || {}).length} / {CHARACTERS.length} مراحل</span>
            </div>
            <div className="mt-2 h-2.5 bg-slate-800 rounded-full overflow-hidden">
              <div className="h-full bg-amber-400 rounded-full" style={{ width: `${(Object.keys(progress.wins || {}).length / CHARACTERS.length) * 100}%` }} />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
