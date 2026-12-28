# Ninja Goo — Web PWA

A faithful web port of the classic iOS slingshot-ninja platformer **Ninja Goo**
(originally built in SpriteKit / Swift by [andrody](https://github.com/andrody/ninjagoo)),
rebuilt for the web as an installable **Progressive Web App** using **three.js**,
**React**, and **TypeScript**.

> Artwork, audio, and level maps are reused from the original project with the
> rights-holder's permission.

## Overview

Fling the ninja, spin through the air, stick to walls, and reach the portal —
without touching the spikes. Six hand-crafted levels introduce progressively
trickier mechanics: oscillating platforms, rotating walls, and floors that shake
and then crumble away beneath you.

This port aims for **full fidelity** to the original: the same physics constants,
tile mapping, level geometry, colors, animations, sounds, and progression —
re-rendered with three.js for the web.

## Features

- **Six levels** (`minifase1`–`6`), each with its own color theme, music track, and mechanics.
- **Slingshot controls** — drag to aim, release to launch. The ninja spins mid-flight
  and lands with the correct nail/eye pose on whatever it hits.
- **Physics faithful to the original, with one deliberate retune** — a compact
  Box2D-like impulse engine that reproduces SpriteKit's behavior: gravity
  `(0, −50)`, fixed `60 Hz` timestep, and the original's restitution/friction
  mixing rules. The ninja's flight is retuned for the web: the original's
  `linearDamping 1.5` decayed the whole velocity vector, so throws stalled at
  the apex and plunged slowly at a terminal speed ≈ `33.3 u/s`. Now the rise
  damps exactly as before, the fall is a snappy constant-acceleration parabola
  under `10×` gravity, and light horizontal damping bounds the range
  (`NINJA_*` constants).
- **Special walls**
  - *Moveable* — oscillate horizontally/vertically; the ninja is carried along.
  - *Rotate* — spin 360° every 5 s, tinted with the level's `corWallEspecial`.
  - *Faller* — shakes ±15 px when the ninja lands, then becomes dynamic
    (mass 1000, zero damping) and plummets, dropping out from under the ninja.
- **Spikes** (instant death → respawn) and a **portal** (level complete).
- **Progression & saves** — level unlocking, best-distance / best-jumps records,
  all persisted to `localStorage`.
- **PWA** — installable and fully **offline-capable**: a service worker precaches
  all 108 assets (66 images, 20 audio files, 13 maps, icons).
- **Audio** — Web Audio for SFX and per-level looping music, with a mute toggle
  (music-only, matching the original).

## Tech stack

| Layer      | Choice                                                        |
| ---------- | ------------------------------------------------------------- |
| Build      | Vite + TypeScript                                             |
| UI         | React 19 (menus / HUD as DOM overlays)                        |
| Rendering  | three.js (orthographic camera, screen px = scene units)       |
| Physics    | Custom Box2D-like impulse engine (`src/game/physics.ts`)      |
| Maps       | Tiled TMX parsed by a custom loader (`src/game/tmx.ts`)       |
| PWA        | vite-plugin-pwa (Workbox `generateSW`)                        |
| Audio      | Web Audio API                                                 |

## Getting started

```bash
npm install
npm run dev        # dev server (hot reload)
npm run build      # production build -> dist/ (includes the service worker)
npm run preview    # serve the production build locally
```

Open the printed URL. To install it as a PWA use your browser's
*Install app / Add to Home Screen* action (most reliable over HTTPS or localhost).

### Re-extracting assets from the original iOS repo

```bash
node scripts/extract-assets.mjs /path/to/ninjagoo-src
```

Copies the artwork, audio, and TMX maps out of the original `Ninja Goo` Xcode
project into `public/assets/`.

## Project structure

```
src/
  game/
    gameController.ts   orchestration: input, camera, contacts, restart/victory, main loop
    physics.ts          Box2D-like world (AABB/OBB, sequential impulses, sensors)
    levelScene.ts       builds the three.js scene + physics bodies from a TMX map
    ninja.ts            ninja sprite, spin/idle animation, nail poses
    tmx.ts              Tiled TMX loader (tilesets, properties, atlas rects)
    textures.ts         canvas textures + baked tinting (colorBlendFactor=1 sprites)
    constants.ts        physics, collision categories (CAT), z-positions, scenarios
    audio.ts            Web Audio manager (music loop + SFX)
    save.ts             localStorage save / progression
  ui/
    App.tsx             routing (start / level select / options / info / game)
    screens.tsx         StartScreen, LevelSelect, OptionsScreen, InfoScreen
    GameScreen.tsx      canvas host + DOM HUD (pause, tutorial, victory)
public/assets/          images, audio, maps (extracted from the original)
scripts/extract-assets.mjs
```

## Fidelity notes

A few deliberate choices that mirror the SpriteKit original exactly:

- **Tile mapping** — Tiled's top-down row order is preserved (no row flipping);
  tile centers account for the variable tileset sizes used in the original maps.
- **Skipped GIDs** — the original `createNodesFromLayer` hard-skips tile GIDs
  `103` and `175`: they are *drawn* (default texture) but get no physics. This
  port reproduces that precisely.
- **Physics pause** — landing on an ordinary wall freezes the physics world
  (the original's `physicsWorld.speed = 0`) until the next launch; rotate/faller
  contacts do **not** pause it.
- **Portal body** is `400×400` (texture size, scale ignored) — an original quirk,
  kept as-is.
- **Mute** affects music only (the original never gated SFX behind `soundMuted`).

## Debugging

While a level is running the controller is exposed at `window.__ng`
(`{ scene, world, level, ctrl }`) for inspection and automated testing from the
devtools console. It has no effect on gameplay and can be removed from
`gameController.ts` if you don't want it shipped.

## Credits

- Original game: **Ninja Goo** by [andrody](https://github.com/andrody/ninjagoo)
  (iOS, SpriteKit / Swift).
- Web port: three.js + React + TypeScript, delivered as a PWA. Artwork, audio,
  and maps reused from the original with permission.