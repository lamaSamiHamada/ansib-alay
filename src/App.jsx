import { useEffect, useState } from 'react';
import { CHARACTERS, getCharacterById } from './data/characters/index.js';
import { loadProgress, recordWin, resetProgress } from './utils/storage.js';
import Home from './pages/Home.jsx';
import Intro from './pages/Intro.jsx';
import StageSelect from './pages/StageSelect.jsx';
import ChatScreen from './pages/ChatScreen.jsx';
import WinScreen from './pages/WinScreen.jsx';
import LoseScreen from './pages/LoseScreen.jsx';
import Debug from './pages/Debug.jsx';
import TwoPlayer from './pages/TwoPlayer.jsx';

const SCREENS = {
  HOME: 'home',
  INTRO: 'intro',
  SELECT: 'select',
  CHAT: 'chat',
  WIN: 'win',
  LOSE: 'lose',
  TWO_PLAYER: 'two_player',
};

export default function App() {
  const [screen, setScreen] = useState(SCREENS.HOME);
  const [progress, setProgress] = useState(() => loadProgress());
  const [currentId, setCurrentId] = useState(CHARACTERS[0].id);
  const [lastState, setLastState] = useState(null);
  const [lastSummary, setLastSummary] = useState(null);
  const [isDebug, setIsDebug] = useState(() => globalThis.location?.hash === '#debug');

  useEffect(() => {
    const onHash = () => setIsDebug(globalThis.location?.hash === '#debug');
    globalThis.addEventListener?.('hashchange', onHash);
    return () => globalThis.removeEventListener?.('hashchange', onHash);
  }, []);

  const currentCharacter = getCharacterById(currentId) || CHARACTERS[0];

  function startGame() {
    // short explanation before the first stage
    if (Object.keys(progress.wins || {}).length === 0) setScreen(SCREENS.INTRO);
    else setScreen(SCREENS.SELECT);
  }
  function openStage(id) { setCurrentId(id); setScreen(SCREENS.CHAT); }
  function handleWin(character, state, summary) {
    const p = recordWin(character.id, character.stage, summary);
    setProgress(p);
    setLastState(state);
    setLastSummary(summary);
    setScreen(SCREENS.WIN);
  }
  function handleLose(character, state, summary) {
    setLastState(state);
    setLastSummary(summary);
    setScreen(SCREENS.LOSE);
  }
  function nextStage() {
    const next = CHARACTERS.find(c => c.stage === currentCharacter.stage + 1);
    if (next) { setCurrentId(next.id); setScreen(SCREENS.CHAT); }
    else setScreen(SCREENS.HOME);
  }
  function replay() { setScreen(SCREENS.CHAT); }
  function goHome() { setScreen(SCREENS.HOME); }
  function handleReset() {
    resetProgress();
    setProgress(loadProgress());
  }

  if (isDebug) return <Debug />;

  return (
    <div className="min-h-screen text-slate-100">
      {screen === SCREENS.HOME && (
        <Home
          onStart={startGame}
          onTwoPlayer={() => setScreen(SCREENS.TWO_PLAYER)}
          progress={progress}
          onReset={handleReset}
        />
      )}
      {screen === SCREENS.TWO_PLAYER && <TwoPlayer onHome={goHome} />}
      {screen === SCREENS.INTRO && <Intro onContinue={() => setScreen(SCREENS.SELECT)} />}
      {screen === SCREENS.SELECT && <StageSelect progress={progress} onBack={goHome} onSelect={openStage} />}
      {screen === SCREENS.CHAT && (
        <ChatScreen
          key={currentId}
          character={currentCharacter}
          onExit={() => setScreen(SCREENS.SELECT)}
          onWin={handleWin}
          onLose={handleLose}
        />
      )}
      {screen === SCREENS.WIN && lastState && (
        <WinScreen character={currentCharacter} state={lastState} summary={lastSummary} onNext={nextStage} onReplay={replay} onHome={goHome} />
      )}
      {screen === SCREENS.LOSE && lastState && (
        <LoseScreen character={currentCharacter} state={lastState} summary={lastSummary} onReplay={replay} onHome={goHome} />
      )}
    </div>
  );
}
