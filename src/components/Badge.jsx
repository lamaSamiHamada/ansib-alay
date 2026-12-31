export default function Badge({ children, tone = 'slate' }) {
  const tones = {
    slate: 'bg-slate-700/60 text-slate-200 border-slate-600/50',
    amber: 'bg-amber-500/15 text-amber-200 border-amber-400/30',
    green: 'bg-emerald-500/15 text-emerald-200 border-emerald-400/30',
    red: 'bg-rose-500/15 text-rose-200 border-rose-400/30',
  };
  return <span className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs border ${tones[tone]}`}>{children}</span>;
}
