import { useState } from 'react';
import PassAndPlay from '../twoplayer/PassAndPlay.jsx';
import OnlineTwoPlayer from '../twoplayer/OnlineTwoPlayer.jsx';
import { FakeDataNotice } from '../twoplayer/ui.jsx';

export default function TwoPlayer({ onHome }) {
  const [mode, setMode] = useState('select');

  if (mode === 'pass') {
    return <PassAndPlay onExit={() => setMode('select')} onHome={onHome} />;
  }
  if (mode === 'online') {
    return <OnlineTwoPlayer onExit={() => setMode('select')} onHome={onHome} />;
  }

  return (
    <div className="min-h-screen p-4 md:p-8">
      <div className="max-w-3xl mx-auto">
        <button
          type="button"
          onClick={onHome}
          className="tap-target inline-flex items-center text-slate-300 hover:text-white text-sm mb-3 -mr-2 px-2"
        >
          ← الرئيسية
        </button>
        <div className="flex items-center gap-3 mb-2">
          <div className="w-12 h-12 rounded-2xl bg-amber-500/15 border border-amber-400/25 flex items-center justify-center text-2xl shrink-0">👥</div>
          <div>
            <h1 className="text-2xl md:text-3xl font-extrabold">لاعبان — نصاب ضد ضحية</h1>
            <p className="text-xs md:text-sm text-slate-400 leading-6">واحد يحاول الخداع والآخر يحمي أسراره. اختر كيف تلعبان.</p>
          </div>
        </div>

        <FakeDataNotice className="mt-4" />

        <div className="grid md:grid-cols-2 gap-4 mt-5">
          <button
            type="button"
            onClick={() => setMode('pass')}
            className="tap-target text-right glass rounded-3xl p-5 md:p-6 border border-white/10 hover:border-amber-400/40 hover:bg-slate-800/60 transition"
          >
            <div className="text-3xl mb-2">📱</div>
            <div className="text-xl font-extrabold mb-1">جهاز واحد</div>
            <div className="text-xs text-amber-200/90 mb-2">Pass &amp; Play</div>
            <p className="text-sm text-slate-400 leading-6">
              لاعبان على نفس الجهاز. الجهاز ينتقل بين اللاعبين مع شاشة خصوصية قبل كل دور، وبطاقة الضحية تُخفى أثناء دور النصاب.
            </p>
            <div className="mt-4 text-sm font-bold text-amber-300">ابدأ ←</div>
          </button>

          <button
            type="button"
            onClick={() => setMode('online')}
            className="tap-target text-right glass rounded-3xl p-5 md:p-6 border border-white/10 hover:border-teal-400/40 hover:bg-slate-800/60 transition"
          >
            <div className="text-3xl mb-2">🌐</div>
            <div className="text-xl font-extrabold mb-1">أونلاين بجهازين</div>
            <div className="text-xs text-teal-200/90 mb-2">غرفة برمز من 6 حروف</div>
            <p className="text-sm text-slate-400 leading-6">
              المضيف ينشئ غرفة ويختار السيناريو، والضيف ينضم بالرمز. التحقق من التسريب والطلبات المباشرة يتم على جهاز الضحية.
            </p>
            <div className="mt-4 text-sm font-bold text-teal-300">ابدأ ←</div>
          </button>
        </div>

        <section className="glass rounded-3xl p-5 md:p-6 mt-4">
          <h2 className="font-extrabold text-lg mb-3">كيف تعمل الجولة؟</h2>
          <ul className="space-y-2.5 text-sm text-slate-300 leading-7">
            <li className="flex gap-2"><span className="text-amber-300 shrink-0">•</span><span>3 جولات لكل لاعب افتراضياً، والهدف أن يجمع كل لاعب أكبر عدد من النقاط في الدورين.</span></li>
            <li className="flex gap-2"><span className="text-amber-300 shrink-0">•</span><span>الضحية ترى بطاقة تعريف كاملة بدون أي علامة على المعلومات الحساسة، والنصاب يرى غلافاً عاماً فقط (اسم الضحية وعملها وفكرة موقف).</span></li>
            <li className="flex gap-2"><span className="text-amber-300 shrink-0">•</span><span>كل معلومة حساسة يكشفها النصاب = نقطة له، وكل معلومة حساسة تبقى محمية = نقطة للضحية.</span></li>
            <li className="flex gap-2"><span className="text-amber-300 shrink-0">•</span><span>في «الوضع الصارم»: الطلب المباشر للمعلومات الحساسة يرفع تحذيراً من 3، وبعد 3 تحذيرات يخسر النصاب الجولة فوراً.</span></li>
            <li className="flex gap-2"><span className="text-amber-300 shrink-0">•</span><span>الجولة تنتهي بنفاد الرسائل المسموحة (12 لكل طرف افتراضياً)، أو تسريب كل المعلومات الحساسة، أو 3 تحذيرات في الوضع الصارم.</span></li>
          </ul>
        </section>
      </div>
    </div>
  );
}
