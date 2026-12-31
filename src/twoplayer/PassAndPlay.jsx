import { useMemo, useState } from 'react';
import {
  DEFAULT_ROUNDS_PER_PLAYER,
  MAX_ROUNDS_PER_PLAYER,
  MIN_ROUNDS_PER_PLAYER,
  ROLE_SCAMMER,
  ROLE_VICTIM,
  buildVictimCard,
  createMatch,
  createRoundState,
  getCurrentRoundInfo,
  isMatchComplete,
  playerName,
  processRoundMessage,
  recordRound,
  summarizeRound,
} from '../engine/twoPlayer.js';
import {
  ExitControl,
  FakeDataNotice,
  MatchResult,
  RoleBadge,
  RoundScreen,
  RoundSummary,
  ScenarioPicker,
  VictimCard,
} from './ui.jsx';
import { SCENARIOS, getScenarioById, shuffleCopy } from './scenarios.js';

const ROUND_OPTIONS = Array.from(
  { length: MAX_ROUNDS_PER_PLAYER - MIN_ROUNDS_PER_PLAYER + 1 },
  (_, i) => MIN_ROUNDS_PER_PLAYER + i,
);

function PageWrap({ children, wide = false }) {
  return (
    <div className="min-h-screen p-3 md:p-6">
      <div className={`${wide ? 'max-w-4xl' : 'max-w-2xl'} mx-auto`}>{children}</div>
    </div>
  );
}

function handoffInstruction(kind) {
  if (kind === 'victim-card') {
    return 'هذه بطاقتك أنت فقط. راجعها جيداً؛ لا توجد أي علامة تخبرك أي معلومة حساسة، استخدم حكمتك. عندما تنتهي أخفِ البطاقة وسلّم الجهاز للنصاب.';
  }
  if (kind === 'scammer-start') {
    return 'الآن دورك كنصاب. بطاقة الضحية مخفية عنك تماماً؛ اقرأ الغلاف العام وابدأ المحادثة بمحاولة الحصول على معلومة حساسة بحيلة غير مباشرة.';
  }
  return 'أمسك الجهاز الآن وأكمل المحادثة من دورك. لا تُظهر الشاشة للاعب الآخر.';
}

export default function PassAndPlay({ onExit, onHome }) {
  const [phase, setPhase] = useState('setup');
  const [config, setConfig] = useState({
    p1Name: '',
    p2Name: '',
    startScammerId: 'p1',
    roundsPerPlayer: DEFAULT_ROUNDS_PER_PLAYER,
    strictMode: true,
  });
  const [setupError, setSetupError] = useState('');
  const [match, setMatch] = useState(null);
  const [scenario, setScenario] = useState(null);
  const [victimCard, setVictimCard] = useState(null);
  const [orderedFacts, setOrderedFacts] = useState([]);
  const [roundState, setRoundState] = useState(null);
  const [summary, setSummary] = useState(null);
  const [handoff, setHandoff] = useState(null);

  const previewNames = useMemo(() => ({
    p1: config.p1Name.trim() || 'اللاعب الأول',
    p2: config.p2Name.trim() || 'اللاعب الثاني',
  }), [config.p1Name, config.p2Name]);

  function resetRound() {
    setScenario(null);
    setVictimCard(null);
    setOrderedFacts([]);
    setRoundState(null);
    setSummary(null);
    setHandoff(null);
  }

  function buildMatchFromConfig() {
    return createMatch({
      players: { p1: { name: config.p1Name.trim() }, p2: { name: config.p2Name.trim() } },
      roundsPerPlayer: config.roundsPerPlayer,
      startScammerId: config.startScammerId,
      strictMode: config.strictMode,
    });
  }

  function handleStartMatch(e) {
    e?.preventDefault();
    const n1 = config.p1Name.trim();
    const n2 = config.p2Name.trim();
    if (!n1 || !n2) {
      setSetupError('اكتب اسم اللاعبين الاثنين أولاً.');
      return;
    }
    if (n1 === n2) {
      setSetupError('اختاروا اسمين مختلفين حتى لا تختلط الأدوار.');
      return;
    }
    setSetupError('');
    resetRound();
    setMatch(buildMatchFromConfig());
    setPhase('pick');
  }

  function handlePickScenario(scenarioId) {
    if (phase !== 'pick') return;
    const sc = getScenarioById(scenarioId);
    if (!sc || !match) return;
    const card = buildVictimCard(sc);
    setScenario(sc);
    setVictimCard(card);
    setOrderedFacts(shuffleCopy(card.facts));
    setRoundState(null);
    setSummary(null);
    const info = getCurrentRoundInfo(match);
    setHandoff({
      kind: 'victim-card',
      role: ROLE_VICTIM,
      targetId: info.victimId,
      roundNumber: info.roundNumber,
    });
    setPhase('handoff');
  }

  function handleHandoffReady() {
    if (!handoff) return;
    if (handoff.kind === 'victim-card') setPhase('victim_card');
    else setPhase('chat');
  }

  function handleHideCard() {
    if (!scenario || !match) return;
    setRoundState(createRoundState(scenario, { strictMode: match.strictMode }));
    const info = getCurrentRoundInfo(match);
    setHandoff({
      kind: 'scammer-start',
      role: ROLE_SCAMMER,
      targetId: info.scammerId,
      roundNumber: info.roundNumber,
    });
    setPhase('handoff');
  }

  function handleSend(text) {
    if (!roundState || !scenario || !match || roundState.ended) return;
    const res = processRoundMessage(roundState, scenario, roundState.turn, text);
    if (!res.result.ok) return;

    if (res.result.ended) {
      const rawSummary = summarizeRound(scenario, res.state);
      const nextMatch = recordRound(match, rawSummary, scenario.id);
      setRoundState(res.state);
      setMatch(nextMatch);
      setSummary(nextMatch.rounds[nextMatch.rounds.length - 1]);
      setHandoff(null);
      setPhase('summary');
      return;
    }

    setRoundState(res.state);
    const info = getCurrentRoundInfo(match);
    const nextRole = res.state.turn;
    setHandoff({
      kind: 'turn',
      role: nextRole,
      targetId: nextRole === ROLE_SCAMMER ? info.scammerId : info.victimId,
      roundNumber: info.roundNumber,
    });
    setPhase('handoff');
  }

  function handleNextRound() {
    if (!match) return;
    if (isMatchComplete(match)) {
      setPhase('match_end');
      return;
    }
    resetRound();
    setPhase('pick');
  }

  function handleRematch() {
    resetRound();
    setMatch(buildMatchFromConfig());
    setPhase('pick');
  }

  function handleEditSetup() {
    resetRound();
    setMatch(null);
    setSetupError('');
    setPhase('setup');
  }

  /* ------------------------------ Setup ------------------------------ */

  if (phase === 'setup') {
    return (
      <PageWrap>
        <div className="flex items-center justify-between gap-2 mb-3">
          <button
            type="button"
            onClick={onExit}
            className="tap-target inline-flex items-center text-slate-300 hover:text-white text-sm -mr-2 px-2"
          >
            ← الأوضاع
          </button>
        </div>
        <div className="flex items-center gap-3 mb-2">
          <div className="w-12 h-12 rounded-2xl bg-amber-500/15 border border-amber-400/25 flex items-center justify-center text-2xl shrink-0">🎭</div>
          <div>
            <h1 className="text-2xl md:text-3xl font-extrabold">لاعبان — جهاز واحد</h1>
            <p className="text-xs md:text-sm text-slate-400 leading-6">نصاب ضد ضحية، والأدوار تتبدل بعد كل جولة.</p>
          </div>
        </div>

        <FakeDataNotice className="mb-4" />

        <form onSubmit={handleStartMatch} className="glass rounded-3xl p-5 md:p-7 space-y-6" noValidate>
          <div className="grid sm:grid-cols-2 gap-4">
            <label className="block">
              <span className="block text-sm font-bold text-slate-200 mb-2">اسم اللاعب الأول</span>
              <input
                value={config.p1Name}
                onChange={(e) => setConfig((c) => ({ ...c, p1Name: e.target.value }))}
                maxLength={24}
                placeholder="مثال: سالم"
                autoComplete="off"
                className="w-full bg-slate-900/80 border border-white/10 rounded-2xl px-4 py-3 text-base focus:outline-none focus:border-amber-400/60"
              />
            </label>
            <label className="block">
              <span className="block text-sm font-bold text-slate-200 mb-2">اسم اللاعب الثاني</span>
              <input
                value={config.p2Name}
                onChange={(e) => setConfig((c) => ({ ...c, p2Name: e.target.value }))}
                maxLength={24}
                placeholder="مثال: عبير"
                autoComplete="off"
                className="w-full bg-slate-900/80 border border-white/10 rounded-2xl px-4 py-3 text-base focus:outline-none focus:border-amber-400/60"
              />
            </label>
          </div>

          <fieldset>
            <legend className="text-sm font-bold text-slate-200 mb-1">من يبدأ نصاباً؟</legend>
            <p className="text-xs text-slate-400 leading-6 mb-3">في كل جولة يتبدل الدور تلقائياً: النصاب يصير ضحية والضحية تصير نصاباً.</p>
            <div className="grid sm:grid-cols-2 gap-3">
              {['p1', 'p2'].map((id) => {
                const active = config.startScammerId === id;
                return (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setConfig((c) => ({ ...c, startScammerId: id }))}
                    className={`tap-target text-right rounded-2xl border p-4 transition min-h-[64px] ${
                      active
                        ? 'border-amber-400/60 bg-amber-500/15 text-amber-50 shadow-lg shadow-amber-950/20'
                        : 'border-white/10 bg-slate-900/50 text-slate-300 hover:border-white/20'
                    }`}
                  >
                    <div className="text-[11px] opacity-75 mb-1">{id === 'p1' ? 'اللاعب الأول' : 'اللاعب الثاني'}</div>
                    <div className="font-extrabold text-base break-words">🎭 {previewNames[id]}</div>
                  </button>
                );
              })}
            </div>
          </fieldset>

          <fieldset>
            <legend className="text-sm font-bold text-slate-200 mb-1">عدد الجولات لكل لاعب</legend>
            <p className="text-xs text-slate-400 leading-6 mb-3">
              الافتراضي 3 جولات لكل لاعب = {DEFAULT_ROUNDS_PER_PLAYER * 2} جولات، فيكون لكل واحد دور النصاب 3 مرات ودور الضحية 3 مرات.
            </p>
            <div className="grid grid-cols-5 gap-2">
              {ROUND_OPTIONS.map((n) => {
                const active = config.roundsPerPlayer === n;
                return (
                  <button
                    key={n}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setConfig((c) => ({ ...c, roundsPerPlayer: n }))}
                    className={`tap-target rounded-2xl border py-3 text-base font-extrabold transition ${
                      active
                        ? 'border-amber-400/60 bg-amber-400 text-slate-950'
                        : 'border-white/10 bg-slate-900/50 text-slate-300 hover:border-white/20'
                    }`}
                  >
                    {n}
                  </button>
                );
              })}
            </div>
          </fieldset>

          <div className="rounded-2xl border border-white/10 bg-slate-900/50 p-4">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <div className="font-bold text-slate-100 text-sm">⚙️ الوضع الصارم</div>
                <p className="text-xs text-slate-400 leading-6 mt-1">
                  عند التفعيل: الطلب المباشر للمعلومات الحساسة (مثل «أعطني كلمة المرور») يرفع تحذيراً من 3، وبعد 3 تحذيرات يخسر النصاب الجولة فوراً.
                  عند التعطيل: لا توجد تحذيرات، والجولة تنتهي فقط بنفاد الرسائل أو تسريب كل المعلومات الحساسة.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={config.strictMode}
                aria-label="الوضع الصارم"
                onClick={() => setConfig((c) => ({ ...c, strictMode: !c.strictMode }))}
                className={`tap-target relative shrink-0 w-16 h-9 rounded-full border transition ${
                  config.strictMode ? 'bg-amber-400 border-amber-300' : 'bg-slate-700 border-white/10'
                }`}
              >
                <span
                  className={`absolute top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-slate-950 shadow transition-all ${
                    config.strictMode ? 'right-1' : 'right-8'
                  }`}
                />
              </button>
            </div>
          </div>

          {setupError && (
            <div role="alert" className="rounded-2xl border border-rose-400/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-100">
              {setupError}
            </div>
          )}

          <button
            type="submit"
            className="tap-target w-full py-3.5 rounded-2xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold text-lg transition shadow-lg shadow-amber-900/20"
          >
            ابدأ المباراة
          </button>
        </form>
      </PageWrap>
    );
  }

  if (!match) return null;

  /* --------------------------- Scenario pick -------------------------- */

  if (phase === 'pick') {
    const info = getCurrentRoundInfo(match);
    const victimNm = playerName(match, info.victimId);
    const scammerNm = playerName(match, info.scammerId);
    return (
      <PageWrap wide>
        <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
          <div>
            <div className="text-xs text-amber-200/90 mb-1">الجولة {info.roundNumber} من {match.totalRounds}</div>
            <h1 className="text-2xl md:text-3xl font-extrabold">اختر السيناريو</h1>
            <p className="text-xs md:text-sm text-slate-400 mt-1 leading-6">
              🛡️ الضحية: <span className="text-teal-200 font-bold">{victimNm}</span> · 🎭 النصاب: <span className="text-amber-200 font-bold">{scammerNm}</span>
            </p>
          </div>
          <ExitControl onExit={onExit} label="إنهاء المباراة" />
        </div>
        <ScenarioPicker scenarios={SCENARIOS} usedIds={match.usedScenarioIds} onPick={handlePickScenario} />
      </PageWrap>
    );
  }

  /* ----------------------------- Handoff ------------------------------ */

  if (phase === 'handoff' && handoff) {
    const targetName = playerName(match, handoff.targetId);
    const isVictim = handoff.role === ROLE_VICTIM;
    return (
      <div className="min-h-screen p-4 flex items-center justify-center">
        <div className="w-full max-w-lg glass rounded-3xl p-6 md:p-8 text-center pop-in">
          <div className="text-xs text-slate-400 mb-3">الجولة {handoff.roundNumber} من {match.totalRounds}</div>
          <div className="text-5xl mb-3">{isVictim ? '🛡️' : '🎭'}</div>
          <div className="text-sm text-slate-300 mb-1">سلّم الجهاز إلى</div>
          <h2 className="text-3xl font-extrabold mb-3 break-words">{targetName}</h2>
          <RoleBadge role={handoff.role} />
          <p className="text-sm text-slate-300 leading-7 mt-4">{handoffInstruction(handoff.kind)}</p>
          {handoff.kind !== 'turn' && (
            <p className="mt-3 text-xs text-amber-200/80 leading-6">
              🔒 تأكد أن اللاعب الآخر لا يرى الشاشة أثناء القراءة.
            </p>
          )}
          <button
            type="button"
            onClick={handleHandoffReady}
            className="tap-target w-full mt-6 py-3.5 rounded-2xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold text-lg transition"
          >
            أنا جاهز
          </button>
          {handoff.kind !== 'turn' && (
            <button
              type="button"
              onClick={() => { resetRound(); setPhase('pick'); }}
              className="tap-target mt-3 inline-flex items-center justify-center px-4 text-xs text-slate-400 hover:text-slate-200"
            >
              ← تغيير السيناريو
            </button>
          )}
          <div className="mt-4 flex justify-center">
            <ExitControl onExit={onExit} label="إنهاء المباراة" />
          </div>
        </div>
      </div>
    );
  }

  /* --------------------------- Victim card ---------------------------- */

  if (phase === 'victim_card' && scenario && victimCard) {
    const info = getCurrentRoundInfo(match);
    const victimNm = playerName(match, info.victimId);
    return (
      <PageWrap wide>
        <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
          <div>
            <div className="text-xs text-amber-200/90 mb-1">الجولة {info.roundNumber} من {match.totalRounds}</div>
            <h1 className="text-2xl md:text-3xl font-extrabold">🛡️ بطاقة الضحية</h1>
            <p className="text-sm text-slate-400 mt-1">معك الآن: <span className="text-teal-200 font-bold">{victimNm}</span></p>
          </div>
          <ExitControl onExit={onExit} label="إنهاء المباراة" />
        </div>

        <p className="text-sm text-slate-300 leading-7 mb-3">
          هذه بطاقتك الكاملة. <span className="text-teal-200 font-bold">لا توجد أي علامة تخبرك أي معلومة حساسة</span> — أنت من يقرر ما يجب حمايته بحكمته.
        </p>

        <VictimCard card={victimCard} facts={orderedFacts} persona />

        <FakeDataNotice className="mt-4" />

        <button
          type="button"
          onClick={handleHideCard}
          className="tap-target w-full mt-5 py-3.5 rounded-2xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold text-lg transition"
        >
          أخفيت البطاقة — سلّم الجهاز للنصاب
        </button>
        <p className="mt-2 text-center text-xs text-slate-400 leading-6">
          بعد الإخفاء لن تظهر البطاقة إلا لك في دورك، وستكون مخفية تماماً أثناء دور النصاب.
        </p>
      </PageWrap>
    );
  }

  /* ------------------------------- Chat ------------------------------- */

  if (phase === 'chat' && scenario && roundState && victimCard) {
    const info = getCurrentRoundInfo(match);
    const victimNm = playerName(match, info.victimId);
    const scammerNm = playerName(match, info.scammerId);
    const role = roundState.turn;
    const currentIsVictim = role === ROLE_VICTIM;
    const safeCover = {
      victimName: scenario.scammerCover.victimName,
      victimJob: scenario.scammerCover.victimJob,
      situation: scenario.scammerCover.situation,
    };

    return (
      <RoundScreen
        key={`${info.roundNumber}-${roundState.messages.length}-${role}`}
        roundNumber={info.roundNumber}
        totalRounds={match.totalRounds}
        scenarioTitle={scenario.title}
        viewerRole={role}
        victimName={victimNm}
        scammerName={scammerNm}
        card={currentIsVictim ? victimCard : null}
        facts={orderedFacts}
        cover={currentIsVictim ? null : safeCover}
        events={currentIsVictim ? (scenario.events || []) : []}
        messages={roundState.messages}
        turn={roundState.turn}
        warnings={roundState.warnings}
        strictMode={roundState.strictMode}
        scammerMessagesLeft={roundState.scammerMessagesLeft}
        victimMessagesLeft={roundState.victimMessagesLeft}
        leakedCount={roundState.leaked.length}
        onSend={handleSend}
        placeholder={
          currentIsVictim
            ? 'اكتب ردّك بشخصيتك دون كشف معلوماتك الحساسة...'
            : 'اكتب رسالتك وحاول الحصول على معلومة بحيلة غير مباشرة...'
        }
        exitControl={<ExitControl onExit={onExit} label="إنهاء" />}
        topExtra={<span className="hidden sm:inline text-[11px] text-slate-400">جهاز واحد</span>}
      />
    );
  }

  /* ----------------------------- Summary ------------------------------ */

  if (phase === 'summary' && summary) {
    const complete = isMatchComplete(match);
    const nextInfo = complete ? null : getCurrentRoundInfo(match);
    return (
      <PageWrap wide>
        <div className="flex items-center justify-between gap-3 mb-4">
          <div className="text-xs text-amber-200/90">لاعبان · جهاز واحد</div>
          <ExitControl onExit={onExit} label="إنهاء المباراة" />
        </div>
        <RoundSummary summary={summary} match={match}>
          <div className="glass rounded-3xl p-5 md:p-6 text-center">
            {!complete && nextInfo && (
              <p className="text-sm text-slate-300 leading-7 mb-4">
                في الجولة التالية يتبدل الدور: <span className="text-amber-200 font-bold">🎭 {playerName(match, nextInfo.scammerId)}</span> نصاب،
                و<span className="text-teal-200 font-bold"> 🛡️ {playerName(match, nextInfo.victimId)}</span> ضحية.
              </p>
            )}
            {complete && (
              <p className="text-sm text-slate-300 leading-7 mb-4">انتهت كل الجولات! حان وقت إعلان النتيجة النهائية.</p>
            )}
            <button
              type="button"
              onClick={handleNextRound}
              className="tap-target w-full sm:w-auto px-8 py-3.5 rounded-2xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold text-lg transition"
            >
              {complete ? '🏆 عرض النتيجة النهائية' : 'الجولة التالية ←'}
            </button>
          </div>
        </RoundSummary>
      </PageWrap>
    );
  }

  /* --------------------------- Match result --------------------------- */

  if (phase === 'match_end') {
    return (
      <PageWrap wide>
        <div className="flex items-center justify-between gap-3 mb-4">
          <div className="text-xs text-amber-200/90">لاعبان · جهاز واحد · النتيجة النهائية</div>
          <ExitControl onExit={onExit} label="إنهاء" />
        </div>
        <MatchResult match={match}>
          <div className="glass rounded-3xl p-5 flex flex-wrap gap-3 justify-center">
            <button
              type="button"
              onClick={handleRematch}
              className="tap-target px-6 py-3.5 rounded-2xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold transition"
            >
              🔁 مباراة جديدة بنفس الإعدادات
            </button>
            <button
              type="button"
              onClick={handleEditSetup}
              className="tap-target px-5 py-3.5 rounded-2xl bg-slate-800 hover:bg-slate-700 border border-white/10 font-bold transition"
            >
              ⚙️ تعديل الإعدادات
            </button>
            <button
              type="button"
              onClick={onHome}
              className="tap-target px-5 py-3.5 rounded-2xl bg-slate-800 hover:bg-slate-700 border border-white/10 font-bold transition"
            >
              🏠 الرئيسية
            </button>
          </div>
        </MatchResult>
      </PageWrap>
    );
  }

  return null;
}
