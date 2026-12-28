// Extracts assets from the original Ninja Goo iOS repo into public/.
// Usage: node scripts/extract-assets.mjs [path-to-ninjagoo-src]
import { cpSync, mkdirSync, readdirSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, basename, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const SRC = process.argv[2] || '/tmp/opencode/ninjagoo-src';
const GAME = join(SRC, 'Ninja Goo');
const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const OUT = join(ROOT, 'public');

const IMG = join(OUT, 'assets', 'img');
const AUD = join(OUT, 'assets', 'audio');
const MAPS = join(OUT, 'assets', 'maps');
const ICONS = join(OUT, 'icons');
for (const d of [IMG, AUD, MAPS, ICONS]) mkdirSync(d, { recursive: true });

let copied = 0;
function copy(from, to) {
  if (!existsSync(from)) { console.warn('MISSING:', from); return; }
  cpSync(from, to);
  copied++;
}

// 1. Images from xcassets imagesets (use the real png filename inside)
const xcassets = ['Ninja.xcassets', 'Hud.xcassets', 'Other.xcassets', 'W1_Scenario.xcassets'];
for (const xc of xcassets) {
  const xcPath = join(GAME, xc);
  if (!existsSync(xcPath)) { console.warn('MISSING xcassets:', xcPath); continue; }
  for (const set of readdirSync(xcPath)) {
    if (!set.endsWith('.imageset')) continue;
    const setName = set.replace('.imageset', '');
    const setPath = join(xcPath, set);
    const pngs = readdirSync(setPath).filter((f) => f.endsWith('.png'));
    if (pngs.length === 0) { console.log(`skip (empty): ${xc}/${set}`); continue; }
    // prefer the plain-named png over @2x/@3x variants if present
    const png = pngs.find((p) => !p.includes('@')) || pngs[0];
    copy(join(setPath, png), join(IMG, png));
  }
}

// 2. Raw PNGs used by tilemaps / game
for (const f of [
  'plataforma3.png', 'plataforma3G.png', 'wall.png', 'wall_gray.png',
  'espinho_tile.png', 'espinho_tile_direito.png', 'espinho_tile_esquerdo.png', 'espinho_tile_invertido.png',
]) copy(join(GAME, f), join(IMG, f));

// 3. Audio: SFX keep names; music gets safe names
const sfx = [
  'click1.wav', 'character_jump1.wav', 'character_land.wav', 'impact2.wav', 'impact.wav',
  'shaking.wav', 'teleport.wav', 'victory.wav', 'text_appear.wav', 'miss_text.wav',
  'unlock.wav', 'lockpick_success.wav', 'menu_down.wav',
];
for (const f of sfx) copy(join(GAME, f), join(AUD, f));

const music = {
  'main-theme.wav': 'menu.wav',
  'music1.wav': 'level1.wav',
  'Winding-Down - fas2.wav': 'level2.wav',
  'Exotic-Island - fase 3.wav': 'level3.wav',
  'music4.wav': 'level4.wav',
  'Misty-Forest - fase5.wav': 'level5.wav',
  'Insane-Gameplay- fase6.wav': 'level6.wav',
};
for (const [from, to] of Object.entries(music)) copy(join(GAME, from), join(AUD, to));

// 4. Maps: TMX + referenced images, flat in maps/ (JSTileMap resolves relative to TMX dir)
for (let i = 1; i <= 6; i++) {
  const tmx = join(GAME, `minifase${i}.tmx`);
  copy(tmx, join(MAPS, `minifase${i}.tmx`));
  const xml = readFileSync(tmx, 'utf8');
  for (const m of xml.matchAll(/<image source="([^"]+)"/g)) {
    copy(join(GAME, m[1]), join(MAPS, basename(m[1])));
  }
}

// 5. PWA icons from AppIcon.appiconset (largest = 180x180 Icon-60@3x)
//    Upscale with Pillow to 192 and 512 (nearest-neighbour would pixelate; use LANCZOS).
const iconSrc = join(GAME, 'Other.xcassets', 'AppIcon.appiconset', 'Icon-60@3x.png');
if (existsSync(iconSrc)) {
  copy(iconSrc, join(ICONS, 'icon-180.png'));
  const py = `
from PIL import Image
im = Image.open(${JSON.stringify(iconSrc)}).convert('RGBA')
icon_dir = ${JSON.stringify(ICONS)}
# plain icons
for size in (192, 512):
    im.resize((size, size), Image.LANCZOS).save(icon_dir + f'/icon-{size}.png')
# maskable: content on solid background within 80% safe zone
canvas = Image.new('RGBA', (512, 512), (16, 31, 39, 255))
inner = im.resize((410, 410), Image.LANCZOS)
canvas.alpha_composite(inner, (51, 51))
canvas.save(icon_dir + '/icon-512-maskable.png')
`;
  writeFileSync('/tmp/opencode/_icons.py', py);
  execFileSync('python3', ['/tmp/opencode/_icons.py']);
  console.log('icons generated');
} else {
  console.warn('MISSING app icon source');
}

console.log(`done: ${copied} files copied`);
