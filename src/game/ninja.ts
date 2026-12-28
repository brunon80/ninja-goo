// Port of Ninja.swift: layered sprite (body/mask/back_eyes/eyes/spinning),
// slingshot stretch, idle breathing, spin-on-jump, eye lookTo.

import * as THREE from 'three';
import { loadImage, createTexture } from './textures';

const NINJA_SCALE = 0.4; // dScale — physics box 400*0.4*0.35 = 56
const EYE_RADIUS = 400 / 2 / 8; // eyes.size.width/2/8 = 25
const EYE_OFFSET_X = 175 * 0.1; // -175*0.1 = -17.5

export type NailState = 'down' | 'left' | 'right';

export class Ninja {
  /** node origin == physics body center */
  root = new THREE.Group();
  container = new THREE.Group();

  private bodyMesh!: THREE.Mesh;
  private maskMesh!: THREE.Mesh;
  private backEyesMesh!: THREE.Mesh;
  private eyesMesh!: THREE.Mesh;
  private spinMesh!: THREE.Mesh;

  private tex!: {
    body: THREE.Texture;
    mask: THREE.Texture;
    maskBlue: THREE.Texture;
    backEyes: THREE.Texture;
    eyes: THREE.Texture;
    spin: THREE.Texture;
    nailLeft: THREE.Texture;
    nailRight: THREE.Texture;
  };

  nailState: NailState = 'down';

  // animation state
  private mode: 'idle' | 'spin' = 'idle';
  private idleSpeed = 0.3;
  private idleT = 0;
  private fromScaleX = 1;
  private fromScaleY = 1;
  private stretchValue: number | null = null; // applied while dragging
  private spinAngle = 0;

  // eyes tween
  private eyesFrom = { x: 0, y: 0 };
  private eyesTo = { x: 0, y: 0 };
  private eyesT = 1;

  async init(): Promise<void> {
    const [body, mask, maskBlue, backEyes, eyes, spin, nailLeft, nailRight] = await Promise.all([
      loadImage('assets/img/body.png'),
      loadImage('assets/img/mask.png'),
      loadImage('assets/img/mask_blue.png'),
      loadImage('assets/img/back_eyes.png'),
      loadImage('assets/img/eyes.png'),
      loadImage('assets/img/personagem_girando_2.png'),
      loadImage('assets/img/nail_left.png'),
      loadImage('assets/img/nail_right.png'),
    ]);
    const mk = (img: HTMLImageElement, order: number) => {
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(400, 400),
        new THREE.MeshBasicMaterial({
          map: createTexture(img),
          transparent: true,
          depthTest: false,
          depthWrite: false,
        }),
      );
      m.renderOrder = order;
      this.container.add(m);
      return m;
    };
    this.bodyMesh = mk(body, 10);
    this.maskMesh = mk(mask, 11);
    this.backEyesMesh = mk(backEyes, 12);
    this.eyesMesh = mk(eyes, 13);
    this.spinMesh = mk(spin, 14);
    this.spinMesh.visible = false;

    const mat = (m: THREE.Mesh) => m.material as THREE.MeshBasicMaterial;
    this.tex = {
      body: mat(this.bodyMesh).map!,
      mask: createTexture(mask),
      maskBlue: createTexture(maskBlue),
      backEyes: mat(this.backEyesMesh).map!,
      eyes: mat(this.eyesMesh).map!,
      spin: mat(this.spinMesh).map!,
      nailLeft: createTexture(nailLeft),
      nailRight: createTexture(nailRight),
    };

    this.root.scale.setScalar(NINJA_SCALE);
    this.root.add(this.container);
    this.idle();
  }

  setPosition(x: number, y: number): void {
    this.root.position.set(x, y, 0);
  }

  setAlpha(a: number): void {
    const apply = (m: THREE.Mesh) => {
      const mat = m.material as THREE.MeshBasicMaterial;
      mat.transparent = true;
      mat.opacity = a;
      m.visible = a > 0.001 && (m !== this.spinMesh ? this.mode !== 'spin' : this.mode === 'spin');
    };
    apply(this.bodyMesh);
    apply(this.maskMesh);
    apply(this.backEyesMesh);
    apply(this.eyesMesh);
    apply(this.spinMesh);
  }

  nailRight(): void {
    this.nailState = 'right';
    (this.bodyMesh.material as THREE.MeshBasicMaterial).map = this.tex.nailRight;
  }
  nailLeft(): void {
    this.nailState = 'left';
    (this.bodyMesh.material as THREE.MeshBasicMaterial).map = this.tex.nailLeft;
  }
  nailDown(): void {
    this.nailState = 'down';
    (this.bodyMesh.material as THREE.MeshBasicMaterial).map = this.tex.body;
  }

  /** Ninja.jump -> spin(): show spinning sprite, rotate -360° per 0.2s, faster idle stretch. */
  spin(): void {
    this.idle(0.1); // spin() calls IdleAnimation(0.1) first
    this.mode = 'spin';
    this.bodyMesh.visible = false;
    this.maskMesh.visible = false;
    this.backEyesMesh.visible = false;
    this.eyesMesh.visible = false;
    this.spinMesh.visible = true;
  }

  /** IdleAnimation(speed=0.3): breathing stretch on the container. */
  idle(speed = 0.3): void {
    this.mode = 'idle';
    this.idleSpeed = speed;
    this.idleT = 0;
    this.fromScaleX = this.container.scale.x;
    this.fromScaleY = this.container.scale.y;
    this.stretchValue = null;
    this.spinAngle = 0;
    this.spinMesh.rotation.z = 0;
    this.bodyMesh.visible = true;
    this.maskMesh.visible = true;
    this.backEyesMesh.visible = true;
    this.eyesMesh.visible = true;
    this.spinMesh.visible = false;
  }

  /** stretch(scale, time=0): container scaled to 1-scale on both axes while dragging. */
  setStretch(scale: number): void {
    this.stretchValue = 1 - scale;
  }

  /** lookTo(angle): eyes slide to (cos*25 - 17.5, sin*25) over 0.1s. */
  lookTo(angleDeg: number): void {
    const a = (angleDeg * Math.PI) / 180;
    this.eyesFrom = { x: this.eyesMesh.position.x, y: this.eyesMesh.position.y };
    this.eyesTo = { x: Math.cos(a) * EYE_RADIUS - EYE_OFFSET_X, y: Math.sin(a) * EYE_RADIUS };
    this.eyesT = 0;
  }

  update(dt: number): void {
    // idle breathing
    if (this.stretchValue !== null) {
      this.container.scale.set(this.stretchValue, this.stretchValue, 1);
    } else {
      this.idleT += dt;
      const T = this.idleSpeed;
      const T2 = this.idleSpeed * 1.6;
      // first `T` seconds ease current scale -> 1, then oscillate (SKAction default step)
      let sx: number;
      let sy: number;
      if (this.idleT < T) {
        const k = this.idleT / T;
        sx = this.fromScaleX + (1 - this.fromScaleX) * k;
        sy = this.fromScaleY + (1 - this.fromScaleY) * k;
      } else {
        const t = this.idleT - T;
        sy = triWave(t, T, 1, 1.05);
        sx = triWave(t, T2, 1, 0.95);
      }
      this.container.scale.set(sx, sy, 1);
    }

    // spin rotation: -360° / 0.2s
    if (this.mode === 'spin') {
      this.spinAngle -= (Math.PI * 2 * dt) / 0.2;
      this.spinMesh.rotation.z = this.spinAngle;
    }

    // eyes tween
    if (this.eyesT < 1) {
      this.eyesT = Math.min(1, this.eyesT + dt / 0.1);
      const k = this.eyesT;
      this.eyesMesh.position.set(
        this.eyesFrom.x + (this.eyesTo.x - this.eyesFrom.x) * k,
        this.eyesFrom.y + (this.eyesTo.y - this.eyesFrom.y) * k,
        0,
      );
    }
  }
}

function triWave(t: number, T: number, lo: number, hi: number): number {
  const p = t % (2 * T);
  return p < T ? lo + (hi - lo) * (p / T) : hi - (hi - lo) * ((p - T) / T);
}
