// Compact Box2D-like impulse physics engine, tuned to reproduce SpriteKit/SpriteKit-Box2D
// behavior for this game:
// - gravity (0,-50), fixed dt 1/60
// - Box2D damping: v *= 1/(1 + dt*damping); ninja flight instead uses
//   riseLinearDamping (vy while rising), linearDampingX (vx) and
//   fallGravityScale (gravity multiplier while falling)
// - restitution mix = max(a,b); friction mix = sqrt(a*b)
// - sequential impulses + Baumgarte position correction
// - ninja rotation is locked (allowsRotation = false), so no angular dynamics for it
// - kinematic bodies (walls, moveable/rotate/faller-before-fall) have infinite mass and
//   are positioned externally by the game each frame (SKAction semantics)
// - sensors (spikes, portal) only generate begin-contact events, no response

import { CAT, type Vec2 } from './constants';

export type BodyKind = 'ninja' | 'wall' | 'spike' | 'rotate' | 'faller' | 'moveable' | 'portal';
export type ShapeKind = 'aabb' | 'obb';

let nextId = 1;

export class Body {
  id = nextId++;
  kind: BodyKind;
  shape: ShapeKind;
  pos: Vec2;          // center
  angle = 0;          // obb only (radians)
  halfW: number;
  halfH: number;
  vel: Vec2 = { x: 0, y: 0 };
  invMass: number;    // 0 => static/kinematic
  friction: number;
  restitution: number;
  category: number;
  collisionMask: number;
  contactTestMask: number;
  sensor = false;
  affectedByGravity = true;
  linearDamping = 0;
  /**
   * Box2D-style damping applied to the vertical velocity while rising
   * (vel.y > 0) only, reproducing the original's damped rise.
   */
  riseLinearDamping = 0;
  /**
   * Damping applied to horizontal velocity throughout the flight, bounding
   * the throw range without ever fully stalling the forward motion.
   */
  linearDampingX = 0;
  /**
   * Constant deceleration (u/s^2) opposing upward motion while rising. Unlike
   * damping (proportional to speed), this eats slow throws quickly, making
   * small drags snappy short hops, while barely affecting big throws.
   */
  riseFriction = 0;
  /**
   * Gravity multiplier while falling (vel.y < 0). Makes the descent a snappy
   * constant-acceleration parabola under stronger gravity instead of a
   * damped drift at the tiny damping terminal velocity.
   */
  fallGravityScale = 1;
  userData: Record<string, unknown> = {};

  constructor(opts: {
    kind: BodyKind;
    shape?: ShapeKind;
    pos: Vec2;
    halfW: number;
    halfH: number;
    dynamic?: boolean;
    mass?: number;
    friction?: number;
    restitution?: number;
    category?: number;
    collisionMask?: number;
    contactTestMask?: number;
    sensor?: boolean;
    angle?: number;
  }) {
    this.kind = opts.kind;
    this.shape = opts.shape ?? 'aabb';
    this.pos = { ...opts.pos };
    this.halfW = opts.halfW;
    this.halfH = opts.halfH;
    this.angle = opts.angle ?? 0;
    this.dynamic = opts.dynamic ?? false;
    this.invMass = opts.dynamic ? 1 / (opts.mass ?? 1) : 0;
    this.friction = opts.friction ?? 0;
    this.restitution = opts.restitution ?? 0;
    this.category = opts.category ?? CAT.Wall;
    this.collisionMask = opts.collisionMask ?? CAT.Ninja;
    this.contactTestMask = opts.contactTestMask ?? 0;
    this.sensor = opts.sensor ?? false;
  }

  dynamic = false;

  setDynamic(dynamic: boolean, mass = 1): void {
    this.dynamic = dynamic;
    this.invMass = dynamic ? 1 / mass : 0;
  }

  /** OBB corners in world space. */
  corners(): Vec2[] {
    if (this.shape === 'aabb') {
      return [
        { x: this.pos.x - this.halfW, y: this.pos.y - this.halfH },
        { x: this.pos.x + this.halfW, y: this.pos.y - this.halfH },
        { x: this.pos.x + this.halfW, y: this.pos.y + this.halfH },
        { x: this.pos.x - this.halfW, y: this.pos.y + this.halfH },
      ];
    }
    const c = Math.cos(this.angle);
    const s = Math.sin(this.angle);
    const out: Vec2[] = [];
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
      const lx = sx * this.halfW;
      const ly = sy * this.halfH;
      out.push({ x: this.pos.x + lx * c - ly * s, y: this.pos.y + lx * s + ly * c });
    }
    return out;
  }
}

export interface Contact {
  a: Body;          // always the ninja
  b: Body;
  normal: Vec2;     // unit, points from b toward a (ninja)
  pen: number;
}

export interface ContactEvent {
  other: Body;
  normal: Vec2;     // points from other toward ninja
}

type PairState = { overlapping: boolean };

const SLOP = 0.01;
const BAUMGARTE = 0.2;
const ITERATIONS = 10;

export class PhysicsWorld {
  bodies: Body[] = [];
  ninja: Body | null = null;
  gravity: Vec2 = { x: 0, y: -50 };
  /** 0 = frozen (physicsWorld.speed = 0 in the original), 1 = normal */
  speed = 1;

  onContactBegin: ((e: ContactEvent) => void) | null = null;
  onSensorBegin: ((e: ContactEvent) => void) | null = null;

  private pairs = new Map<number, PairState>();

  add(body: Body): Body {
    this.bodies.push(body);
    return body;
  }

  remove(body: Body): void {
    const i = this.bodies.indexOf(body);
    if (i >= 0) this.bodies.splice(i, 1);
    for (const key of [...this.pairs.keys()]) {
      // pair keys encode body ids; drop any pair involving this body
      const a = key >> 32;
      const b = key & 0xffffffff;
      if (a === body.id || b === body.id) this.pairs.delete(key);
    }
  }

  private pairKey(a: Body, b: Body): number {
    const lo = Math.min(a.id, b.id);
    const hi = Math.max(a.id, b.id);
    return lo * 0x100000000 + hi;
  }

  step(dt: number): void {
    if (this.speed === 0 || !this.ninja) return;

    // 1. integrate dynamics
    for (const body of this.bodies) {
      if (!body.dynamic || body.invMass === 0) continue;
      if (body.affectedByGravity) {
        const gScale = body.vel.y < 0 ? body.fallGravityScale : 1;
        body.vel.x += this.gravity.x * dt;
        body.vel.y += this.gravity.y * dt * gScale;
      }
      if (body.linearDamping > 0) {
        const scale = 1 / (1 + dt * body.linearDamping);
        body.vel.x *= scale;
        body.vel.y *= scale;
      }
      if (body.riseLinearDamping > 0 && body.vel.y > 0) {
        body.vel.y *= 1 / (1 + dt * body.riseLinearDamping);
      }
      if (body.riseFriction > 0 && body.vel.y > 0) {
        body.vel.y = Math.max(0, body.vel.y - body.riseFriction * dt);
      }
      if (body.linearDampingX > 0) {
        body.vel.x *= 1 / (1 + dt * body.linearDampingX);
      }
      body.pos.x += body.vel.x * dt;
      body.pos.y += body.vel.y * dt;
    }

    // 2. narrowphase: ninja vs everything
    const ninja = this.ninja;
    const contacts: Contact[] = [];
    const seen = new Set<number>();

    for (const other of this.bodies) {
      if (other === ninja) continue;
      const hit = this.collide(ninja, other);
      const key = this.pairKey(ninja, other);
      seen.add(key);
      const state = this.pairs.get(key) ?? { overlapping: false };
      this.pairs.set(key, state);

      if (hit) {
        if (!state.overlapping) {
          state.overlapping = true;
          const testMask =
            (ninja.contactTestMask & other.category) | (other.contactTestMask & ninja.category);
          if (testMask !== 0) {
            if (other.sensor) this.onSensorBegin?.({ other, normal: hit.normal });
            else this.onContactBegin?.({ other, normal: hit.normal });
          }
        }
        // solidity: both masks must allow the pair
        const solid =
          (ninja.collisionMask & other.category) !== 0 &&
          (other.collisionMask & ninja.category) !== 0 &&
          !other.sensor;
        if (solid) contacts.push({ a: ninja, b: other, normal: hit.normal, pen: hit.pen });
      } else {
        state.overlapping = false;
      }
    }
    // forget pairs for removed bodies
    for (const key of [...this.pairs.keys()]) {
      if (!seen.has(key)) this.pairs.delete(key);
    }

    // 3. solve contacts
    for (let iter = 0; iter < ITERATIONS; iter++) {
      for (const c of contacts) this.solveContact(c, dt, iter === 0);
    }

    // 4. positional correction (avoid sinking)
    for (const c of contacts) {
      const invSum = c.a.invMass + c.b.invMass;
      if (invSum === 0) continue;
      const corr = (Math.max(c.pen - SLOP, 0) / invSum) * BAUMGARTE;
      c.a.pos.x += c.normal.x * corr * c.a.invMass;
      c.a.pos.y += c.normal.y * corr * c.a.invMass;
      c.b.pos.x -= c.normal.x * corr * c.b.invMass;
      c.b.pos.y -= c.normal.y * corr * c.b.invMass;
    }
  }

  private solveContact(c: Contact, dt: number, firstIteration: boolean): void {
    const { a, b, normal } = c;
    const invSum = a.invMass + b.invMass;
    if (invSum === 0) return;

    // relative velocity of a wrt b (b kinematic bodies carry no velocity, like Box2D statics
    // moved via SetTransform)
    const rvx = a.vel.x - b.vel.x;
    const rvy = a.vel.y - b.vel.y;
    const vn = rvx * normal.x + rvy * normal.y;

    const restitution = firstIteration ? Math.max(a.restitution, b.restitution) : 0;
    const bias = (BAUMGARTE / dt) * Math.max(c.pen - SLOP, 0);

    let jn = (-(1 + restitution) * vn + bias) / invSum;
    if (jn < 0) jn = 0; // contacts can only push

    a.vel.x += (normal.x * jn) * a.invMass;
    a.vel.y += (normal.y * jn) * a.invMass;
    b.vel.x -= (normal.x * jn) * b.invMass;
    b.vel.y -= (normal.y * jn) * b.invMass;

    // friction (Coulomb, clamped by normal impulse)
    const tx = -normal.y;
    const ty = normal.x;
    const vt = rvx * tx + rvy * ty;
    const mu = Math.sqrt(a.friction * b.friction);
    let jt = -vt / invSum;
    const maxJt = mu * jn;
    if (jt > maxJt) jt = maxJt;
    if (jt < -maxJt) jt = -maxJt;

    a.vel.x += (tx * jt) * a.invMass;
    a.vel.y += (ty * jt) * a.invMass;
    b.vel.x -= (tx * jt) * b.invMass;
    b.vel.y -= (ty * jt) * b.invMass;
  }

  /** MTV collision between ninja (AABB) and another body. Normal points toward the ninja. */
  private collide(ninja: Body, other: Body): { normal: Vec2; pen: number } | null {
    if (other.shape === 'aabb') return this.collideAABB(ninja, other);
    return this.collideAABBvsOBB(ninja, other);
  }

  private collideAABB(a: Body, b: Body): { normal: Vec2; pen: number } | null {
    const dx = a.pos.x - b.pos.x;
    const dy = a.pos.y - b.pos.y;
    const ox = a.halfW + b.halfW - Math.abs(dx);
    if (ox <= 0) return null;
    const oy = a.halfH + b.halfH - Math.abs(dy);
    if (oy <= 0) return null;
    if (ox < oy) {
      const s = dx !== 0 ? Math.sign(dx) : (a.pos.x >= b.pos.x ? 1 : -1);
      return { normal: { x: s, y: 0 }, pen: ox };
    }
    const s = dy !== 0 ? Math.sign(dy) : (a.pos.y >= b.pos.y ? 1 : -1);
    return { normal: { x: 0, y: s }, pen: oy };
  }

  /** SAT for ninja AABB vs rotating OBB. Normal points toward the ninja. */
  private collideAABBvsOBB(ninja: Body, obb: Body): { normal: Vec2; pen: number } | null {
    const c = Math.cos(obb.angle);
    const s = Math.sin(obb.angle);
    const axes: Vec2[] = [
      { x: 1, y: 0 },
      { x: 0, y: 1 },
      { x: c, y: s },
      { x: -s, y: c },
    ];
    const dx = ninja.pos.x - obb.pos.x;
    const dy = ninja.pos.y - obb.pos.y;

    let minPen = Infinity;
    let minAxis: Vec2 = { x: 0, y: 1 };

    for (const axis of axes) {
      // projection radius of ninja AABB on axis
      const rA = ninja.halfW * Math.abs(axis.x) + ninja.halfH * Math.abs(axis.y);
      // projection radius of OBB on axis
      const rB = obb.halfW * Math.abs(axis.x * c + axis.y * s) + obb.halfH * Math.abs(-axis.x * s + axis.y * c);
      const dist = dx * axis.x + dy * axis.y;
      const pen = rA + rB - Math.abs(dist);
      if (pen <= 0) return null;
      if (pen < minPen) {
        minPen = pen;
        minAxis = axis;
      }
    }

    const dist = dx * minAxis.x + dy * minAxis.y;
    const sign = dist !== 0 ? Math.sign(dist) : (ninja.pos.y >= obb.pos.y ? 1 : -1);
    return { normal: { x: minAxis.x * sign, y: minAxis.y * sign }, pen: minPen };
  }
}
