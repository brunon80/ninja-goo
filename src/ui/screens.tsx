// Menu screens ported from StartScreenViewController / LevelsController /
// OptionsViewController / InfoViewController.

import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { audio } from '../game/audio';
import { getSoundMuted, setSoundMuted, getLevelSave, unlockNextLevel, ensureInitialUnlockState } from '../game/save';
import { SCENARIOS } from '../game/constants';

export function useViewport(): { cw: number; ch: number; s: number; landscape: boolean } {
  const [vp, setVp] = useState(() => ({ cw: window.innerWidth, ch: window.innerHeight }));
  useEffect(() => {
    const onR = () => setVp({ cw: window.innerWidth, ch: window.innerHeight });
    window.addEventListener('resize', onR);
    return () => window.removeEventListener('resize', onR);
  }, []);
  const s = Math.max(vp.cw / 2048, vp.ch / 1536);
  return { ...vp, s, landscape: vp.cw >= vp.ch };
}

/* ================= Start screen ================= */

export function StartScreen({ onPlay, onOptions }: { onPlay(): void; onOptions(): void }) {
  const { ch, s } = useViewport();

  const tap = () => {
    audio.unlock();
    audio.playMenuMusic();
    audio.playSfx('click');
    ensureInitialUnlockState();
    onPlay();
  };

  const logoW = 300 * s;
  const logoH = (logoW * 585) / 1071;

  return (
    <div
      className="screen"
      style={{
        backgroundImage: 'url(assets/img/telaInicialIphone.png)',
        backgroundSize: 'cover',
        backgroundPosition: 'center',
        cursor: 'pointer',
      }}
      onPointerDown={tap}
    >
      <button
        className="ng-iconbtn"
        style={{ position: 'absolute', left: 18 * s, top: 18 * s, width: 60 * s, height: 60 * s }}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          audio.unlock();
          audio.playMenuMusic();
          audio.playSfx('click');
          onOptions();
        }}
      >
        <img src="assets/img/settings.png" alt="options" style={{ width: '100%', height: '100%' }} />
      </button>

      <img
        src="assets/img/logo2.png"
        alt="Ninja Goo"
        style={{
          position: 'absolute',
          left: '50%',
          top: ch / 2 - 47 * s - logoH / 2,
          width: logoW,
          height: logoH,
          animation: 'ng-float 1.6s ease-in-out infinite',
        }}
      />
      <img
        src="assets/img/taptoplay.png"
        alt="tap to play"
        style={{
          position: 'absolute',
          left: '50%',
          bottom: 16 * s,
          width: 260 * s,
          transform: 'translateX(-50%)',
          animation: 'ng-blink 0.8s steps(2) infinite',
        }}
      />
    </div>
  );
}

/* ================= Level select ================= */

function LevelCard({
  index,
  size,
  onPlay,
}: {
  index: number;
  size: number;
  onPlay(i: number): void;
}) {
  const save = getLevelSave(SCENARIOS[index].nome);
  const [, force] = useState(0);
  const k = size / 600;
  const px = (n: number) => n * k;

  const tap = () => {
    audio.unlock();
    if (save.unlockable && save.locked) {
      // web adaptation of the IAP unlock: free, instant
      unlockNextLevel();
      audio.playSfx('unlock');
      force((v) => v + 1);
      return;
    }
    if (save.locked) {
      audio.playSfx('back');
      return;
    }
    audio.playSfx('click');
    onPlay(index);
  };

  const imgStyle = (x: number, y: number, w: number, h: number): CSSProperties => ({
    left: px(x),
    top: px(y),
    width: px(w),
    height: px(h),
  });

  return (
    <div className="ng-card" style={{ width: size, height: size }} onPointerDown={tap}>
      <img
        src={`assets/img/minifase${index + 1}.png`}
        alt=""
        style={{ left: 0, top: 0, width: size, height: size, objectFit: 'fill' }}
      />
      <img src="assets/img/moldura.png" alt="" style={imgStyle(210, 25, 180, 180)} />
      <div
        style={{
          ...imgStyle(244, 60, 112, 110),
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: '#fff',
          fontSize: px(55),
          fontFamily: 'var(--ng-black)',
          fontStretch: 'condensed',
          textShadow: '0 2px 0 rgba(0,0,0,0.35)',
        }}
      >
        {index + 1}
      </div>
      {save.ended && <img src="assets/img/ok.png" alt="" style={{ ...imgStyle(276, 536, 48, 48), opacity: 0.3 }} />}
      <div
        style={{
          ...imgStyle(0, 512, 600, 88),
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: '#000',
          opacity: 0.45,
          fontSize: px(75),
          fontFamily: 'var(--ng-black)',
          fontStretch: 'condensed',
        }}
      >
        {Math.round(save.distanceRecord)}%
      </div>
      {save.locked && (
        <>
          <div style={{ left: 0, top: 0, width: size, height: size, background: 'rgba(0,0,0,0.75)' }} />
          <img src="assets/img/cadeadoVetorizado.png" alt="" style={imgStyle(211, 210, 180, 180)} />
          <img src="assets/img/keyVetorizada.png" alt="" style={imgStyle(280, 436, 40, 40)} />
          {save.unlockable ? (
            <div
              style={{
                ...imgStyle(180, 500, 240, 100),
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: px(6),
              }}
            >
              <img src="assets/img/099Vet.png" alt="" style={{ width: px(120), height: px(57) }} />
              <span style={{ color: '#fff', fontSize: px(20), fontFamily: 'var(--ng-black)', fontStretch: 'condensed' }}>
                Unlock Level
              </span>
            </div>
          ) : (
            <img src="assets/img/099Vet.png" alt="" style={imgStyle(180, 500, 240, 114)} />
          )}
        </>
      )}
    </div>
  );
}

export function LevelSelect({ onPlay }: { onPlay(i: number): void }) {
  const { cw, ch, s } = useViewport();
  const [page, setPage] = useState(0);
  const gap = 24 * s;
  const size = Math.min((ch * 0.72), (cw - gap * 4) / 3);

  const drag = useRef({ x: 0, active: false });

  return (
    <div
      className="screen"
      style={{ background: '#0d171d', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}
      onPointerDown={(e) => {
        drag.current = { x: e.clientX, active: true };
      }}
      onPointerUp={(e) => {
        if (drag.current.active) {
          const dx = e.clientX - drag.current.x;
          if (dx < -40) setPage((p) => Math.min(1, p + 1));
          if (dx > 40) setPage((p) => Math.max(0, p - 1));
        }
        drag.current.active = false;
      }}
    >
      <div style={{ display: 'flex', gap, alignItems: 'center' }}>
        <button
          className="ng-iconbtn"
          style={{ fontSize: 40 * s, color: '#fff', opacity: page === 0 ? 0.25 : 1 }}
          onClick={() => setPage(0)}
        >
          ‹
        </button>
        {Array.from({ length: 3 }, (_, i) => (
          <LevelCard key={page * 3 + i} index={page * 3 + i} size={size} onPlay={onPlay} />
        ))}
        <button
          className="ng-iconbtn"
          style={{ fontSize: 40 * s, color: '#fff', opacity: page === 1 ? 0.25 : 1 }}
          onClick={() => setPage(1)}
        >
          ›
        </button>
      </div>
      <div style={{ position: 'absolute', bottom: 24 * s, display: 'flex', gap: 10 }}>
        {[0, 1].map((p) => (
          <div
            key={p}
            style={{
              width: 12 * s,
              height: 12 * s,
              borderRadius: '50%',
              background: p === page ? '#fff' : 'rgba(255,255,255,0.35)',
            }}
          />
        ))}
      </div>
    </div>
  );
}

/* ================= Options ================= */

export function OptionsScreen({ onBack, onInfo }: { onBack(): void; onInfo(): void }) {
  const { s } = useViewport();
  const [muted, setMuted] = useState(getSoundMuted());

  const toggle = () => {
    audio.playSfx('click');
    const m = !muted;
    setSoundMuted(m);
    setMuted(m);
    if (m) audio.stopMusic();
    else audio.playMenuMusic();
  };

  return (
    <div
      className="screen"
      style={{
        backgroundImage: 'url(assets/img/telaInicialIphone.png)',
        backgroundSize: 'cover',
        backgroundPosition: 'center',
      }}
    >
      <div
        style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.55)' }}
      />
      <button
        className="ng-iconbtn"
        style={{ position: 'absolute', left: 18 * s, top: 18 * s, width: 60 * s, height: 60 * s, zIndex: 2 }}
        onClick={() => {
          audio.playSfx('back');
          onBack();
        }}
      >
        <img src="assets/img/fases.png" alt="back" style={{ width: '100%', height: '100%' }} />
      </button>
      <div style={{ position: 'absolute', right: 18 * s, top: 18 * s, display: 'flex', gap: 18 * s, zIndex: 2 }}>
        <button className="ng-iconbtn" style={{ width: 60 * s, height: 60 * s, opacity: muted ? 0.5 : 1 }} onClick={toggle}>
          <img src="assets/img/sound.png" alt="sound" style={{ width: '100%', height: '100%' }} />
        </button>
        <button
          className="ng-iconbtn"
          style={{ width: 30 * s, height: 60 * s }}
          onClick={() => {
            audio.playSfx('click');
            onInfo();
          }}
        >
          <img src="assets/img/info.png" alt="info" style={{ width: '100%', height: '100%' }} />
        </button>
      </div>
      <div
        style={{
          position: 'absolute',
          left: '50%',
          top: '50%',
          transform: 'translate(-50%,-50%)',
          color: '#fff',
          fontFamily: 'var(--ng-black)',
          fontStretch: 'condensed',
          fontSize: 44 * s,
          opacity: 0.85,
        }}
      >
        OPTIONS
      </div>
    </div>
  );
}

/* ================= Info ================= */

export function InfoScreen({ onBack }: { onBack(): void }) {
  return (
    <div className="screen" style={{ background: 'rgba(0,0,0,0.8)' }} onPointerDown={onBack}>
      <div className="ng-info-card" onPointerDown={(e) => e.stopPropagation()}>
        <h2>NINJA GOO</h2>
        <p>A Koruja game — original by Andrew &amp; team.</p>
        <p>Web port with three.js + React.</p>
        <p>
          <a href="mailto:koruja.ninjagoo@gmail.com">koruja.ninjagoo@gmail.com</a>
        </p>
        <p>
          <a href="https://www.facebook.com/ninjagoogame" target="_blank" rel="noreferrer">
            facebook.com/ninjagoogame
          </a>
        </p>
        <button onClick={onBack}>close</button>
      </div>
    </div>
  );
}
