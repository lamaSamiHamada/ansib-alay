import { tacticLabel } from './tacticLabel.js';

function effectText(trustDelta = 0, suspicionDelta = 0) {
  const t = Number(trustDelta) || 0;
  const s = Number(suspicionDelta) || 0;
  const parts = [];
  if (t > 0) parts.push(`الثقة +${t}`);
  else if (t < 0) parts.push('الثقة انخفضت');
  if (s > 0) parts.push(`الشك +${s}`);
  else if (s < 0) parts.push('الشك انخفض');
  return parts.length ? parts.join(' · ') : 'بلا تغيير';
}

export default function UnderstandingTag({ message }) {
  if (!message || message.role !== 'player') return null;
  const tactic = message.tactic || 'unknown';

  if (tactic === 'unknown') {
    return (
      <div className="mt-1 text-[11px] leading-5 text-amber-200/80">
        ما فهمت أسلوبك، جرّب جملة أوضح
      </div>
    );
  }

  return (
    <div className="mt-1 text-[11px] leading-5 text-slate-300/90">
      فهمتها: {tacticLabel(tactic)} · {effectText(message.trustDelta, message.suspicionDelta)}
    </div>
  );
}
