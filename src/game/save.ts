// Save manager — mirrors the NSUserDefaults keys of Scenario.swift / SceneManager.swift.

const KEY_MAX_DISTANCE = 'maxDistancia';
const KEY_ENDED = 'ended';
const KEY_LOCKED = 'locked';
const KEY_UNLOCKABLE = 'unlockable';
const KEY_ATTEMPTS = 'attempts';
const KEY_MIN_JUMPS = 'minJumps';
const KEY_SOUND_MUTED = 'soundMuted';

function readNumber(key: string, fallback: number): number {
  const v = localStorage.getItem(key);
  if (v === null) return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function readBool(key: string, fallback: boolean): boolean {
  const v = localStorage.getItem(key);
  if (v === null) return fallback;
  return v === 'true' || v === '1';
}

function write(key: string, value: string | number | boolean): void {
  localStorage.setItem(key, String(value));
}

/** Per-level persisted state, one instance per Scenario (like the Scenario class). */
export class LevelSave {
  readonly nome: string;
  constructor(nome: string) {
    this.nome = nome;
  }

  get distanceRecord(): number { return readNumber(this.nome + KEY_MAX_DISTANCE, 0); }
  set distanceRecord(v: number) { write(this.nome + KEY_MAX_DISTANCE, v); }

  get attempts(): number { return readNumber(this.nome + KEY_ATTEMPTS, 0); }
  set attempts(v: number) { write(this.nome + KEY_ATTEMPTS, v); }

  get minJumps(): number { return readNumber(this.nome + KEY_MIN_JUMPS, -1); }
  set minJumps(v: number) { write(this.nome + KEY_MIN_JUMPS, v); }

  get ended(): boolean { return readBool(this.nome + KEY_ENDED, false); }
  set ended(v: boolean) { write(this.nome + KEY_ENDED, v); }

  get locked(): boolean { return readBool(this.nome + KEY_LOCKED, true); }
  set locked(v: boolean) { write(this.nome + KEY_LOCKED, v); }

  get unlockable(): boolean { return readBool(this.nome + KEY_UNLOCKABLE, false); }
  set unlockable(v: boolean) { write(this.nome + KEY_UNLOCKABLE, v); }
}

const saves = new Map<string, LevelSave>();

export function getLevelSave(nome: string): LevelSave {
  let s = saves.get(nome);
  if (!s) { s = new LevelSave(nome); saves.set(nome, s); }
  return s;
}

export function getSoundMuted(): boolean { return readBool(KEY_SOUND_MUTED, false); }
export function setSoundMuted(v: boolean): void { write(KEY_SOUND_MUTED, v); }

/**
 * Mirrors StartScreenViewController.viewDidLoad():
 * level 1 unlocked, level 2 marked unlockable (purchase shortcut).
 * Only applied on a fresh profile.
 */
export function ensureInitialUnlockState(): void {
  const s1 = getLevelSave('minifase1');
  const s2 = getLevelSave('minifase2');
  if (localStorage.getItem('minifase1' + KEY_LOCKED) === null) s1.locked = false;
  if (localStorage.getItem('minifase2' + KEY_UNLOCKABLE) === null) s2.unlockable = true;
}

/** Mirrors endsLevel() unlock progression + SceneManager.unlockNextLevel(). */
export function applyVictoryProgression(completedNome: string): void {
  const names = ['minifase1', 'minifase2', 'minifase3', 'minifase4', 'minifase5', 'minifase6'];
  const index = names.indexOf(completedNome);
  if (index < 0) return;
  if (index !== names.length - 1) getLevelSave(names[index + 1]).locked = false;
  if (names.length - 1 > index + 1) getLevelSave(names[index + 2]).unlockable = true;
}

/** Purchase-free adaptation of unlockNextLevel(): unlocks the first unlockable+locked level. */
export function unlockNextLevel(): boolean {
  const names = ['minifase1', 'minifase2', 'minifase3', 'minifase4', 'minifase5', 'minifase6'];
  for (let i = 0; i < names.length; i++) {
    const s = getLevelSave(names[i]);
    if (s.unlockable && s.locked) {
      s.locked = false;
      s.unlockable = false;
      return true;
    }
  }
  return false;
}
