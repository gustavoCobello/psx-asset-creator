import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { OBJExporter } from 'three/addons/exporters/OBJExporter.js';
import { PLYExporter } from 'three/addons/exporters/PLYExporter.js';
import { STLExporter } from 'three/addons/exporters/STLExporter.js';
import { USDZExporter } from 'three/addons/exporters/USDZExporter.js';
import {
  MetallicTintPreset,
  Slide,
} from '../types/studio';
import { buildDepthGeometry } from './depthGeometry';
import { evaluateMotionTransform } from './motionEngine';

export type Export3DFormat = 'glb' | 'gltf' | 'obj' | 'stl' | 'usdz' | 'ply';
export type Export3DTextureMode = 'baked' | 'clean';

export interface Export3DOptions {
  format: Export3DFormat;
  scope: 'current' | 'all';
  textureMode: Export3DTextureMode;
  includeAnimation: boolean;
  scaleFactor: number; // 1 = world units (~2.15m), 10 = dm/cm scale, 100 = mm (3D print)
  stlBinary: boolean;
}

export interface Export3DCompanionFile {
  blob: Blob;
  url: string;
  filename: string;
  label: string;
}

export interface Export3DResult {
  blob: Blob;
  url: string;
  filename: string;
  mimeType: string;
  vertexCount: number;
  triangleCount: number;
  companions?: Export3DCompanionFile[];
  note?: string;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function hexToRgb01(hex: string): [number, number, number] {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
}

function getMetallicTintRgb(preset: MetallicTintPreset, customHex: string): [number, number, number] {
  switch (preset) {
    case 'chrome':
      return [0.92, 0.94, 0.98];
    case 'gold':
      return [1.0, 0.81, 0.38];
    case 'copper':
      return [0.95, 0.56, 0.4];
    case 'obsidian':
      return [0.32, 0.35, 0.42];
    case 'iridescent':
      return [0.78, 0.88, 1.0];
    case 'custom':
      return hexToRgb01(customHex);
  }
}

function quantizeScalar(v: number, levels: number, softness: number): number {
  const scaled = clamp01(v) * levels;
  const base = Math.floor(scaled);
  const frac = scaled - base;
  const halfSoft = Math.max(0, Math.min(0.49, softness));
  const t = halfSoft < 1e-4 ? (frac >= 0.5 ? 1 : 0) : THREE.MathUtils.smoothstep(frac, 0.5 - halfSoft, 0.5 + halfSoft);
  return (base + t) / Math.max(1, levels - 1);
}

const BAYER_4X4 = [
  0, 8, 2, 10,
  12, 4, 14, 6,
  3, 11, 1, 9,
  15, 7, 13, 5,
];

function bayerThreshold(x: number, y: number, pattern: Slide['shaders']['dither']['pattern']): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  if (pattern === 'bayer2') {
    const idx = (iy & 1) * 2 + (ix & 1);
    return [0.125, 0.625, 0.875, 0.375][idx];
  }
  if (pattern === 'halftone') {
    const lx = ((x % 2) / 2) - 0.5;
    const ly = ((y % 2) / 2) - 0.5;
    return clamp01(Math.hypot(lx, ly) * 1.45);
  }
  if (pattern === 'scanline') {
    return clamp01((iy & 1) * 0.55 + (ix & 1) * 0.25 + 0.1);
  }
  const idx = (iy & 3) * 4 + (ix & 3);
  return (BAYER_4X4[idx] + 0.5) / 16;
}

/**
 * Generates an exportable Canvas containing the slide texture with optional
 * pixelation, color grading, posterization, dithering, and metallic tint baked in.
 */
function buildExportTextureCanvas(
  sourceCanvas: HTMLCanvasElement,
  slide: Slide,
  mode: Export3DTextureMode
): HTMLCanvasElement {
  const maxTex = 1024;
  const ratio = Math.min(1, maxTex / Math.max(1, sourceCanvas.width, sourceCanvas.height));
  const w = Math.max(16, Math.round(sourceCanvas.width * ratio));
  const h = Math.max(16, Math.round(sourceCanvas.height * ratio));

  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const ctx = out.getContext('2d', { willReadFrequently: true })!;

  const { depth, shaders } = slide;

  if (mode === 'baked' && shaders.pixelate.enabled) {
    const aspect = w / Math.max(1, h);
    const res = Math.max(12, Math.round(shaders.pixelate.resolution));
    const pw = aspect >= 1 ? res : Math.max(8, Math.round(res * aspect));
    const ph = aspect >= 1 ? Math.max(8, Math.round(res / aspect)) : res;

    const small = document.createElement('canvas');
    small.width = pw;
    small.height = ph;
    const sctx = small.getContext('2d')!;
    sctx.imageSmoothingEnabled = false;
    sctx.drawImage(sourceCanvas, 0, 0, pw, ph);

    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(small, 0, 0, w, h);
  } else {
    ctx.drawImage(sourceCanvas, 0, 0, w, h);
  }

  if (mode === 'clean') {
    return out;
  }

  const imgData = ctx.getImageData(0, 0, w, h);
  const data = imgData.data;

  const brightness = depth.brightness;
  const contrast = depth.contrast;
  const saturation = depth.saturation;

  const metalOn = shaders.metallic.enabled;
  const metalTint = getMetallicTintRgb(shaders.metallic.tintPreset, shaders.metallic.customTint);
  const metalAmt = shaders.metallic.intensity * shaders.metallic.metalness * 0.45;

  const postOn = shaders.posterize.enabled;
  const postLevels = Math.max(2, shaders.posterize.levels);
  const postSoft = shaders.posterize.edgeSoftness;
  const postSat = shaders.posterize.saturation;
  const postMode = shaders.posterize.paletteMode;
  const postShadow = hexToRgb01(shaders.posterize.shadowColor);
  const postMid = hexToRgb01(shaders.posterize.midColor);
  const postHi = hexToRgb01(shaders.posterize.highlightColor);

  const ditherOn = shaders.dither.enabled;
  const ditherPat = shaders.dither.pattern;
  const ditherScale = Math.max(1, shaders.dither.pixelScale);
  const ditherDepth = shaders.dither.colorDepth;
  const ditherInt = shaders.dither.intensity;
  const ditherDark = hexToRgb01(shaders.dither.darkColor);
  const ditherLight = hexToRgb01(shaders.dither.lightColor);

  const order = shaders.order.filter((k) => k !== 'pixelate');

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      const a = data[idx + 3];
      if (a === 0) continue;

      let r = data[idx] / 255;
      let g = data[idx + 1] / 255;
      let b = data[idx + 2] / 255;

      // Brightness / contrast / saturation
      r = ((r - 0.5) * contrast + 0.5) * brightness;
      g = ((g - 0.5) * contrast + 0.5) * brightness;
      b = ((b - 0.5) * contrast + 0.5) * brightness;
      r = clamp01(r);
      g = clamp01(g);
      b = clamp01(b);

      const l0 = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      r = clamp01(l0 + (r - l0) * saturation);
      g = clamp01(l0 + (g - l0) * saturation);
      b = clamp01(l0 + (b - l0) * saturation);

      for (const stage of order) {
        if (stage === 'metallic' && metalOn) {
          r = r * (1 - metalAmt) + (r * 0.45 + metalTint[0] * 0.55) * metalAmt;
          g = g * (1 - metalAmt) + (g * 0.45 + metalTint[1] * 0.55) * metalAmt;
          b = b * (1 - metalAmt) + (b * 0.45 + metalTint[2] * 0.55) * metalAmt;
        } else if (stage === 'posterize' && postOn) {
          const lp = 0.2126 * r + 0.7152 * g + 0.0722 * b;
          const sr = clamp01(lp + (r - lp) * postSat);
          const sg = clamp01(lp + (g - lp) * postSat);
          const sb = clamp01(lp + (b - lp) * postSat);
          if (postMode === 'original') {
            r = quantizeScalar(sr, postLevels, postSoft);
            g = quantizeScalar(sg, postLevels, postSoft);
            b = quantizeScalar(sb, postLevels, postSoft);
          } else {
            const ql = quantizeScalar(0.2126 * sr + 0.7152 * sg + 0.0722 * sb, postLevels, postSoft);
            if (postMode === 'duotone') {
              r = postShadow[0] + (postHi[0] - postShadow[0]) * ql;
              g = postShadow[1] + (postHi[1] - postShadow[1]) * ql;
              b = postShadow[2] + (postHi[2] - postShadow[2]) * ql;
            } else if (ql < 0.5) {
              const t = ql * 2;
              r = postShadow[0] + (postMid[0] - postShadow[0]) * t;
              g = postShadow[1] + (postMid[1] - postShadow[1]) * t;
              b = postShadow[2] + (postMid[2] - postShadow[2]) * t;
            } else {
              const t = (ql - 0.5) * 2;
              r = postMid[0] + (postHi[0] - postMid[0]) * t;
              g = postMid[1] + (postHi[1] - postMid[1]) * t;
              b = postMid[2] + (postHi[2] - postMid[2]) * t;
            }
          }
        } else if (stage === 'dither' && ditherOn) {
          const thresh = bayerThreshold(x / ditherScale, y / ditherScale, ditherPat);
          let dr = r;
          let dg = g;
          let db = b;
          if (ditherDepth === '1bit') {
            const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
            const bit = lum >= thresh ? 1 : 0;
            dr = ditherDark[0] + (ditherLight[0] - ditherDark[0]) * bit;
            dg = ditherDark[1] + (ditherLight[1] - ditherDark[1]) * bit;
            db = ditherDark[2] + (ditherLight[2] - ditherDark[2]) * bit;
          } else {
            const steps = ditherDepth === '4bit' ? 15 : ditherDepth === 'rgb' ? 5 : 3;
            const spread = 0.85 / steps;
            dr = Math.floor(clamp01(r + (thresh - 0.5) * spread) * (steps + 0.999)) / steps;
            dg = Math.floor(clamp01(g + (thresh - 0.5) * spread) * (steps + 0.999)) / steps;
            db = Math.floor(clamp01(b + (thresh - 0.5) * spread) * (steps + 0.999)) / steps;
          }
          r = r + (dr - r) * ditherInt;
          g = g + (dg - g) * ditherInt;
          b = b + (db - b) * ditherInt;
        }
      }

      data[idx] = Math.round(clamp01(r) * 255);
      data[idx + 1] = Math.round(clamp01(g) * 255);
      data[idx + 2] = Math.round(clamp01(b) * 255);
    }
  }

  ctx.putImageData(imgData, 0, 0);
  return out;
}

/**
 * Re-orders geometry indices into clean Front (group 0), Back (group 1), and Side (group 2)
 * material groups, applies back UV mirroring if `backMode === 'same'`, and writes `color`
 * vertex attributes when requested (used by PLY vertex-colored exports).
 */
function prepareExportGeometry(
  rawGeo: THREE.BufferGeometry,
  slide: Slide,
  texCanvas: HTMLCanvasElement,
  scaleFactor: number,
  includeVertexColors: boolean
): THREE.BufferGeometry {
  const geo = rawGeo.clone();
  if (scaleFactor !== 1) {
    geo.scale(scaleFactor, scaleFactor, scaleFactor);
  }

  const posAttr = geo.getAttribute('position') as THREE.BufferAttribute;
  const uvAttr = geo.getAttribute('uv') as THREE.BufferAttribute | undefined;
  const faceAttr = geo.getAttribute('aFaceType') as THREE.BufferAttribute | undefined;
  const indexAttr = geo.getIndex();

  const isCutout = slide.depth.mode === 'alpha_cards' || slide.depth.mode === 'crossed_planes';

  // Adjust back UVs if `backMode === 'same'`
  if (!isCutout && uvAttr && faceAttr && slide.depth.backMode === 'same') {
    for (let i = 0; i < posAttr.count; i++) {
      if (Math.abs(faceAttr.getX(i) - 1) < 0.25) {
        uvAttr.setX(i, 1 - uvAttr.getX(i));
      }
    }
    uvAttr.needsUpdate = true;
  }

  // Group triangles by faceType (0 = front, 1 = back, 2 = side) when solid geometry has front/back/side
  if (!isCutout && indexAttr && faceAttr) {
    const frontTris: number[] = [];
    const backTris: number[] = [];
    const sideTris: number[] = [];

    for (let i = 0; i < indexAttr.count; i += 3) {
      const a = indexAttr.getX(i);
      const b = indexAttr.getX(i + 1);
      const c = indexAttr.getX(i + 2);
      const ft = Math.round(faceAttr.getX(a));
      if (ft === 1) {
        backTris.push(a, b, c);
      } else if (ft === 2) {
        sideTris.push(a, b, c);
      } else {
        frontTris.push(a, b, c);
      }
    }

    const reordered = new Uint32Array(frontTris.length + backTris.length + sideTris.length);
    let offset = 0;
    geo.clearGroups();

    if (frontTris.length > 0) {
      reordered.set(frontTris, offset);
      geo.addGroup(offset, frontTris.length, 0);
      offset += frontTris.length;
    }
    if (backTris.length > 0) {
      reordered.set(backTris, offset);
      geo.addGroup(offset, backTris.length, 1);
      offset += backTris.length;
    }
    if (sideTris.length > 0) {
      reordered.set(sideTris, offset);
      geo.addGroup(offset, sideTris.length, 2);
    }

    geo.setIndex(new THREE.BufferAttribute(reordered, 1));
  }

  if (includeVertexColors && uvAttr) {
    const tCtx = texCanvas.getContext('2d', { willReadFrequently: true })!;
    const tw = texCanvas.width;
    const th = texCanvas.height;
    const pixels = tCtx.getImageData(0, 0, tw, th).data;
    const colors = new Float32Array(posAttr.count * 3);
    const tmpCol = new THREE.Color();
    const edgeSolid = new THREE.Color(slide.depth.edgeColor);
    const backSolid = new THREE.Color(slide.depth.backColor);

    for (let i = 0; i < posAttr.count; i++) {
      const ft = faceAttr ? Math.round(faceAttr.getX(i)) : 0;
      if (ft === 1 && slide.depth.backMode === 'solid') {
        colors[i * 3] = backSolid.r;
        colors[i * 3 + 1] = backSolid.g;
        colors[i * 3 + 2] = backSolid.b;
        continue;
      }
      if (ft === 2 && slide.depth.edgeMode === 'solid') {
        colors[i * 3] = edgeSolid.r;
        colors[i * 3 + 1] = edgeSolid.g;
        colors[i * 3 + 2] = edgeSolid.b;
        continue;
      }
      if (ft === 2 && slide.depth.edgeMode === 'metallic') {
        tmpCol.setRGB(0.84, 0.87, 0.91, THREE.SRGBColorSpace);
        colors[i * 3] = tmpCol.r;
        colors[i * 3 + 1] = tmpCol.g;
        colors[i * 3 + 2] = tmpCol.b;
        continue;
      }

      const u = clamp01(uvAttr.getX(i));
      const v = clamp01(uvAttr.getY(i));
      const px = Math.min(tw - 1, Math.max(0, Math.round(u * (tw - 1))));
      const py = Math.min(th - 1, Math.max(0, Math.round((1 - v) * (th - 1))));
      const pid = (py * tw + px) * 4;
      tmpCol.setRGB(pixels[pid] / 255, pixels[pid + 1] / 255, pixels[pid + 2] / 255, THREE.SRGBColorSpace);
      if (ft === 2) tmpCol.multiplyScalar(0.88);
      colors[i * 3] = tmpCol.r;
      colors[i * 3 + 1] = tmpCol.g;
      colors[i * 3 + 2] = tmpCol.b;
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  }

  // Remove custom shader attribute so exporters stay clean & standards-compliant
  geo.deleteAttribute('aFaceType');
  return geo;
}

function buildExportMaterials(
  slide: Slide,
  tex: THREE.CanvasTexture,
  isCutout: boolean,
  textureMode: Export3DTextureMode
): THREE.Material | THREE.Material[] {
  const metalOn = slide.shaders.metallic.enabled;
  const baseMetalness = metalOn ? slide.shaders.metallic.metalness : 0.08;
  const baseRoughness = metalOn ? slide.shaders.metallic.roughness : 0.45;
  const metalTint = metalOn
    ? new THREE.Color(...getMetallicTintRgb(slide.shaders.metallic.tintPreset, slide.shaders.metallic.customTint))
    : new THREE.Color(0xffffff);

  const frontMat = new THREE.MeshStandardMaterial({
    name: 'FrontMaterial',
    map: tex,
    color: textureMode === 'clean' && metalOn ? metalTint : new THREE.Color(0xffffff),
    metalness: baseMetalness,
    roughness: baseRoughness,
    side: isCutout ? THREE.DoubleSide : THREE.FrontSide,
    alphaTest: isCutout ? slide.depth.alphaThreshold : 0,
    transparent: false,
  });

  if (isCutout) {
    return frontMat;
  }

  const backMat =
    slide.depth.backMode === 'solid'
      ? new THREE.MeshStandardMaterial({
          name: 'BackMaterial',
          color: new THREE.Color(slide.depth.backColor),
          metalness: baseMetalness,
          roughness: baseRoughness,
        })
      : frontMat.clone();
  backMat.name = 'BackMaterial';

  const sideMat =
    slide.depth.edgeMode === 'solid'
      ? new THREE.MeshStandardMaterial({
          name: 'EdgeMaterial',
          color: new THREE.Color(slide.depth.edgeColor),
          metalness: metalOn ? baseMetalness : 0.12,
          roughness: baseRoughness,
        })
      : slide.depth.edgeMode === 'metallic'
        ? new THREE.MeshStandardMaterial({
            name: 'EdgeMaterial',
            color: new THREE.Color(0xd9dee8),
            metalness: 0.92,
            roughness: 0.2,
          })
        : new THREE.MeshStandardMaterial({
            name: 'EdgeMaterial',
            map: tex,
            color: new THREE.Color(0xe2e5ec),
            metalness: baseMetalness,
            roughness: baseRoughness,
          });

  return [frontMat, backMat, sideMat];
}

function buildSpinClipForMesh(
  meshName: string,
  slide: Slide,
  scaleFactor: number
): THREE.AnimationClip {
  const dur = Math.max(0.4, slide.motion.duration);
  const fps = 30;
  const steps = Math.max(12, Math.round(dur * fps));

  const times: number[] = [];
  const posValues: number[] = [];
  const quatValues: number[] = [];
  const scaleValues: number[] = [];

  const euler = new THREE.Euler(0, 0, 0, 'XYZ');
  const q = new THREE.Quaternion();
  const prevQ = new THREE.Quaternion();

  for (let i = 0; i <= steps; i++) {
    const norm = i / steps;
    const t = norm * dur;
    const tr = evaluateMotionTransform(slide.motion, norm, slide.transition, slide.depth.scale);

    times.push(t);
    posValues.push(0, tr.posY * scaleFactor, 0);

    euler.set(tr.rotX, tr.rotY, tr.rotZ, 'XYZ');
    q.setFromEuler(euler);
    if (i > 0 && q.dot(prevQ) < 0) {
      q.set(-q.x, -q.y, -q.z, -q.w);
    }
    prevQ.copy(q);
    quatValues.push(q.x, q.y, q.z, q.w);

    const s = tr.scaleMul;
    scaleValues.push(s, s, s);
  }

  const prefix = `${meshName}`;
  const tracks: THREE.KeyframeTrack[] = [
    new THREE.VectorKeyframeTrack(`${prefix}.position`, times, posValues),
    new THREE.QuaternionKeyframeTrack(`${prefix}.quaternion`, times, quatValues),
    new THREE.VectorKeyframeTrack(`${prefix}.scale`, times, scaleValues),
  ];

  return new THREE.AnimationClip(`PSXSpin_${meshName}`, dur, tracks);
}

function sanitizeFileSlug(name: string): string {
  const cleaned = name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'psx-asset-creator-model';
}

function countSceneStats(root: THREE.Object3D): { vertexCount: number; triangleCount: number } {
  let vertexCount = 0;
  let triangleCount = 0;
  root.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const geo = (obj as THREE.Mesh).geometry;
      const pos = geo.getAttribute('position');
      if (pos) vertexCount += pos.count;
      const idx = geo.getIndex();
      if (idx) triangleCount += Math.floor(idx.count / 3);
      else if (pos) triangleCount += Math.floor(pos.count / 3);
    }
  });
  return { vertexCount, triangleCount };
}

function buildObjMtlSidecar(baseSlug: string, slide: Slide): string {
  const metalOn = slide.shaders.metallic.enabled;
  const spec = metalOn ? '0.850 0.850 0.850' : '0.250 0.250 0.250';
  const edgeRgb = new THREE.Color(slide.depth.edgeColor);
  const backRgb = new THREE.Color(slide.depth.backColor);

  return [
    '# PSX ASSET CREATOR Material Library',
    `newmtl FrontMaterial`,
    `Ka 0.100 0.100 0.100`,
    `Kd 1.000 1.000 1.000`,
    `Ks ${spec}`,
    `Ns ${metalOn ? 120 : 40}`,
    `d 1.0`,
    `illum 2`,
    `map_Kd ${baseSlug}-texture.png`,
    ``,
    `newmtl BackMaterial`,
    `Ka 0.100 0.100 0.100`,
    `Kd ${slide.depth.backMode === 'solid' ? `${backRgb.r.toFixed(3)} ${backRgb.g.toFixed(3)} ${backRgb.b.toFixed(3)}` : '1.000 1.000 1.000'}`,
    `Ks ${spec}`,
    `Ns ${metalOn ? 120 : 40}`,
    `d 1.0`,
    `illum 2`,
    ...(slide.depth.backMode === 'solid' ? [] : [`map_Kd ${baseSlug}-texture.png`]),
    ``,
    `newmtl EdgeMaterial`,
    `Ka 0.100 0.100 0.100`,
    `Kd ${slide.depth.edgeMode === 'solid' ? `${edgeRgb.r.toFixed(3)} ${edgeRgb.g.toFixed(3)} ${edgeRgb.b.toFixed(3)}` : '0.850 0.870 0.910'}`,
    `Ks ${spec}`,
    `Ns 60`,
    `d 1.0`,
    `illum 2`,
    ...(slide.depth.edgeMode === 'mirror' ? [`map_Kd ${baseSlug}-texture.png`] : []),
    ``,
  ].join('\n');
}

function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Could not generate PNG texture for the 3D model.'));
    }, 'image/png');
  });
}

export async function run3DExport(
  slides: Slide[],
  activeSlideIndex: number,
  options: Export3DOptions
): Promise<Export3DResult> {
  const targetSlides =
    options.scope === 'current'
      ? [slides[Math.min(activeSlideIndex, Math.max(0, slides.length - 1))]].filter(Boolean)
      : slides;

  if (targetSlides.length === 0) {
    throw new Error('No slides available for 3D export.');
  }

  const rootScene = new THREE.Scene();
  rootScene.name = 'PSXScene';

  const disposableGeos: THREE.BufferGeometry[] = [];
  const disposableMats: THREE.Material[] = [];
  const disposableTexs: THREE.Texture[] = [];
  const animations: THREE.AnimationClip[] = [];
  const bakedCanvases: HTMLCanvasElement[] = [];

  const needsVertexColors = options.format === 'ply';
  const spacing = 2.65 * options.scaleFactor;
  const totalWidth = (targetSlides.length - 1) * spacing;

  try {
    targetSlides.forEach((slide, idx) => {
      const sourceCanvas = slide.media.frames[0].canvas;
      const texCanvas = buildExportTextureCanvas(sourceCanvas, slide, options.textureMode);
      bakedCanvases.push(texCanvas);

      const tex = new THREE.CanvasTexture(texCanvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      const isPixel = options.textureMode === 'baked' && slide.shaders.pixelate.enabled;
      tex.minFilter = isPixel ? THREE.NearestFilter : THREE.LinearMipmapLinearFilter;
      tex.magFilter = isPixel ? THREE.NearestFilter : THREE.LinearFilter;
      tex.needsUpdate = true;
      disposableTexs.push(tex);

      const rawGeo = buildDepthGeometry(sourceCanvas, slide.depth);
      const exportGeo = prepareExportGeometry(
        rawGeo,
        slide,
        texCanvas,
        options.scaleFactor,
        needsVertexColors
      );
      rawGeo.dispose();
      disposableGeos.push(exportGeo);

      const isCutout = slide.depth.mode === 'alpha_cards' || slide.depth.mode === 'crossed_planes';
      const materials = buildExportMaterials(slide, tex, isCutout, options.textureMode);
      if (Array.isArray(materials)) {
        disposableMats.push(...materials);
      } else {
        disposableMats.push(materials);
      }

      const meshName = `Slide_${idx + 1}`;
      const holder = new THREE.Group();
      holder.name = `Holder_${idx + 1}`;
      holder.position.set(idx * spacing - totalWidth * 0.5, 0, 0);

      if (options.format === 'obj' && Array.isArray(materials) && exportGeo.groups.length > 0 && exportGeo.index) {
        const fullIdx = exportGeo.index;
        for (const grp of exportGeo.groups) {
          const mat = materials[grp.materialIndex ?? 0] ?? materials[0];
          const subGeo = exportGeo.clone();
          subGeo.clearGroups();
          const slice = new Uint32Array(grp.count);
          for (let k = 0; k < grp.count; k++) {
            slice[k] = fullIdx.getX(grp.start + k);
          }
          subGeo.setIndex(new THREE.BufferAttribute(slice, 1));
          disposableGeos.push(subGeo);
          const partMesh = new THREE.Mesh(subGeo, mat);
          partMesh.name = `${meshName}_${mat.name || 'Part'}`;
          partMesh.scale.setScalar(slide.depth.scale);
          holder.add(partMesh);
        }
      } else {
        const mesh = new THREE.Mesh(exportGeo, materials);
        mesh.name = meshName;
        holder.add(mesh);
        if (!options.includeAnimation) {
          mesh.scale.setScalar(slide.depth.scale);
        } else {
          animations.push(buildSpinClipForMesh(meshName, slide, options.scaleFactor));
        }
      }

      rootScene.add(holder);
    });

    const unifiedAnimations: THREE.AnimationClip[] = [];
    if (options.includeAnimation && animations.length > 0) {
      const maxDur = animations.reduce((m, c) => Math.max(m, c.duration), 0.4);
      const mergedTracks = animations.flatMap((c) => c.tracks);
      unifiedAnimations.push(new THREE.AnimationClip('PSXSpin', maxDur, mergedTracks));
    }

    rootScene.updateMatrixWorld(true);
    const { vertexCount, triangleCount } = countSceneStats(rootScene);
    const baseSlug =
      targetSlides.length === 1
        ? sanitizeFileSlug(targetSlides[0].title)
        : `psx-asset-creator-scene-${targetSlides.length}-slides`;

    if (options.format === 'glb' || options.format === 'gltf') {
      const exporter = new GLTFExporter();
      const isBinary = options.format === 'glb';
      const result = await exporter.parseAsync(rootScene, {
        binary: isBinary,
        embedImages: true,
        animations: unifiedAnimations.length > 0 ? unifiedAnimations : undefined,
      });

      const blob = isBinary
        ? new Blob([result as ArrayBuffer], { type: 'model/gltf-binary' })
        : new Blob([JSON.stringify(result, null, 2)], { type: 'model/gltf+json' });

      return {
        blob,
        url: URL.createObjectURL(blob),
        filename: `${baseSlug}.${options.format}`,
        mimeType: isBinary ? 'model/gltf-binary' : 'model/gltf+json',
        vertexCount,
        triangleCount,
        note: options.includeAnimation
          ? 'Includes PBR texture, materials and keyframed spin animation.'
          : 'Includes 3D geometry, PBR texture and materials.',
      };
    }

    if (options.format === 'usdz') {
      const exporter = new USDZExporter();
      const bytes = await exporter.parseAsync(rootScene, {
        quickLookCompatible: true,
        maxTextureSize: 1024,
        animations: unifiedAnimations.length > 0 ? unifiedAnimations : undefined,
      });
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      const blob = new Blob([copy.buffer], { type: 'model/vnd.usdz+zip' });
      return {
        blob,
        url: URL.createObjectURL(blob),
        filename: `${baseSlug}.usdz`,
        mimeType: 'model/vnd.usdz+zip',
        vertexCount,
        triangleCount,
        note: 'Ready for Apple AR Quick Look on iPhone, iPad, macOS and visionOS.',
      };
    }

    if (options.format === 'stl') {
      const exporter = new STLExporter();
      const stlData = exporter.parse(rootScene, { binary: options.stlBinary });
      const blob =
        typeof stlData === 'string'
          ? new Blob([stlData], { type: 'model/stl' })
          : new Blob([stlData.buffer as ArrayBuffer], { type: 'model/stl' });

      const hasZeroThick = targetSlides.some(
        (s) => s.depth.mode === 'alpha_cards' || s.depth.mode === 'crossed_planes'
      );

      return {
        blob,
        url: URL.createObjectURL(blob),
        filename: `${baseSlug}.stl`,
        mimeType: 'model/stl',
        vertexCount,
        triangleCount,
        note: hasZeroThick
          ? 'Alpha cards and crossed planes have no thickness. For solid 3D prints, use 3D cutout, relief or card mode.'
          : `Triangle mesh (${options.stlBinary ? 'binary' : 'ASCII'}) ready for 3D slicers (Cura, PrusaSlicer, Bambu Studio).`,
      };
    }

    if (options.format === 'ply') {
      const exporter = new PLYExporter();
      const plyData = exporter.parse(rootScene, () => {}, { binary: true, littleEndian: true });
      if (!plyData) {
        throw new Error('Could not generate PLY file.');
      }
      const blob =
        typeof plyData === 'string'
          ? new Blob([plyData], { type: 'application/octet-stream' })
          : new Blob([plyData], { type: 'application/octet-stream' });

      return {
        blob,
        url: URL.createObjectURL(blob),
        filename: `${baseSlug}.ply`,
        mimeType: 'application/octet-stream',
        vertexCount,
        triangleCount,
        note: 'Binary PLY mesh with vertex colors, normals and UV coordinates.',
      };
    }

    // Wavefront OBJ (+ optional companion MTL & PNG texture)
    const objExporter = new OBJExporter();
    let objText = objExporter.parse(rootScene);
    objText = `mtllib ${baseSlug}.mtl\n` + objText;
    const objBlob = new Blob([objText], { type: 'text/plain;charset=utf-8' });

    const mtlText = buildObjMtlSidecar(baseSlug, targetSlides[0]);
    const mtlBlob = new Blob([mtlText], { type: 'text/plain;charset=utf-8' });
    const texBlob = await canvasToPngBlob(bakedCanvases[0]);

    return {
      blob: objBlob,
      url: URL.createObjectURL(objBlob),
      filename: `${baseSlug}.obj`,
      mimeType: 'text/plain',
      vertexCount,
      triangleCount,
      companions: [
        {
          blob: mtlBlob,
          url: URL.createObjectURL(mtlBlob),
          filename: `${baseSlug}.mtl`,
          label: 'Download .MTL',
        },
        {
          blob: texBlob,
          url: URL.createObjectURL(texBlob),
          filename: `${baseSlug}-texture.png`,
          label: 'Download .PNG texture',
        },
      ],
      note: 'To load textures in Blender or Maya, save the MTL and PNG files in the same folder as the OBJ.',
    };
  } finally {
    disposableGeos.forEach((g) => g.dispose());
    disposableMats.forEach((m) => m.dispose());
    disposableTexs.forEach((t) => t.dispose());
  }
}
