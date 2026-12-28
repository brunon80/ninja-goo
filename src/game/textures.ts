// Image loading + SpriteKit color-blend emulation.
// SKColorBlendFactor = 1 means: result RGB = sprite color, result alpha = texture alpha.
// We bake that into a canvas once per (texture, color) pair and use it as a plain texture.

import * as THREE from 'three';

const imageCache = new Map<string, Promise<HTMLImageElement>>();

export function loadImage(url: string): Promise<HTMLImageElement> {
  let p = imageCache.get(url);
  if (!p) {
    p = new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error(`image load failed: ${url}`));
      img.src = url;
    });
    imageCache.set(url, p);
  }
  return p;
}

export function createTexture(img: HTMLImageElement): THREE.Texture {
  const tex = new THREE.Texture(img);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

function rgbToCss([r, g, b]: [number, number, number]): string {
  return `rgb(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)})`;
}

const tintCache = new Map<string, THREE.Texture>();

/** Bake a solid-color silhouette with the texture's alpha (colorBlendFactor=1). */
export function createTintedTexture(img: HTMLImageElement, color: [number, number, number]): THREE.Texture {
  const key = `${img.src}|${color.join(',')}`;
  const cached = tintCache.get(key);
  if (cached) return cached;

  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(img, 0, 0);
  ctx.globalCompositeOperation = 'source-in';
  ctx.fillStyle = rgbToCss(color);
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  tintCache.set(key, tex);
  return tex;
}

/** Solid-color silhouette of an atlas sub-rect (colorBlendFactor=1 on a tile). */
export function createTintedAtlasTexture(
  img: HTMLImageElement,
  color: [number, number, number],
  rect: { x: number; y: number; w: number; h: number },
): THREE.Texture {
  const key = `tint|${img.src}|${color.join(',')}|${rect.x},${rect.y},${rect.w},${rect.h}`;
  const cached = tintCache.get(key);
  if (cached) return cached;

  const canvas = document.createElement('canvas');
  canvas.width = rect.w;
  canvas.height = rect.h;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(img, rect.x, rect.y, rect.w, rect.h, 0, 0, rect.w, rect.h);
  ctx.globalCompositeOperation = 'source-in';
  ctx.fillStyle = rgbToCss(color);
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  tintCache.set(key, tex);
  return tex;
}

/** Sub-rect clone of an atlas texture (uv offset/repeat), top-left origin rect in image pixels. */
export function atlasTexture(
  base: THREE.Texture,
  imgW: number,
  imgH: number,
  rect: { x: number; y: number; w: number; h: number },
): THREE.Texture {
  const tex = base.clone();
  tex.needsUpdate = true;
  tex.repeat.set(rect.w / imgW, rect.h / imgH);
  tex.offset.set(rect.x / imgW, 1 - (rect.y + rect.h) / imgH);
  return tex;
}

/** Shared unit-quad geometry; per-mesh scale gives the size. */
export const unitPlane = new THREE.PlaneGeometry(1, 1);

export function makeSprite(
  texture: THREE.Texture,
  w: number,
  h: number,
  renderOrder: number,
  opacity = 1,
): THREE.Mesh {
  const mat = new THREE.MeshBasicMaterial({
    map: texture,
    transparent: true,
    opacity,
    depthTest: false,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(unitPlane, mat);
  mesh.scale.set(w, h, 1);
  mesh.renderOrder = renderOrder;
  return mesh;
}

export function setSpriteOpacity(mesh: THREE.Mesh, opacity: number): void {
  (mesh.material as THREE.MeshBasicMaterial).opacity = opacity;
  mesh.visible = opacity > 0.001;
}
