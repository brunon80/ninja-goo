// In-game screen: three.js canvas + DOM HUD (pause, tutorial, victory overlay),
// reproducing the original hudLayer overlays.

import { useEffect, useRef } from 'react';
import { GameController } from '../game/gameController';
import { SCENARIOS } from '../game/constants';
import { useViewport } from './screens';

export function GameScreen({ levelIndex, onExit }: { levelIndex: number; onExit(): void }) {
  const scenario = SCENARIOS[levelIndex];
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const pauseRef = useRef<HTMLButtonElement>(null);
  const tutorialRef = useRef<HTMLDivElement>(null);
  const tutorialGlassRef = useRef<HTMLDivElement>(null);
  const victoryRef = useRef<HTMLDivElement>(null);
  const victoryWellRef = useRef<HTMLDivElement>(null);
  const victoryAttemptRef = useRef<HTMLDivElement>(null);
  const victoryJumpsRef = useRef<HTMLDivElement>(null);
  const setaRef = useRef<HTMLImageElement>(null);
  const ctrlRef = useRef<GameController | null>(null);

  const vp = useViewport();

  // pause button placement (scene coords -> screen px), mirrors resizePositions()
  const s = vp.s;
  const bw = 152 * 0.7;
  const bh = 201 * 0.7;
  let pauseScene: { x: number; y: number };
  if (vp.landscape) {
    pauseScene = { x: -2048 / 2 + bw + 20, y: 1536 / 2 - bh - 200 };
  } else {
    pauseScene = { x: -1536 / 2 + bw * 5, y: 2048 / 2 - bh * 4 };
  }
  const pauseLeft = vp.cw / 2 + pauseScene.x * s;
  const pauseTop = vp.ch / 2 - pauseScene.y * s;

  useEffect(() => {
    const canvas = canvasRef.current;
    const root = rootRef.current;
    if (!canvas || !root || !pauseRef.current || !victoryRef.current) return;

    const ctrl = new GameController();
    ctrlRef.current = ctrl;
    let dead = false;
    ctrl
      .init(canvas, {
        levelIndex,
        ui: {
          pauseButton: pauseRef.current,
          tutorial: tutorialRef.current!,
          tutorialGlass: tutorialGlassRef.current!,
          victory: victoryRef.current,
          victoryWell: victoryWellRef.current!,
          victoryAttempt: victoryAttemptRef.current!,
          victoryJumps: victoryJumpsRef.current!,
          seta: setaRef.current!,
        },
        onExitToMenu: () => onExit(),
        onVictoryReady: () => undefined,
      })
      .then(() => {
        if (dead) {
          ctrl.destroy();
          return;
        }
      })
      .catch((err) => {
        console.error(err);
      });

    const down = (e: PointerEvent) => ctrl.handlePointerDown(e.clientX, e.clientY);
    const move = (e: PointerEvent) => ctrl.handlePointerMove(e.clientX, e.clientY);
    const up = (e: PointerEvent) => ctrl.handlePointerUp(e.clientX, e.clientY);
    root.addEventListener('pointerdown', down);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);

    return () => {
      dead = true;
      root.removeEventListener('pointerdown', down);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      ctrl.destroy();
      ctrlRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [levelIndex]);

  const cloudBack = scenario.corNuvemBack;
  const glassBg = `rgba(${cloudBack[0]}, ${cloudBack[1]}, ${cloudBack[2]}, 0.8)`;

  return (
    <div className="game-root" ref={rootRef} style={{ background: rgbCss(scenario.corFundo) }}>
      <canvas ref={canvasRef} />
      <button ref={pauseRef} className="ng-pause" style={{ left: pauseLeft, top: pauseTop, width: bw * s, height: bh * s }}>
        <img src="assets/img/fases.png" alt="pause" />
      </button>

      <div ref={tutorialRef} className="ng-tutorial">
        <div ref={tutorialGlassRef} className="ng-tutorial-glass" style={{ background: glassBg, opacity: 0.95 }} />
        <div className="ng-tutorial-img" style={{ backgroundImage: 'url(assets/img/tutorial2.png)' }} />
      </div>

      <div ref={victoryRef} className="ng-victory" style={{ background: glassBg }}>
        <div ref={victoryWellRef} style={{ left: 0, top: 0 }}>
          WELL DONE!
        </div>
        <div ref={victoryAttemptRef} />
        <div ref={victoryJumpsRef} />
        <img ref={setaRef} className="ng-seta" src="assets/img/seta.png" alt="next" />
      </div>
    </div>
  );
}

function rgbCss(c: [number, number, number]): string {
  return `rgb(${c[0]}, ${c[1]}, ${c[2]})`;
}
