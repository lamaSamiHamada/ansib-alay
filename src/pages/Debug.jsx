import { useState } from 'react';
import { loadUnknownLog, clearUnknownLog } from '../utils/unknownLog.js';
import { getCharacterById } from '../data/characters/index.js';

export default function Debug() {
  const [entries, setEntries] = useState(() => loadUnknownLog());
  const [copied, setCopied] = useState(false);

  const grouped = entries.reduce((acc, e) => {
    const key = e.characterId || 'غير محدد';
    (acc[key] ||= []).push(e);
    return acc;
  }, {});

  function copyAll() {
    const lines = entries.map((e) => `[${e.characterId}] ${e.text} || ${e.normalized}`);
    const output = lines.join('\n');
    const done = () => { setCopied(true); setTimeout(() => setCopied(false), 1500); };
    if (globalThis.navigator?.clipboard?.writeText) {
      navigator.clipboard.writeText(output).then(done).catch(() => fallbackCopy(output, done));
    } else {
      fallbackCopy(output, done);
    }
  }

  function fallbackCopy(text, done) {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      done();
    } catch { /* ignore */ }
  }

  function handleClear() {
    clearUnknownLog();
    setEntries([]);
  }

  return (
    <div className="min-h-screen p-4 md:p-8" dir="rtl">
      <div className="max-w-4xl mx-auto glass rounded-3xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
          <div>
            <h1 className="text-2xl font-bold">جمل لم تفهمها اللعبة ({entries.length} / 200)</h1>
            <p className="text-sm text-slate-400 mt-1">مجمّعة حسب الشخصية لتطوير الكلمات المفتاحية.</p>
          </div>
          <div className="flex gap-2">
            <button onClick={copyAll} disabled={entries.length === 0} className="px-4 py-2.5 rounded-xl bg-amber-400 text-slate-950 font-bold text-sm disabled:opacity-40">
              {copied ? 'تم النسخ ✓' : 'نسخ الكل'}
            </button>
            <button onClick={handleClear} disabled={entries.length === 0} className="px-4 py-2.5 rounded-xl bg-slate-800 border border-white/10 text-sm disabled:opacity-40">
              مسح
            </button>
          </div>
        </div>

        {entries.length === 0 ? (
          <p className="text-slate-400 text-sm">لا توجد جمل مسجّلة بعد.</p>
        ) : (
          <div className="space-y-5">
            {Object.entries(grouped).map(([charId, items]) => (
              <section key={charId} className="rounded-2xl bg-slate-900/50 border border-white/5 p-4">
                <h2 className="font-bold text-amber-200 mb-3">
                  {charId === 'غير محدد' ? charId : (getCharacterById(charId)?.name || charId)} ({items.length})
                </h2>
                <ul className="space-y-2">
                  {items.map((e, i) => (
                    <li key={i} className="p-3 rounded-xl bg-slate-950/40 border border-white/5 text-sm">
                      <div className="text-slate-100">{e.text}</div>
                      <div className="text-xs text-slate-400 mt-1" dir="auto">{e.normalized}</div>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
