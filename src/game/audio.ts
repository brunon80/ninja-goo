// Web Audio manager. Mirrors SceneManager audio behavior:
// - music: one looping track at a time; playMusic() respects soundMuted (music only!)
// - sfx: one-shots, always played regardless of the mute flag (faithful to the original,
//   where SKAction.playSoundFileNamed was never gated by soundMuted)

import { SOUNDS, type SoundName, MENU_MUSIC, MENU_MUSIC_VOLUME } from './constants';
import { getSoundMuted } from './save';

class AudioManager {
  private ctx: AudioContext | null = null;
  private buffers = new Map<string, AudioBuffer>();
  private pending = new Map<string, Promise<AudioBuffer>>();
  private musicSource: AudioBufferSourceNode | null = null;
  private musicGain: GainNode | null = null;
  private musicFile: string | null = null;
  private sfxGain: GainNode | null = null;

  /** Must be called from a user gesture at least once. */
  unlock(): void {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = 0.9;
      this.sfxGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  private async loadFile(file: string): Promise<AudioBuffer> {
    const existing = this.buffers.get(file);
    if (existing) return existing;
    const inflight = this.pending.get(file);
    if (inflight) return inflight;
    const p = (async () => {
      const url = `assets/audio/${file}`;
      const res = await fetch(url);
      if (!res.ok) throw new Error(`audio fetch failed: ${url}`);
      const data = await res.arrayBuffer();
      const ctx = this.ctx!;
      const buf = await ctx.decodeAudioData(data);
      this.buffers.set(file, buf);
      this.pending.delete(file);
      return buf;
    })();
    this.pending.set(file, p);
    return p;
  }

  /** Preload (decode) a set of files in the background. */
  preload(files: string[]): void {
    if (!this.ctx) return;
    for (const f of files) void this.loadFile(f).catch(() => undefined);
  }

  playSfx(name: SoundName): void {
    if (!this.ctx || !this.sfxGain) return;
    const file = SOUNDS[name];
    void this.loadFile(file).then((buf) => {
      if (!this.ctx || !this.sfxGain) return;
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.connect(this.sfxGain);
      src.start();
    }).catch(() => undefined);
  }

  /** Play a looping music track at a volume. Restarts from the beginning (AVAudioPlayer semantics). */
  playMusic(file: string, volume: number): void {
    if (!this.ctx) return;
    if (getSoundMuted()) {
      this.stopMusic();
      return;
    }
    if (this.musicFile === file && this.musicSource) return; // already playing this track
    this.stopMusic();
    this.musicFile = file;
    void this.loadFile(file).then((buf) => {
      if (!this.ctx || this.musicFile !== file) return;
      const gain = this.ctx.createGain();
      gain.gain.value = volume;
      gain.connect(this.ctx.destination);
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      src.connect(gain);
      src.start();
      this.musicSource = src;
      this.musicGain = gain;
    }).catch(() => undefined);
  }

  stopMusic(): void {
    const src = this.musicSource;
    const gain = this.musicGain;
    this.musicSource = null;
    this.musicGain = null;
    this.musicFile = null;
    if (src && gain && this.ctx) {
      // short ramp to avoid clicks on a hard stop
      const t = this.ctx.currentTime;
      gain.gain.setValueAtTime(gain.gain.value, t);
      gain.gain.linearRampToValueAtTime(0, t + 0.05);
      setTimeout(() => { try { src.stop(); } catch { /* already stopped */ } }, 80);
    }
  }

  playMenuMusic(): void {
    this.playMusic(MENU_MUSIC, MENU_MUSIC_VOLUME);
  }
}

export const audio = new AudioManager();
