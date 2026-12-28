// Builds the three.js world for a level from a parsed TMX, reproducing
// W1_Level_1.loadWorld()/loadClouds()/loadBackground()/loadUpperClouds()/
// createNodesFromLayer()/createPhysicalBodies() + JSTileMap placement.

import * as THREE from 'three';
import type { TmxMap, TmxIndex } from './tmx';
import { findObject } from './tmx';
import { Body, type PhysicsWorld } from './physics';
import { CAT, Z, FALLER_SHAKE_AMOUNT, type Vec2, type RGB, type ScenarioDef } from './constants';
import { Ninja } from './ninja';
import { loadImage, createTexture, atlasTexture, createTintedAtlasTexture, unitPlane } from './textures';

export interface SpecialWall {
  body: Body;
  mesh: THREE.Mesh;
  base: Vec2;
  // moveable
  axis: Vec2;
  amp: number;
  dur: number;
  t: number;
  isMoveable: boolean;
  // rotate
  isRotate: boolean;
  rotDeg: number;
  // faller
  isFaller: boolean;
  durationMs: number;
  jaColidiu: boolean;
  shaking: boolean;
  fell: boolean;
  shakeT: number;
  fallCountdown: number;
  moveOffset: Vec2;
  shakeOffset: number;
}

export interface LevelScene {
  root: THREE.Group;
  spawn: Vec2;
  ground: Vec2;
  portalPos: Vec2;
  portalBody: Body;
  portalMesh: THREE.Mesh;
  ninja: Ninja;
  specials: SpecialWall[];
  minCamPos: number;
  layers: {
    backMountains: THREE.Group;
    frontMountains: THREE.Group;
    backClouds: THREE.Group;
    middleClouds: THREE.Group;
    frontClouds: THREE.Group;
    upperClouds: THREE.Group;
    platforms: THREE.Group;
  };
  update(dt: number): void;
  resetFallers(): void;
}

const SKIP_GIDS = new Set([0, 103, 175]);

function mesh(tex: THREE.Texture, w: number, h: number, order: number): THREE.Mesh {
  const m = new THREE.Mesh(
    unitPlane,
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false }),
  );
  m.scale.set(w, h, 1);
  m.renderOrder = order;
  return m;
}

function tri(t: number, T: number): number {
  const p = t % (2 * T);
  return p < T ? p / T : 1 - (p - T) / T;
}

export async function buildLevel(
  map: TmxMap,
  index: TmxIndex,
  scenario: ScenarioDef,
  world: PhysicsWorld,
): Promise<LevelScene> {
  const root = new THREE.Group();

  // ---- layers (z order) ----
  const backMountains = new THREE.Group();
  const frontMountains = new THREE.Group();
  const upperClouds = new THREE.Group();
  const backClouds = new THREE.Group();
  const middleClouds = new THREE.Group();
  const frontClouds = new THREE.Group();
  const platforms = new THREE.Group();
  // NOTE: no renderOrder on these Groups on purpose. In three.js a Group's renderOrder
  // becomes the groupOrder of every descendant mesh and is the PRIMARY sort key, ahead of
  // the meshes' own renderOrder. Drawing order is already controlled per mesh (see the
  // Z.* values passed to mesh()/Ninja); setting it here would pin whole layers instead.
  root.add(backMountains, frontMountains, upperClouds, backClouds, middleClouds, platforms, frontClouds);

  // ---- tileset images ----
  const tilesetImages = new Map<string, HTMLImageElement>();
  const tilesetTextures = new Map<string, THREE.Texture>();
  for (const ts of map.tilesets) {
    if (!ts.imageSource) continue;
    const name = ts.imageSource.split('/').pop()!;
    if (!tilesetImages.has(name)) {
      tilesetImages.set(name, await loadImage(`assets/maps/${name}`));
    }
    if (!tilesetTextures.has(name)) {
      tilesetTextures.set(name, createTexture(tilesetImages.get(name)!));
    }
  }
  const espinhoTextures = (
    await Promise.all(
      ['espinho_tile', 'espinho_tile_direito', 'espinho_tile_invertido', 'espinho_tile_esquerdo'].map(
        (n) => loadImage(`assets/img/${n}.png`),
      ),
    )
  ).map((img) => createTexture(img));

  const specials: SpecialWall[] = [];
  const atlasCache = new Map<number, THREE.Texture>();
  const atlasTexFor = (gid: number): THREE.Texture | null => {
    const cached = atlasCache.get(gid);
    if (cached) return cached;
    const ts = index.tilesetForGid(gid);
    if (!ts || !ts.imageSource) return null;
    const img = tilesetImages.get(ts.imageSource.split('/').pop()!)!;
    const rect = index.atlasRect(gid)!;
    const t = atlasTexture(tilesetTextures.get(ts.imageSource.split('/').pop()!)!, img.naturalWidth, img.naturalHeight, rect);
    atlasCache.set(gid, t);
    return t;
  };

  // ---- Walls layer (visual + specials) ----
  const wallsLayer = map.layers.get('Walls');
  if (wallsLayer) {
    const rows = wallsLayer.rows;
    const cols = wallsLayer.cols;
    for (let r = 0; r < rows; r++) {
      // JSTileMap keeps Tiled's top-down row order; scene y uses the same rows
      for (let c = 0; c < cols; c++) {
        const gid = wallsLayer.gids[r * cols + c];
        if (gid === 0) continue; // empty tile
        const ts = index.tilesetForGid(gid);
        if (!ts || !ts.imageSource) continue; // imageless tilesets draw nothing here
        const props = index.propertiesForGid(gid);
        const rect = index.atlasRect(gid)!;
        const cx = c * map.tileWidth + ts.tileWidth / 2;
        const cy = map.mapPixelHeight - (r + 1) * map.tileHeight + ts.tileHeight / 2;

        const isMoveable = props?.isMoveable != null;
        const isRotate = props?.isRotate != null;
        const isFaller = props?.isFaller != null;
        // The original createNodesFromLayer hard-skips gid 103/175: JSTileMap still
        // DRAWS them (default texture, untinted) but they get no physics/specials.
        const physicsSkipped = gid === 103 || gid === 175;

        let tex: THREE.Texture | null;
        if (!physicsSkipped && (isRotate || isFaller)) {
          const img = tilesetImages.get(ts.imageSource.split('/').pop()!)!;
          tex = createTintedAtlasTexture(img, scenario.corWallEspecial, rect);
        } else {
          tex = atlasTexFor(gid);
        }
        if (!tex) continue;
        const m = mesh(tex, ts.tileWidth, ts.tileHeight, Z.wall);
        m.position.set(cx, cy, 0);
        platforms.add(m);

        if (!physicsSkipped && (isMoveable || isRotate || isFaller)) {
          let category: number = CAT.Wall;
          if (isRotate) category = CAT.RotateWall;
          if (isFaller) category = CAT.FallerWall | (isRotate ? CAT.RotateWall : 0);
          const body = world.add(
            new Body({
              kind: isRotate ? 'rotate' : 'wall',
              pos: { x: cx, y: cy },
              halfW: ts.tileWidth / 2,
              halfH: ts.tileHeight / 2,
              shape: isRotate ? 'obb' : 'aabb',
              friction: 0.9,
              restitution: isFaller ? 0 : 0,
              category,
              collisionMask: CAT.Ninja,
            }),
          );
          body.userData.name = 'mWall';
          const sp: SpecialWall = {
            body,
            mesh: m,
            base: { x: cx, y: cy },
            axis: { x: 0, y: 0 },
            amp: 0,
            dur: 0,
            t: 0,
            isMoveable,
            isRotate,
            rotDeg: isRotate ? parseInt(props!.isRotate, 10) : 0,
            isFaller,
            durationMs: isFaller ? parseInt(props!.isFaller, 10) : 0,
            jaColidiu: false,
            shaking: false,
            fell: false,
            shakeT: 0,
            fallCountdown: 0,
            moveOffset: { x: 0, y: 0 },
            shakeOffset: 0,
          };
          if (isMoveable) {
            const steps = parseInt(props!.isMoveable, 10);
            const dir = parseInt(props!.direction ?? '1', 10);
            const speed = parseInt(props!.speed ?? '1', 10);
            sp.axis =
              dir === 1 ? { x: 1, y: 0 } : dir === 2 ? { x: -1, y: 0 } : dir === 3 ? { x: 0, y: 1 } : { x: 0, y: -1 };
            sp.amp = steps * 50;
            sp.dur = 3.0 / speed;
          }
          if (isFaller) {
            sp.fallCountdown = -1; // set when shaken
          }
          specials.push(sp);
        }
      }
    }
  }

  // ---- Spikes layer (visual only; physics comes from Espinho objects) ----
  const spikesLayer = map.layers.get('Spikes');
  if (spikesLayer) {
    const rows = spikesLayer.rows;
    const cols = spikesLayer.cols;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const gid = spikesLayer.gids[r * cols + c];
        if (SKIP_GIDS.has(gid)) continue;
        const props = index.propertiesForGid(gid);
        let tex: THREE.Texture | null = null;
        if (props?.spike != null) {
          const idx = parseInt(props.spike, 10);
          tex = espinhoTextures[idx] ?? null;
        } else {
          tex = atlasTexFor(gid);
        }
        if (!tex) continue;
        const ts = index.tilesetForGid(gid);
        const m = mesh(tex, ts?.tileWidth ?? 50, ts?.tileHeight ?? 50, Z.wall);
        m.position.set(
          c * map.tileWidth + (ts?.tileWidth ?? 50) / 2,
          map.mapPixelHeight - (r + 1) * map.tileHeight + (ts?.tileHeight ?? 50) / 2,
          0,
        );
        platforms.add(m);
      }
    }
  }

  // ---- static physics from object groups ----
  for (const o of map.objectGroups.get('Corpos') ?? []) {
    world.add(
      new Body({
        kind: 'wall',
        pos: { x: o.x + o.width / 2 + 1, y: o.y + o.height / 2 + 1 },
        halfW: o.width / 2,
        halfH: o.height / 2,
        friction: 1,
        restitution: 0,
        category: CAT.Wall,
        collisionMask: CAT.Ninja,
      }),
    );
  }
  for (const o of map.objectGroups.get('Espinho') ?? []) {
    world.add(
      new Body({
        kind: 'spike',
        pos: { x: o.x + o.width / 2 + 1, y: o.y + o.height / 2 + 1 },
        halfW: (o.width - 40) / 2,
        halfH: (o.height - 40) / 2,
        friction: 0.3,
        restitution: 0,
        category: CAT.Spike,
        collisionMask: CAT.Ninja,
        sensor: true,
      }),
    );
  }

  // ---- spawn / ground / portal ----
  const ninjaObj = findObject(map, 'Ninja', 'ninja');
  const groundObj = findObject(map, 'Ground', 'ground');
  const portalObj = findObject(map, 'Portal', 'portal');
  if (!ninjaObj || !groundObj || !portalObj) throw new Error('missing level objects');
  const spawn: Vec2 = { x: ninjaObj.x, y: ninjaObj.y };
  const ground: Vec2 = { x: groundObj.x, y: groundObj.y };
  const portalPos: Vec2 = { x: portalObj.x, y: portalObj.y };

  const portalBody = world.add(
    new Body({
      kind: 'portal',
      pos: { ...portalPos },
      halfW: 200, // original portal body is 400x400 (texture size, scale ignored)
      halfH: 200,
      category: CAT.Portal,
      collisionMask: CAT.Ninja,
      sensor: true,
    }),
  );

  const ninja = new Ninja();
  await ninja.init();
  ninja.setPosition(spawn.x, spawn.y);
  // (no renderOrder on the Group — the ninja's own meshes carry renderOrder 10..14, see Ninja)
  root.add(ninja.root);

  // ---- portal sprite (400*0.2 = 80) ----
  const portalImg = await loadImage('assets/img/portal.png');
  const portalMesh = mesh(createTexture(portalImg), 80, 80, Z.portal);
  portalMesh.position.set(portalPos.x, portalPos.y, 0);
  root.add(portalMesh);

  // ---- clouds (nuvem_clara) ----
  const cloudImg = await loadImage('assets/img/nuvem_clara.png');
  const cw = cloudImg.naturalWidth;
  const chh = cloudImg.naturalHeight;
  const mapWidth = map.mapPixelWidth;
  const numberOfClouds = Math.floor(mapWidth / cw) * 2;
  const tintCloud = (color: RGB) =>
    createTintedAtlasTexture(cloudImg, color, { x: 0, y: 0, w: cw, h: chh });
  const backTex = tintCloud(scenario.corNuvemBack);
  const midTex = tintCloud(scenario.corNuvemMeio);
  const frontTex = tintCloud(scenario.corNuvemFront);
  for (let i = 0; i <= numberOfClouds; i++) {
    for (const [layer, tex] of [
      [backClouds, backTex],
      [middleClouds, midTex],
      [frontClouds, frontTex],
    ] as const) {
      const m = mesh(tex, cw, chh, layer === frontClouds ? Z.frontCloud : Z.backCloud);
      m.position.set(i * cw, 0, 0);
      layer.add(m);
    }
  }
  const cloudBaseX = ground.x - (numberOfClouds * cw) / 4;
  const sceneH = 1536;
  backClouds.position.set(cloudBaseX, ground.y + sceneH / 18 + 55, 0);
  middleClouds.position.set(cloudBaseX, ground.y + sceneH / 18, 0);
  frontClouds.position.set(cloudBaseX, ground.y + sceneH / 18 - 55, 0);

  // ---- bottom cloud fill (4th layer) ----
  // The 50% zoom-out lets the camera see below the three cloud rows, which
  // used to end in mid-air and exposed the background colour underneath.
  // This layer is a flat continuation of the front row's tint: its top edge
  // hides behind the front row (drawn at Z.backCloud, behind the front mesh),
  // and it reaches far below the lowest camera clamp, so the cloud sea always
  // runs to the bottom of the screen.
  const fillTop = ground.y + sceneH / 18 - 55 - 60; // front row centre, overlapped
  const fillH = 1500;
  const fillColor = new THREE.Color();
  fillColor.setRGB(
    scenario.corNuvemFront[0] / 255,
    scenario.corNuvemFront[1] / 255,
    scenario.corNuvemFront[2] / 255,
    THREE.SRGBColorSpace,
  );
  const bottomClouds = new THREE.Group();
  for (let i = 0; i <= numberOfClouds; i++) {
    const m = new THREE.Mesh(
      unitPlane,
      new THREE.MeshBasicMaterial({ color: fillColor, depthTest: false, depthWrite: false }),
    );
    m.scale.set(cw, fillH, 1);
    m.renderOrder = Z.backCloud;
    m.position.set(i * cw, -fillH / 2, 0); // local top edge at y = 0
    bottomClouds.add(m);
  }
  bottomClouds.position.set(cloudBaseX, fillTop, 0);
  root.add(bottomClouds);

  // ---- mountains ----
  const frontImg = await loadImage(`assets/img/${scenario.backgroundFrontName}.png`);
  const backImg = await loadImage(`assets/img/${scenario.backgroundBackName}.png`);
  const mFrontTex = createTintedAtlasTexture(frontImg, scenario.corMontanha, { x: 0, y: 0, w: frontImg.naturalWidth, h: frontImg.naturalHeight });
  const mBackTex = createTintedAtlasTexture(backImg, scenario.corMontanhaClara, { x: 0, y: 0, w: backImg.naturalWidth, h: backImg.naturalHeight });
  const numberOfMountains = Math.floor(mapWidth / frontImg.naturalWidth);
  for (let i = 0; i <= numberOfMountains; i++) {
    // dark (front layer)
    const dis1 = (Math.random() * 50 | 0) / 100 + 0.5;
    const sc1 = (Math.random() * 150 | 0) / 100 + 0.3;
    const m1 = mesh(mFrontTex, frontImg.naturalWidth * sc1, frontImg.naturalHeight * sc1, Z.frontMountain);
    m1.position.set(i * frontImg.naturalWidth * dis1, (frontImg.naturalHeight * sc1) / 2, 0);
    frontMountains.add(m1);
    // light (back layer) — spacing uses FRONT texture width, like the original
    const dis2 = (Math.random() * 150 | 0) / 100 + 0.3;
    const sc2 = (Math.random() * 150 | 0) / 100 + 0.3;
    const m2 = mesh(mBackTex, backImg.naturalWidth * sc2, backImg.naturalHeight * sc2, Z.backMountain);
    m2.position.set(i * frontImg.naturalWidth * dis2, (backImg.naturalHeight * sc2) / 2, 0);
    backMountains.add(m2);
  }
  const mountBaseX = ground.x - (numberOfMountains * frontImg.naturalWidth) / 4;
  backMountains.position.set(mountBaseX, ground.y - 30, 0);
  frontMountains.position.set(mountBaseX, ground.y - 30, 0);

  // ---- upper clouds (flat_cloud, tint corMontanhaClara) ----
  const flatImg = await loadImage('assets/img/flat_cloud.png');
  const flatTex = createTintedAtlasTexture(flatImg, scenario.corMontanhaClara, { x: 0, y: 0, w: flatImg.naturalWidth, h: flatImg.naturalHeight });
  for (let i = 0; i <= 300; i++) {
    const rp = (Math.random() * 80 | 0) / 100 + 0.1;
    const rs = (Math.random() * 80 | 0) / 100 + 0.2;
    const rd = (Math.random() * 100 | 0) / 100 + 0.4;
    const alpha = (Math.random() * 7 | 0) / 10 + 0.3;
    const m = mesh(flatTex, flatImg.naturalWidth * rs, flatImg.naturalHeight * rs, Z.upperCloud);
    (m.material as THREE.MeshBasicMaterial).opacity = alpha;
    m.position.set(i * flatImg.naturalWidth * rd, sceneH * rp * 3, 0);
    upperClouds.add(m);
  }
  upperClouds.position.set(0, ground.y + 300, 0);

  const minCamPos = ground.y + sceneH / 2;

  const cloudBaseY = {
    back: backClouds.position.y,
    middle: middleClouds.position.y,
    front: frontClouds.position.y,
  };

  const scene: LevelScene = {
    root,
    spawn,
    ground,
    portalPos,
    portalBody,
    portalMesh,
    ninja,
    specials,
    minCamPos,
    layers: {
      backMountains,
      frontMountains,
      backClouds,
      middleClouds,
      frontClouds,
      upperClouds,
      platforms,
    },
    update(dt) {
      // special walls
      for (const sp of specials) {
        sp.t += dt;
        sp.moveOffset.x = 0;
        sp.moveOffset.y = 0;
        if (sp.isMoveable) {
          const off = sp.amp * tri(sp.t, sp.dur);
          sp.moveOffset.x = sp.axis.x * off;
          sp.moveOffset.y = sp.axis.y * off;
        }
        if (sp.isRotate) {
          sp.body.angle += ((sp.rotDeg * Math.PI) / 180) * (dt / 5.0);
          sp.mesh.rotation.z = sp.body.angle;
        }
        if (sp.isFaller && !sp.fell) {
          if (sp.shaking) {
            sp.shakeT += dt;
            // original: moveBy(0,+15) 0.1s then moveBy(0,-15) 0.1s, repeat => [0,+15] wave
            sp.shakeOffset = FALLER_SHAKE_AMOUNT * tri(sp.shakeT, 0.1);
            sp.fallCountdown -= dt;
            if (sp.fallCountdown <= 0) {
              sp.shaking = false;
              sp.fell = true;
              sp.body.setDynamic(true, 1000);
              sp.body.linearDamping = 0;
            }
          }
        }
        if (sp.fell) continue; // dynamic body — physics integrates it
        sp.body.pos.x = sp.base.x + sp.moveOffset.x;
        sp.body.pos.y = sp.base.y + sp.moveOffset.y + (sp.shaking ? sp.shakeOffset : 0);
        sp.mesh.position.set(sp.body.pos.x, sp.body.pos.y, 0);
      }
      // cloud bob
      backClouds.position.y = cloudBaseY.back + 20 * (tri(thisClock(), 1.5) * 2 - 1);
      middleClouds.position.y = cloudBaseY.middle + bobMiddle(thisClock());
      frontClouds.position.y = cloudBaseY.front + 20 * (tri(thisClock(), 1.0) * 2 - 1);
      // upper clouds drift
      upperClouds.position.x -= 50 * dt;
      // portal bob: +10 up 0.6s, -10 down 0.6s
      portalMesh.position.y = portalPos.y + 10 * (tri(thisClock(), 0.6) * 2 - 1);
      portalBody.pos.y = portalMesh.position.y;
    },
    resetFallers() {
      for (const sp of specials) {
        if (!sp.isFaller) continue;
        sp.fell = false;
        sp.shaking = false;
        sp.jaColidiu = false;
        sp.shakeT = 0;
        sp.fallCountdown = 0;
        sp.body.setDynamic(false);
        // the original restores a fresh initialCopy (new physicsBody, vel 0) — mirror that
        sp.body.vel = { x: 0, y: 0 };
        sp.body.pos = { ...sp.base };
        sp.body.angle = 0;
        sp.mesh.position.set(sp.base.x, sp.base.y, 0);
        sp.mesh.rotation.z = 0;
      }
    },
  };
  return scene;
}

// global clock for decorative actions (seconds)
function thisClock(): number {
  return performance.now() / 1000;
}

function bobMiddle(t: number): number {
  // up 20 over 2s, down 20 over 0.7s, repeat (period 2.7)
  const p = t % 2.7;
  return p < 2 ? -20 + 40 * (p / 2) : 20 - 40 * ((p - 2) / 0.7);
}
