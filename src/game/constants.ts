// Ported from W1_Level_1.swift (Constants), Scenario.swift, SceneManager.swift.

export const SCENE_W = 2048;
export const SCENE_H = 1536;

export interface Vec2 { x: number; y: number }
export type RGB = [number, number, number];

// MARK: Physics (Box2D via SpriteKit in the original)
export const GRAVITY: Vec2 = { x: 0, y: -50 };
export const FIXED_DT = 1 / 60;
export const NINJA_SIZE = 56;          // 400px texture * dScale 0.4 * 0.35
export const NINJA_FRICTION = 1.0;
export const NINJA_RESTITUTION = 0.2;
export const NINJA_RISE_LINEAR_DAMPING = 1.5; // vy damping while rising (original's linearDamping)
export const NINJA_RISE_FRICTION = 150;       // constant deceleration while rising: snappy small hops
export const NINJA_X_LINEAR_DAMPING = 0;      // vx damping in flight (0 = constant X = true parabola)
export const NINJA_X_FORCE_SCALE = 0.6;       // X launch force vs Y, bounds range while X speed stays constant
export const NINJA_FALL_GRAVITY_SCALE = 10;   // fall acceleration = 10x gravity (snappy parabola)
export const NINJA_MASS = 1.0;
export const SPIKE_SHRINK = 40;        // spike bodies are (w-40, h-40)
export const BODY_OFFSET = 1;          // Corpos/Espinho bodies are shifted (+1, +1)

// Collider categories (Ninja.swift ColliderType)
export const CAT = {
  Ninja: 1,
  Wall: 2,
  Spike: 4,
  RotateWall: 8,
  FallerWall: 16,
  Portal: 32,
} as const;

// MARK: Force / slingshot (ConvertUtilities.minMaxSpeed + Constants)
export const MIN_FORCE = 60.0;
export const MAX_FORCE = 80.0;
export const JUMP_VELOCITY_SCALE = 34; // ninja.jump: velocity = amount * 34
/**
 * Vertical-velocity floor (u/s) for any upward drag — the original's Y
 * re-clamp, restored. Without it, gentle drags (<~140px) launched at only
 * ~475 u/s and could not clear the first spike block of minifase2; a uniform
 * speed floor of 2000 overshot instead (every drag sailed into its ceiling
 * spikes). vy >= 1020 keeps gentle taps snappy while staying under the
 * ceiling spikes of minifase2 (apex ~490 above spawn, ceiling ~660).
 */
export const MIN_UPWARD_VY = 1020;
/**
 * Vertical-velocity ceiling (u/s) for upward drags. Before this cap a full
 * drag reached vy 4080 (~2400 u of rise), so the ninja could super-jump clean
 * over entire level sections (e.g. the minifase1 gate-wall -> platform-47
 * bypass). Capping the rise keeps jumps grounded — enough to clear gaps and
 * spike blocks, not enough to skip the level — while the drag direction still
 * controls the trajectory.
 */
export const MAX_UPWARD_VY = 2000;

// MARK: Special walls
export const MOVEABLE_STEP = 50;       // getMoveAction k
export const MOVEABLE_BASE_SPEED = 3.0; // duration = baseSpeed / speed
export const ROTATE_DURATION = 5.0;    // isRotate: full rotation in 5s
export const FALLER_SHAKE_AMOUNT = 15; // shakeAndFall ±15y
export const FALLER_SHAKE_HALF_PERIOD = 0.1;
export const FALLER_MASS = 1000;

// MARK: Camera / world
export const CAMERA_X_OFFSET = -250;   // target = ninja - cameraXOffset  =>  +250
export const DEATH_MARGIN = 1000;      // die below -groundY - 1000
export const RESTART_DURATION = 0.5;

// Z positions (Constants)
export const Z = {
  backMountain: 1,
  frontMountain: 2,
  upperCloud: 3,
  backCloud: 4,
  wall: 5,
  ninja: 5,
  portal: 90,
  frontCloud: 999,
  hudVictory: 990,
  hudTutorial: 1000,
} as const;

// MARK: Scenario data (SceneManager.loadFases)
export interface ScenarioDef {
  nome: string;
  levelNumber: number;
  corMontanha: RGB;
  corMontanhaClara: RGB;
  corNuvemBack: RGB;
  corNuvemMeio: RGB;
  corNuvemFront: RGB;
  corPlataforma: RGB;
  corFundo: RGB;
  corWallEspecial: RGB;
  backgroundFrontName: string;
  backgroundBackName: string;
  musicFile: string;      // extracted audio name
  backGroundVolume: number;
}

export const SCENARIOS: ScenarioDef[] = [
  {
    nome: 'minifase1', levelNumber: 1,
    corMontanha: [25, 47, 65], corMontanhaClara: [43, 80, 109],
    corNuvemBack: [25, 165, 166], corNuvemMeio: [41, 191, 192], corNuvemFront: [70, 209, 208],
    corPlataforma: [16, 31, 39], corFundo: [49, 95, 130], corWallEspecial: [43, 147, 202],
    backgroundFrontName: 'montanha_branco', backgroundBackName: 'montanha_branco',
    musicFile: 'level1.wav', backGroundVolume: 0.2,
  },
  {
    nome: 'minifase2', levelNumber: 2,
    corMontanha: [116, 108, 10], corMontanhaClara: [136, 141, 25],
    corNuvemBack: [59, 139, 14], corNuvemMeio: [74, 162, 24], corNuvemFront: [82, 174, 31],
    corPlataforma: [16, 31, 39], corFundo: [169, 194, 50], corWallEspecial: [0, 116, 111],
    backgroundFrontName: 'arvore_branco', backgroundBackName: 'arvore_b_branco',
    musicFile: 'level2.wav', backGroundVolume: 0.4,
  },
  {
    nome: 'minifase3', levelNumber: 3,
    corMontanha: [178, 0, 103], corMontanhaClara: [214, 119, 174],
    corNuvemBack: [64, 0, 80], corNuvemMeio: [98, 0, 123], corNuvemFront: [124, 0, 155],
    corPlataforma: [16, 31, 39], corFundo: [227, 201, 234], corWallEspecial: [98, 0, 123],
    backgroundFrontName: 'trapezio_branco', backgroundBackName: 'trapezio_B_branco',
    musicFile: 'level3.wav', backGroundVolume: 0.4,
  },
  {
    nome: 'minifase4', levelNumber: 4,
    corMontanha: [220, 159, 0], corMontanhaClara: [255, 185, 0],
    corNuvemBack: [164, 82, 0], corNuvemMeio: [222, 111, 0], corNuvemFront: [255, 128, 0],
    corPlataforma: [16, 31, 39], corFundo: [255, 232, 168], corWallEspecial: [222, 111, 0],
    backgroundFrontName: 'morro_branco', backgroundBackName: 'morro_B_branco',
    musicFile: 'level4.wav', backGroundVolume: 0.4,
  },
  {
    nome: 'minifase5', levelNumber: 5,
    corMontanha: [0, 139, 134], corMontanhaClara: [144, 199, 196],
    corNuvemBack: [119, 0, 9], corNuvemMeio: [148, 1, 11], corNuvemFront: [242, 1, 18],
    corPlataforma: [16, 31, 39], corFundo: [228, 233, 130], corWallEspecial: [148, 1, 11],
    backgroundFrontName: 'montanha_neve_branco', backgroundBackName: 'montanha_neve_branco',
    musicFile: 'level5.wav', backGroundVolume: 0.4,
  },
  {
    nome: 'minifase6', levelNumber: 6,
    corMontanha: [69, 94, 101], corMontanhaClara: [83, 106, 112],
    corNuvemBack: [192, 232, 234], corNuvemMeio: [233, 247, 248], corNuvemFront: [255, 255, 255],
    corPlataforma: [16, 31, 39], corFundo: [88, 113, 117], corWallEspecial: [237, 199, 54],
    backgroundFrontName: 'trapezio_branco', backgroundBackName: 'trapezio_B_branco',
    musicFile: 'level6.wav', backGroundVolume: 0.6,
  },
];

// MARK: Sounds (SceneManager.Sounds) — extracted file names
export const SOUNDS = {
  click: 'click1.wav',
  back: 'menu_down.wav',
  jump: 'character_jump1.wav',
  land: 'character_land.wav',
  spike: 'impact2.wav',
  fall: 'impact.wav',
  moveableWall: 'shaking.wav',
  endsLevel: 'victory.wav',
  portal: 'teleport.wav',
  tutorialAppears: 'text_appear.wav',
  tutorialLeave: 'miss_text.wav',
  unlock: 'unlock.wav',
  lockpickSuccess: 'lockpick_success.wav',
} as const;
export type SoundName = keyof typeof SOUNDS;

export const MENU_MUSIC = 'menu.wav';
export const MENU_MUSIC_VOLUME = 0.3;

// MARK: Victory overlay layout (endsLevel)
export const VICTORY = {
  baseFontSize: 120,
  landscapeFontScale: 1.5,
  distanceConstX: 320,   // * 1.5 landscape => 480
  distanceConstY: 100,   // * 1.5 landscape => 150
  distanceConstYInitial: 300,
  setaWidthMul: 3,       // seta size = distanceConstY * 3 x * 3.3
  setaHeightMul: 3.3,
  setaY: -1.8,           // position y = -distanceConstY * 1.8
  fadeInDuration: 1.0,
  fadeOutDuration: 0.3,
} as const;

// MARK: Device-dependent values (original treated the web as "iPhone")
export function isLandscape(cw: number, ch: number): boolean {
  return cw >= ch;
}
/** World render scale: 50% zoomed out vs the original 1.5/1.3. */
export function worldScaleFor(cw: number, ch: number): number {
  return isLandscape(cw, ch) ? 0.75 : 0.65;
}
/**
 * Slingshot launch-force scale. Kept at the pre-zoom-out world scale (1.5/1.3)
 * so jump physics in world units are identical to before the zoom-out — only
 * the rendered size of the scene changed.
 */
export function launchForceScaleFor(cw: number, ch: number): number {
  return isLandscape(cw, ch) ? 1.5 : 1.3;
}
export function maxDistanceSlideFor(cw: number, ch: number): number {
  // changeSliceDistance(): iPhone landscape = 600; iPhone portrait keeps default 400
  return isLandscape(cw, ch) ? 600.0 : 400.0;
}
export function iphoneEqualizerFor(cw: number, ch: number): number {
  return isLandscape(cw, ch) ? 267 : 200;
}
