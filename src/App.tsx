import { useEffect, useState } from 'react';
import { StartScreen, LevelSelect, OptionsScreen, InfoScreen } from './ui/screens';
import { GameScreen } from './ui/GameScreen';
import { audio } from './game/audio';
import { ensureInitialUnlockState } from './game/save';

type Route =
  | { name: 'start' }
  | { name: 'levels' }
  | { name: 'options' }
  | { name: 'info' }
  | { name: 'game'; index: number };

export default function App() {
  const [route, setRoute] = useState<Route>({ name: 'start' });

  useEffect(() => {
    ensureInitialUnlockState();
  }, []);

  // menu music whenever we are not in a level
  useEffect(() => {
    if (route.name !== 'game') audio.playMenuMusic();
  }, [route]);

  switch (route.name) {
    case 'start':
      return <StartScreen onPlay={() => setRoute({ name: 'levels' })} onOptions={() => setRoute({ name: 'options' })} />;
    case 'levels':
      return <LevelSelect onPlay={(i) => setRoute({ name: 'game', index: i })} />;
    case 'options':
      return (
        <OptionsScreen
          onBack={() => setRoute({ name: 'start' })}
          onInfo={() => setRoute({ name: 'info' })}
        />
      );
    case 'info':
      return <InfoScreen onBack={() => setRoute({ name: 'options' })} />;
    case 'game':
      return <GameScreen levelIndex={route.index} onExit={() => setRoute({ name: 'levels' })} />;
  }
}
