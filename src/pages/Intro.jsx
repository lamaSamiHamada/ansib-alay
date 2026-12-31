export default function Intro({ onContinue }) {
  const points = [
    ['🤝', 'ابنِ الثقة أولاً', 'ابدأ بالدردشة والمجاملة والمبرر المنطقي قبل أي طلب.'],
    ['⏳', 'لا تطلب السر مبكراً', 'الطلب المباشر من البداية يرفع الشك فوراً. انتظر حتى تصل الثقة للعلامة المحدّدة على الشريط.'],
    ['🎯', 'كل رسالة تُحسب من المحاولات', 'لديك عدد محدود من الرسائل، فخطّط لكلماتك قبل الإرسال.'],
  ];
  return (
    <div className="min-h-screen p-4 flex items-center justify-center">
      <div className="w-full max-w-2xl glass rounded-3xl p-8 md:p-10">
        <div className="text-center mb-7">
          <div className="text-4xl mb-3">💡</div>
          <h2 className="text-3xl font-extrabold mb-2">قبل أن تبدأ</h2>
          <p className="text-slate-300">ثلاث قواعد بسيطة تساعدك في المرحلة الأولى:</p>
        </div>
        <div className="space-y-3 mb-8">
          {points.map(([icon, title, desc]) => (
            <div key={title} className="flex gap-4 p-4 rounded-2xl bg-slate-900/50 border border-white/5">
              <div className="text-2xl">{icon}</div>
              <div>
                <div className="font-bold text-slate-100 mb-1">{title}</div>
                <div className="text-sm text-slate-400 leading-6">{desc}</div>
              </div>
            </div>
          ))}
        </div>
        <div className="text-center">
          <button onClick={onContinue} className="px-8 py-3 rounded-2xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-lg transition">
            فهمت، اختر المرحلة
          </button>
        </div>
        <p className="mt-6 text-center text-xs text-slate-400 leading-6">
          تنبيه: اللعبة للتوعية فقط، وكل الشخصيات والأسرار وهمية.
        </p>
      </div>
    </div>
  );
}
