// Orchestrates rendering, fixed-step physics, camera, input and the
// game flow (tutorial / death / restart / victory) of one level.

import * as THREE from 'three';
import { loadTmx } from './tmx';
import { PhysicsWorld, Body, type ContactEvent } from './physics';
import { buildLevel, type LevelScene, type SpecialWall } from './levelScene';
import {
  CAT,
  SCENARIOS,
  SCENE_W,
  SCENE_H,
  FIXED_DT,
  NINJA_SIZE,
  MIN_FORCE,
  MAX_FORCE,
  JUMP_VELOCITY_SCALE,
  MIN_UPWARD_VY,
  MAX_UPWARD_VY,
  NINJA_RISE_LINEAR_DAMPING,
  NINJA_RISE_FRICTION,
  NINJA_X_LINEAR_DAMPING,
  NINJA_X_FORCE_SCALE,
  NINJA_FALL_GRAVITY_SCALE,
  CAMERA_X_OFFSET,
  DEATH_MARGIN,
  RESTART_DURATION,
  isLandscape,
  worldScaleFor,
  launchForceScaleFor,
  maxDistanceSlideFor,
  iphoneEqualizerFor,
  type ScenarioDef,
} from './constants';
import { audio } from './audio';
import { getLevelSave, applyVictoryProgression } from './save';

export interface GameUI {
  pauseButton: HTMLElement;
  tutorial: HTMLElement;
  tutorialGlass: HTMLElement;
  victory: HTMLElement;
  victoryWell: HTMLElement;
  victoryAttempt: HTMLElement;
  victoryJumps: HTMLElement;
  seta: HTMLElement;
}

export interface GameControllerOptions {
  levelIndex: number; // 0..5
  ui: GameUI;
  onExitToMenu(): void;
  onVictoryReady(jumps: number): void;
}

type Phase = 'play' | 'victory';

export class GameController {
  private renderer!: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera!: THREE.OrthographicCamera;
  private world = new PhysicsWorld();
  private level!: LevelScene;
  private scenario!: ScenarioDef;
  private save = getLevelSave('minifase1');
  private levelIndex = 0;

  private ninjaBody!: Body;
  private ninjaWallRef: Body | null = null;

  private raf = 0;
  private lastTs = 0;
  private acc = 0;

  private S = 1.5;
  /** Slingshot launch-force scale — decoupled from the render zoom (S). */
  private forceS = 1.5;
  private eq = 267;
  private maxD = 600;
  private cw = 1;
  private ch = 1;

  private camPrev: { x: number; y: number } | null = null;

  private gameStarted = true;
  private isDead = false;
  private isMoving = false;
  private endLevel = false;
  private didShowTutorial = false;
  private physicsSpeed = 1;
  private phase: Phase = 'play';

  private teleportT = -1;
  private teleportFrom = { x: 0, y: 0 };

  private isInMoveable = false;
  private preparedToLeave = false;
  private firstTimeInMoveable = true;
  private initNinjaPos = { x: 0, y: 0 };
  private initWallPos = { x: 0, y: 0 };
  private ninjaPosTemp = { x: 0, y: 0 };
  private mWallTempo: Body | null = null;

  private isDragging = false;
  private initialTap = { x: 0, y: 0 };

  private ninjaFade = -1;
  private victorySoundTimer = 0;

  private opts!: GameControllerOptions;
  private ui!: GameUI;
  private destroyed = false;

  async init(canvas: HTMLCanvasElement, opts: GameControllerOptions): Promise<void> {
    this.opts = opts;
    this.ui = opts.ui;
    this.levelIndex = opts.levelIndex;
    this.scenario = SCENARIOS[this.levelIndex];
    this.save = getLevelSave(this.scenario.nome);

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    const bg = new THREE.Color();
    bg.setRGB(this.scenario.corFundo[0] / 255, this.scenario.corFundo[1] / 255, this.scenario.corFundo[2] / 255, THREE.SRGBColorSpace);
    this.renderer.setClearColor(bg);

    this.resize();
    window.addEventListener('resize', this.resize);

    const { map, index } = await loadTmx(`assets/maps/${this.scenario.nome}.tmx`);
    if (this.destroyed) return;
    this.level = await buildLevel(map, index, this.scenario, this.world);
    if (this.destroyed) return;
    this.scene.add(this.level.root);

    this.ninjaBody = this.world.add(
      new Body({
        kind: 'ninja',
        pos: { ...this.level.spawn },
        halfW: NINJA_SIZE / 2,
        halfH: NINJA_SIZE / 2,
        dynamic: true,
        mass: 1,
        friction: 1,
        restitution: 0.2,
        category: CAT.Ninja,
        collisionMask: CAT.Wall | CAT.Spike | CAT.RotateWall | CAT.FallerWall,
        contactTestMask:
          CAT.Wall | CAT.Spike | CAT.RotateWall | CAT.FallerWall | CAT.Portal,
      }),
    );
    // Deliberate retune vs original: the original's linearDamping (1.5) decayed
    // the whole velocity vector, so the rise felt tight but throws drifted —
    // X stalled near the apex and the fall capped at a tiny terminal speed.
    // Now: the rise damps exactly as before, the fall is a snappy constant-
    // acceleration parabola under stronger gravity, and X damping only bounds
    // the range. See constants for tuning.
    this.ninjaBody.riseLinearDamping = NINJA_RISE_LINEAR_DAMPING;
    this.ninjaBody.riseFriction = NINJA_RISE_FRICTION;
    this.ninjaBody.linearDampingX = NINJA_X_LINEAR_DAMPING;
    this.ninjaBody.fallGravityScale = NINJA_FALL_GRAVITY_SCALE;
    this.world.ninja = this.ninjaBody;
    this.settleNinjaOnSpawn();

    this.world.onContactBegin = (e) => this.handleContact(e);
    this.world.onSensorBegin = (e) => this.handleSensor(e);

    this.camPrev = null;
    this.updateCamera(true);

    (window as unknown as Record<string, unknown>).__ng = {
      scene: this.scene,
      world: this.world,
      level: this.level,
      ctrl: this,
    };

    // UI wiring
    this.ui.pauseButton.addEventListener('pointerdown', this.onPause);
    this.ui.seta.addEventListener('pointerdown', this.onSeta);

    audio.unlock();
    audio.playMusic(this.scenario.musicFile, this.scenario.backGroundVolume);

    this.lastTs = 0;
    this.raf = requestAnimationFrame(this.loop);
  }

  destroy(): void {
    this.destroyed = true;
    cancelAnimationFrame(this.raf);
    window.removeEventListener('resize', this.resize);
    this.ui.pauseButton.removeEventListener('pointerdown', this.onPause);
    this.ui.seta.removeEventListener('pointerdown', this.onSeta);
    this.renderer.dispose();
  }

  // ---- input ----
  handlePointerDown = (px: number, py: number): void => {
    if (this.phase === 'victory') return;
    if (!this.didShowTutorial && this.scenario.levelNumber === 1) {
      this.didShowTutorial = true;
      audio.playSfx('tutorialLeave');
      this.hideTutorial();
      return;
    }
    if (this.gameStarted && !this.isDead && !this.isMoving) {
      const p = this.scenePoint(px, py);
      this.initialTap = p;
      this.isDragging = true;
    }
  };

  handlePointerMove = (px: number, py: number): void => {
    if (!this.isDragging || !this.gameStarted || this.isDead) return;
    const cur = this.scenePoint(px, py);
    const sx = this.initialTap.x - cur.x;
    const sy = this.initialTap.y - cur.y;
    let dist = Math.hypot(sx, sy);
    if (dist > this.maxD) dist = this.maxD;
    this.level.ninja.setStretch((dist * 0.16) / this.maxD);
    // original: radiansToDegree(-1 * atan(sx/sy)); extra -180 when sy < 0
    let direction = -(Math.atan(sx / sy) * 180) / Math.PI;
    if (sy < 0) direction -= 180;
    this.level.ninja.lookTo(90 + direction);
  };

  handlePointerUp = (px: number, py: number): void => {
    if (this.isDragging && this.gameStarted && !this.isMoving && !this.isDead) {
      this.physicsSpeed = 1;
      if (this.isInMoveable) {
        this.preparedToLeave = true;
        this.ninjaPosTemp = { ...this.ninjaBody.pos };
        this.mWallTempo = this.ninjaWallRef ?? this.mWallTempo;
        this.ninjaWallRef = null;
      }
      this.isDragging = false;
      this.isMoving = true;

      const cur = this.scenePoint(px, py);
      const sx = this.initialTap.x - cur.x;
      const sy = this.initialTap.y - cur.y;
      const speed = this.minMaxSpeed(sx, sy);
      this.ninjaBody.vel.x = speed.x * JUMP_VELOCITY_SCALE;
      this.ninjaBody.vel.y = speed.y * JUMP_VELOCITY_SCALE;
      this.level.ninja.spin();
      audio.playSfx('jump');
      this.jumpsCount += 1;
    }
    this.isDragging = false;
  };

  /**
   * ConvertUtilities.minMaxSpeed port. Per-axis MIN_FORCE clamp keeps a tap
   * producing a real jump. The original's Y re-clamp is applied only when the
   * drag is genuinely upward (>= 45 deg): a sideways drag with a slight up
   * component must fly mostly horizontally instead of being lofted into the
   * black ceiling/walls, so MIN_UPWARD_VY no longer hijacks shallow drags.
   * MAX_UPWARD_VY then caps the rise so the ninja cannot super-jump over whole
   * level sections. The drag direction otherwise passes through untouched.
   */
  private minMaxSpeed(sx: number, sy: number): { x: number; y: number } {
    const maxForce = MAX_FORCE * this.forceS;
    const clampAxis = (v: number): number => {
      if (v > 0) return Math.min(Math.max(v, MIN_FORCE), this.maxD);
      if (v < 0) return Math.max(Math.min(v, -MIN_FORCE), -this.maxD);
      return 0;
    };
    let fx = (clampAxis(sx) * maxForce) / this.maxD;
    let fy = (clampAxis(sy) * maxForce) / this.maxD;
    // Upward floor only for steep (>= 45 deg) upward drags — shallow/sideways
    // drags keep their flat trajectory instead of being forced upward.
    if (fy > 0 && sy >= Math.abs(sx)) fy = Math.max(fy, MIN_UPWARD_VY / JUMP_VELOCITY_SCALE);
    // Cap the rise so a single drag can't clear whole level sections.
    if (fy > 0) fy = Math.min(fy, MAX_UPWARD_VY / JUMP_VELOCITY_SCALE);
    fx *= NINJA_X_FORCE_SCALE;
    return { x: fx, y: fy };
  }

  private scenePoint(px: number, py: number): { x: number; y: number } {
    const s = Math.max(this.cw / SCENE_W, this.ch / SCENE_H);
    return { x: (px - this.cw / 2) / s, y: (this.ch / 2 - py) / s };
  }

  // ---- contacts ----
  private handleSensor(e: ContactEvent): void {
    // During the scripted return-to-start teleport the ninja ignores the world:
    // no death/portal re-triggering mid-flight (the mask is 0 anyway, this is
    // the explicit guard).
    if (this.teleportT >= 0) return;
    if (e.other.category === CAT.Portal && !this.endLevel) {
      this.endsLevel();
    }
    if (e.other.category === CAT.Spike && !this.isDead && this.phase === 'play') {
      audio.playSfx('spike');
      this.isDead = true;
      this.restart();
    }
  }

  private handleContact(e: ContactEvent): void {
    // Same as handleSensor: while teleporting back to start, wall contacts must
    // not react — otherwise a platform under the return path fires colideComWall
    // mid-air (land sfx, nail pose, physicsSpeed=0) and the ninja visibly
    // "lands" on nothing on the way back.
    if (this.teleportT >= 0) return;
    const cat = e.other.category;
    if ((cat & CAT.FallerWall) !== 0 && (cat & CAT.RotateWall) !== 0) {
      // RotateWall|Ninja|FallerWall: pose only + mWall bookkeeping
      this.isMoving = false;
      this.level.ninja.nailDown();
      this.level.ninja.idle();
      if (e.other.userData.name === 'mWall') this.ninjaWallRef = e.other;
      return;
    }
    if ((cat & CAT.FallerWall) !== 0) {
      this.isMoving = false;
      this.level.ninja.nailDown();
      this.level.ninja.idle();
      if (e.other.userData.name === 'mWall') this.ninjaWallRef = e.other;
      const sp = this.level.specials.find((s) => s.body === e.other);
      if (sp && !sp.jaColidiu) {
        sp.jaColidiu = true;
        this.shakeAndFall(sp);
        audio.playSfx('land');
      }
      return;
    }
    if ((cat & CAT.RotateWall) !== 0) {
      this.isMoving = false;
      this.level.ninja.nailDown();
      this.level.ninja.idle();
      return;
    }
    if ((cat & CAT.Wall) !== 0) {
      this.colideComWall(e);
    }
  }

  private colideComWall(e: ContactEvent): void {
    if (!this.didShowTutorial && this.scenario.levelNumber === 1) {
      this.showTutorial();
    }
    if (e.other.userData.name === 'mWall') {
      this.ninjaWallRef = e.other;
    }
    if (!this.isDead) {
      this.physicsSpeed = 0;
      this.isMoving = false;
      const n = e.normal; // points from wall toward ninja
      if (!this.isInMoveable && this.ninjaWallRef) {
        this.ninjaWallRef.category = 99; // original sets categoryBitMask = 99
        this.isInMoveable = true;
      }
      if (n.x < -0.2) {
        this.level.ninja.nailRight(); // wall on the ninja's right
      } else if (n.x > 0.2) {
        this.level.ninja.nailLeft();
        this.level.ninja.lookTo(-120);
      } else {
        this.level.ninja.nailDown();
      }
      audio.playSfx('land');
      this.level.ninja.idle();
    }
  }

  private shakeAndFall(sp: SpecialWall): void {
    sp.shaking = true;
    sp.shakeT = 0;
    sp.fallCountdown = sp.durationMs / 1000;
    audio.playSfx('moveableWall');
  }

  // ---- flow ----
  private restart(): void {
    this.saveRecord();
    this.isMoving = true;
    this.ninjaBody.contactTestMask = 0;
    this.ninjaBody.vel = { x: 0, y: 0 };
    this.teleportT = 0;
    this.teleportFrom = { ...this.ninjaBody.pos };
    this.ninjaWallRef = null;
    this.isInMoveable = false;
    this.preparedToLeave = false;
    this.jumpsCount = 0;
  }

  /**
   * Place the ninja resting on the highest solid platform beneath its spawn point.
   * The TMX "ninja" marker is often authored high above the ground, which would make
   * the character visibly float and then drop for a long time at level start. Snapping
   * it here (and updating level.spawn) means it starts on the platform and restarts
   * teleport back to a grounded spot.
   */
  private settleNinjaOnSpawn(): void {
    const n = this.ninjaBody;
    let bestTop = -Infinity;
    for (const b of this.world.bodies) {
      if (b === n || b.sensor) continue;
      if (n.pos.x < b.pos.x - b.halfW || n.pos.x > b.pos.x + b.halfW) continue;
      const top = b.pos.y + b.halfH;
      if (top <= n.pos.y - n.halfH + 1 && top > bestTop) bestTop = top;
    }
    if (bestTop > -Infinity) {
      n.pos.y = bestTop + n.halfH;
      n.vel.x = 0;
      n.vel.y = 0;
      this.level.spawn.y = n.pos.y;
    }
  }

  private saveRecord(): void {
    const portal = this.level.portalPos;
    const spawn = this.level.spawn;
    const ninja = this.ninjaBody.pos;
    const span = portal.x - spawn.x;
    let pct = 100 * (1 - (portal.x - ninja.x) / span);
    if (pct > 99) pct = 99;
    if (pct > this.save.distanceRecord) this.save.distanceRecord = pct;
    if (!this.save.ended) this.save.attempts += 1;
  }

  private endsLevel(): void {
    if (this.endLevel) return;
    this.endLevel = true;
    this.phase = 'victory';
    this.save.ended = true;
    if (this.save.minJumps === -1 || this.save.minJumps > this.jumpsCount) {
      this.save.minJumps = this.jumpsCount;
    }
    applyVictoryProgression(this.scenario.nome);
    audio.playSfx('portal');
    this.ninjaFade = 0;
    this.ninjaBody.setDynamic(false);
    this.ui.pauseButton.style.display = 'none';

    const landscape = isLandscape(this.cw, this.ch);
    const fs = landscape ? 180 : 120;
    const sc = Math.max(this.cw / SCENE_W, this.ch / SCENE_H);
    const left = this.cw / 2 - 480 * sc; // -distanceConstX * 1.5 landscape
    const place = (el: HTMLElement, sceneY: number, size: number) => {
      el.style.left = `${left}px`;
      el.style.top = `${this.ch / 2 - sceneY * sc}px`;
      el.style.fontSize = `${size}px`;
    };
    place(this.ui.victoryWell, 300, fs);
    place(this.ui.victoryAttempt, 150, fs / 2);
    place(this.ui.victoryJumps, 22.5, fs / 2);
    this.ui.victoryAttempt.textContent = `ATTEMPT #${this.save.attempts}`;
    this.ui.victoryJumps.textContent = `${this.jumpsCount} JUMPS`;
    const setaW = 450 * sc;
    const setaH = 495 * sc;
    this.ui.seta.style.width = `${setaW}px`;
    this.ui.seta.style.height = `${setaH}px`;
    this.ui.seta.style.left = `${this.cw / 2 - setaW / 2}px`;
    this.ui.seta.style.top = `${this.ch / 2 + 270 * sc - setaH / 2}px`;
    this.ui.seta.style.setProperty('--bob', `${-20 * sc}px`);
    this.ui.victory.style.display = 'block';
    this.opts.onVictoryReady(this.jumpsCount);
    this.victorySoundTimer = 1.0; // fadeIn 1s then victory.wav
  }

  private jumpsCount = 0;

  private showTutorial(): void {
    audio.playSfx('tutorialAppears');
    this.ui.tutorial.style.transform = 'translateY(0%)';
    this.ui.tutorial.style.transition = 'transform 0.4s ease-out';
  }

  private hideTutorial(): void {
    this.ui.tutorialGlass.style.transition = 'opacity 0.4s';
    this.ui.tutorialGlass.style.opacity = '0';
    this.ui.tutorial.style.transition = 'transform 0.2s ease-in';
    this.ui.tutorial.style.transform = 'translateY(-100%)';
    window.setTimeout(() => {
      this.ui.tutorial.style.display = 'none';
    }, 250);
  }

  // ---- per-frame ----
  private loop = (ts: number): void => {
    if (this.destroyed) return;
    this.raf = requestAnimationFrame(this.loop);
    if (this.lastTs === 0) this.lastTs = ts;
    let dt = (ts - this.lastTs) / 1000;
    this.lastTs = ts;
    if (dt > 0.25) dt = 0.25;

    this.acc += dt;
    while (this.acc >= FIXED_DT) {
      this.acc -= FIXED_DT;
      this.physicsStep(FIXED_DT);
    }

    this.level.update(dt);
    this.level.ninja.update(dt);

    if (this.ninjaFade >= 0) {
      this.ninjaFade += dt;
      const k = Math.min(1, this.ninjaFade / 0.3);
      this.level.ninja.setAlpha(1 - k);
      const pm = this.level.portalMesh;
      const mat = pm.material as THREE.MeshBasicMaterial;
      mat.opacity = 1 - k;
    }
    if (this.victorySoundTimer > 0) {
      this.victorySoundTimer -= dt;
      if (this.victorySoundTimer <= 0) audio.playSfx('endsLevel');
    }

    this.renderer.render(this.scene, this.camera);
  };

  private physicsStep(dt: number): void {
    this.world.speed = this.physicsSpeed;
    this.world.gravity = { x: 0, y: -50 };

    // teleport (restart moveTo) overrides ninja position
    if (this.teleportT >= 0) {
      this.teleportT += dt;
      const k = Math.min(1, this.teleportT / RESTART_DURATION);
      this.ninjaBody.pos.x = this.teleportFrom.x + (this.level.spawn.x - this.teleportFrom.x) * k;
      this.ninjaBody.pos.y = this.teleportFrom.y + (this.level.spawn.y - this.teleportFrom.y) * k;
      this.ninjaBody.vel = { x: 0, y: 0 };
      if (k >= 1) {
        this.teleportT = -1;
        this.ninjaBody.contactTestMask =
          CAT.Wall | CAT.Spike | CAT.RotateWall | CAT.FallerWall | CAT.Portal;
        this.isMoving = false;
        this.isDead = false;
        this.ninjaWallRef = null;
        // The death (spike/fall) never ran a landing contact, so the spin set by
        // the last jump would keep rotating the spinning sprite forever at spawn.
        this.level.ninja.idle();
        this.level.resetFallers();
      }
    }

    this.world.step(dt);

    // carry on moveable walls
    if (this.isInMoveable && this.preparedToLeave) {
      if (
        this.ninjaBody.pos.x !== this.ninjaPosTemp.x ||
        this.ninjaBody.pos.y !== this.ninjaPosTemp.y
      ) {
        if (this.mWallTempo) this.mWallTempo.category = CAT.Wall;
        this.isInMoveable = false;
        this.firstTimeInMoveable = true;
        this.preparedToLeave = false;
      }
    }
    if (this.isInMoveable && !this.preparedToLeave && this.ninjaWallRef) {
      if (this.firstTimeInMoveable) {
        this.firstTimeInMoveable = false;
        this.initNinjaPos = { ...this.ninjaBody.pos };
        this.initWallPos = { ...this.ninjaWallRef.pos };
      }
      this.ninjaBody.pos.x =
        this.initNinjaPos.x + (this.ninjaWallRef.pos.x - this.initWallPos.x);
      this.ninjaBody.pos.y =
        this.initNinjaPos.y + (this.ninjaWallRef.pos.y - this.initWallPos.y);
    }

    if (this.gameStarted && this.phase === 'play') this.updateCamera(false);

    // sync visuals
    this.level.ninja.setPosition(this.ninjaBody.pos.x, this.ninjaBody.pos.y);

    // game over check
    if (this.ninjaBody.pos.y < -this.level.ground.y - DEATH_MARGIN) {
      audio.playSfx('fall');
      this.isDead = true;
      this.restart();
    }
  }

  private updateCamera(force: boolean): void {
    const ninja = this.ninjaBody.pos;
    const minCamY = this.level.minCamPos - this.eq;
    const p = { x: ninja.x - CAMERA_X_OFFSET, y: Math.max(ninja.y, minCamY) };
    const S = this.S;
    this.level.root.scale.setScalar(S);
    this.level.root.position.set(-p.x * S, -p.y * S, 0);
    if (this.camPrev && !force) {
      const cx = (p.x - this.camPrev.x) * S;
      const cy = (p.y - this.camPrev.y) * S;
      const f = this.level.layers.frontMountains;
      const b = this.level.layers.backMountains;
      f.position.x += cx / (1.2 * S);
      f.position.y += cy / (1.2 * S + 0.2);
      b.position.x += cx / (1.1 * S);
      b.position.y += cy / (1.1 * S + 0.2);
    }
    this.camPrev = p;
  }

  private resize = (): void => {
    this.cw = window.innerWidth;
    this.ch = window.innerHeight;
    this.renderer.setSize(this.cw, this.ch, false);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.renderer.setPixelRatio(dpr);
    this.camera = new THREE.OrthographicCamera(
      -this.cw / 2,
      this.cw / 2,
      this.ch / 2,
      -this.ch / 2,
      -100,
      100,
    );
    this.S = worldScaleFor(this.cw, this.ch);
    this.forceS = launchForceScaleFor(this.cw, this.ch);
    this.eq = iphoneEqualizerFor(this.cw, this.ch);
    this.maxD = maxDistanceSlideFor(this.cw, this.ch);
    if (this.camPrev) this.updateCamera(true);
  };

  private onPause = (): void => {
    audio.playSfx('back');
    this.opts.onExitToMenu();
  };

  private onSeta = (): void => {
    audio.playSfx('click');
    this.opts.onExitToMenu();
  };
}
