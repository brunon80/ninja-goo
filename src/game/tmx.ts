// TMX parser — replicates JSTileMap's loading semantics:
// - base64 + zlib layer data (little-endian uint32 GIDs)
// - tileset atlas layout: tilesPerRow = columns ?? floor(imageWidth / tilesetWidth)
// - orthogonal tile placement: center = (col*tileW_map + tilesetW/2, mapHpx - (row+1)*tileH_map + tilesetH/2)
// - object y-flip at parse time: y_scene = mapHpx - y_tiled - height
// - per-tile properties from <tile><properties>

import { unzipSync, unzlibSync } from 'fflate';

export interface TmxTileset {
  name: string;
  firstgid: number;
  tileWidth: number;
  tileHeight: number;
  columns: number | null;
  imageSource: string | null; // relative to the TMX location
  imageWidth: number;
  imageHeight: number;
  /** tiles per atlas row (floor(imageWidth / tileWidth) when columns absent) */
  tilesPerRow: number;
}

export interface TmxObject {
  name: string | null;
  x: number;
  y: number; // already y-flipped to scene coords (bottom-left origin)
  width: number;
  height: number;
}

export interface TmxLayer {
  name: string;
  cols: number;
  rows: number;
  gids: Uint32Array;
}

export interface TmxMap {
  width: number;      // in tiles
  height: number;     // in tiles
  tileWidth: number;  // map tile size (50)
  tileHeight: number;
  mapPixelWidth: number;
  mapPixelHeight: number;
  tilesets: TmxTileset[];
  layers: Map<string, TmxLayer>;
  objectGroups: Map<string, TmxObject[]>;
}

export type TileProps = Record<string, string>;

/** GID -> tileset lookup + tile properties (JSTileMap propertiesForGid). */
export class TmxIndex {
  private propsByGid = new Map<number, TileProps>();
  private tilesetsByGid: { firstgid: number; tileset: TmxTileset }[] = [];
  map: TmxMap;

  constructor(map: TmxMap, doc: Document) {
    this.map = map;
    const sorted = [...map.tilesets].sort((a, b) => b.firstgid - a.firstgid);
    this.tilesetsByGid = sorted.map((tileset) => ({ firstgid: tileset.firstgid, tileset }));

    for (const tsEl of Array.from(doc.querySelectorAll('tileset'))) {
      const firstgid = parseInt(tsEl.getAttribute('firstgid') ?? '1', 10);
      for (const tileEl of Array.from(tsEl.querySelectorAll(':scope > tile'))) {
        const props: TileProps = {};
        for (const pEl of Array.from(tileEl.querySelectorAll(':scope > properties > property'))) {
          props[pEl.getAttribute('name') ?? ''] = pEl.getAttribute('value') ?? '';
        }
        const id = parseInt(tileEl.getAttribute('id') ?? '0', 10);
        if (Object.keys(props).length > 0) {
          this.propsByGid.set(firstgid + id, props);
        }
      }
    }
  }

  tilesetForGid(gid: number): TmxTileset | null {
    for (const { firstgid, tileset } of this.tilesetsByGid) {
      if (gid >= firstgid) return tileset;
    }
    return null;
  }

  propertiesForGid(gid: number): TileProps | null {
    return this.propsByGid.get(gid) ?? null;
  }

  /** Atlas rect (in tileset-image pixels, top-left origin) for a GID. */
  atlasRect(gid: number): { x: number; y: number; w: number; h: number; tilesPerRow: number } | null {
    const ts = this.tilesetForGid(gid);
    if (!ts || !ts.imageSource) return null;
    const local = gid - ts.firstgid;
    const perRow = ts.tilesPerRow;
    const col = local % perRow;
    const row = Math.floor(local / perRow); // 0 = image top
    return { x: col * ts.tileWidth, y: row * ts.tileHeight, w: ts.tileWidth, h: ts.tileHeight, tilesPerRow: perRow };
  }

  /** Scene-space center of the tile at grid (col,row) — JSTileMap orthogonal formula. */
  tileCenter(gid: number, col: number, row: number): { x: number; y: number; w: number; h: number } {
    const ts = this.tilesetForGid(gid)!;
    return {
      x: col * this.map.tileWidth + ts.tileWidth / 2,
      y: this.map.mapPixelHeight - (row + 1) * this.map.tileHeight + ts.tileHeight / 2,
      w: ts.tileWidth,
      h: ts.tileHeight,
    };
  }
}

function decodeLayerData(dataEl: Element): Uint32Array {
  const encoding = dataEl.getAttribute('encoding');
  const compression = dataEl.getAttribute('compression');
  let bytes: Uint8Array;
  if (encoding === 'base64') {
    const b64 = (dataEl.textContent ?? '').replace(/\s+/g, '');
    const raw = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    if (compression === 'gzip') bytes = unzipSync(raw) as unknown as Uint8Array;
    else if (compression === 'zlib') bytes = unzlibSync(raw) as unknown as Uint8Array;
    else bytes = raw;
  } else {
    // CSV
    const nums = (dataEl.textContent ?? '').trim().split(/\s*,\s*/).map(Number);
    const out = new Uint32Array(nums.length);
    for (let i = 0; i < nums.length; i++) out[i] = nums[i] >>> 0;
    return out;
  }
  const count = Math.floor(bytes.length / 4);
  const gids = new Uint32Array(count);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  for (let i = 0; i < count; i++) gids[i] = view.getUint32(i * 4, true);
  return gids;
}

export async function loadTmx(url: string): Promise<{ map: TmxMap; index: TmxIndex }> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`tmx fetch failed: ${url}`);
  const text = await res.text();
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  const root = doc.querySelector('map');
  if (!root) throw new Error('invalid tmx: no <map> root');

  const map: TmxMap = {
    width: parseInt(root.getAttribute('width') ?? '0', 10),
    height: parseInt(root.getAttribute('height') ?? '0', 10),
    tileWidth: parseInt(root.getAttribute('tilewidth') ?? '32', 10),
    tileHeight: parseInt(root.getAttribute('tileheight') ?? '32', 10),
    mapPixelWidth: 0,
    mapPixelHeight: 0,
    tilesets: [],
    layers: new Map(),
    objectGroups: new Map(),
  };
  map.mapPixelWidth = map.width * map.tileWidth;
  map.mapPixelHeight = map.height * map.tileHeight;

  for (const tsEl of Array.from(doc.querySelectorAll('tileset'))) {
    const imgEl = tsEl.querySelector('image');
    const columnsAttr = tsEl.getAttribute('columns');
    const tileWidth = parseInt(tsEl.getAttribute('tilewidth') ?? '0', 10);
    const tileHeight = parseInt(tsEl.getAttribute('tileheight') ?? '0', 10);
    const imageWidth = imgEl ? parseInt(imgEl.getAttribute('width') ?? '0', 10) : 0;
    const imageHeight = imgEl ? parseInt(imgEl.getAttribute('height') ?? '0', 10) : 0;
    let tilesPerRow: number;
    if (columnsAttr) tilesPerRow = parseInt(columnsAttr, 10);
    else tilesPerRow = tileWidth > 0 ? Math.max(1, Math.floor(imageWidth / tileWidth)) : 1;
    map.tilesets.push({
      name: tsEl.getAttribute('name') ?? '',
      firstgid: parseInt(tsEl.getAttribute('firstgid') ?? '1', 10),
      tileWidth,
      tileHeight,
      columns: columnsAttr ? parseInt(columnsAttr, 10) : null,
      imageSource: imgEl?.getAttribute('source') ?? null,
      imageWidth,
      imageHeight,
      tilesPerRow,
    });
  }

  for (const layerEl of Array.from(doc.querySelectorAll('layer'))) {
    const dataEl = layerEl.querySelector('data');
    if (!dataEl) continue;
    map.layers.set(layerEl.getAttribute('name') ?? '', {
      name: layerEl.getAttribute('name') ?? '',
      cols: parseInt(layerEl.getAttribute('width') ?? '0', 10),
      rows: parseInt(layerEl.getAttribute('height') ?? '0', 10),
      gids: decodeLayerData(dataEl),
    });
  }

  for (const ogEl of Array.from(doc.querySelectorAll('objectgroup'))) {
    const objects: TmxObject[] = [];
    for (const oEl of Array.from(ogEl.querySelectorAll(':scope > object'))) {
      const x = parseFloat(oEl.getAttribute('x') ?? '0');
      const yTiled = parseFloat(oEl.getAttribute('y') ?? '0');
      const w = parseFloat(oEl.getAttribute('width') ?? '0');
      const h = parseFloat(oEl.getAttribute('height') ?? '0');
      // JSTileMap y-flip
      objects.push({
        name: oEl.getAttribute('name'),
        x,
        y: map.mapPixelHeight - yTiled - h,
        width: w,
        height: h,
      });
    }
    map.objectGroups.set(ogEl.getAttribute('name') ?? '', objects);
  }

  const index = new TmxIndex(map, doc);
  return { map, index };
}

/** Named-object lookup like JSTileMap groupNamed(...).objectNamed(...). */
export function findObject(map: TmxMap, group: string, name: string): TmxObject | undefined {
  return (map.objectGroups.get(group) ?? []).find((o) => o.name === name);
}
