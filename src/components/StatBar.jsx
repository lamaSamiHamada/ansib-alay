function clamp(n, min, max) { return Math.max(min, Math.min(max, n)); }

export default function StatBar({ label, value, color, icon, marker, markerText }) {
  return (
    <div className="w-full">
      <div className="flex items-center justify-between text-xs text-slate-300 mb-1">
        <span>{icon} {label}</span>
        <span>{value}%</span>
      </div>
      <div className="relative">
        <div className="h-2.5 bg-slate-800/80 rounded-full overflow-hidden border border-white/5">
          <div className={`h-full rounded-full transition-all duration-500 ${color}`} style={{ width: `${clamp(value, 0, 100)}%` }} />
        </div>
        {marker != null && (
          <div
            className="absolute -top-1 bottom-[-1px] w-0.5 bg-amber-300 rounded-full"
            style={{ right: `${clamp(marker, 0, 100)}%` }}
            title={`${marker}%`}
          />
        )}
      </div>
      {markerText && <div className="mt-1 text-[11px] text-amber-200/80 leading-5">{markerText}</div>}
    </div>
  );
}
