import * as THREE from 'three';

/**
 * Real-time normal relief for the Editor 3D viewport.
 *
 * No normal-map image is created while editing: the normal is derived in the
 * fragment shader from the luminance of the albedo that is already on the
 * material. Normal-map images are only generated when a model is downloaded
 * (see `generateNormalMapCanvas` + `applyExportNormalMaps`).
 */

export interface NormalReliefSettings {
  enabled: boolean;
  defaultDepth: number; // 0..1
  depthById: Record<string, number>; // per texture material, 0..1
}

export function createDefaultNormalRelief(): NormalReliefSettings {
  return {
    enabled: true,
    defaultDepth: 0.45,
    depthById: {},
  };
}

export function resolveReliefDepth(settings: NormalReliefSettings, textureId: string | null): number {
  if (!settings.enabled || !textureId) return 0;
  const v = settings.depthById[textureId];
  return Math.max(0, Math.min(1, typeof v === 'number' ? v : settings.defaultDepth));
}

const RELIEF_COMMON = /* glsl */ `
uniform sampler2D uReliefMap;
uniform float uReliefDepth;
uniform float uReliefStrength;

float reliefLuminance(vec2 uv) {
  return dot(texture2D(uReliefMap, clamp(uv, 0.001, 0.999)).rgb, vec3(0.2126, 0.7152, 0.0722));
}

mat3 reliefTangentFrame(vec3 eyePos, vec3 surfNorm, vec2 uv) {
  vec3 q0 = dFdx(eyePos);
  vec3 q1 = dFdy(eyePos);
  vec2 st0 = dFdx(uv);
  vec2 st1 = dFdy(uv);
  vec3 N = surfNorm;
  vec3 q1perp = cross(q1, N);
  vec3 q0perp = cross(N, q0);
  vec3 T = q1perp * st0.x + q0perp * st1.x;
  vec3 B = q1perp * st0.y + q0perp * st1.y;
  float det = max(dot(T, T), dot(B, B));
  float scale = det == 0.0 ? 0.0 : inversesqrt(det);
  return mat3(T * scale, B * scale, N);
}
`;

const RELIEF_APPLY = /* glsl */ `
if (uReliefDepth > 0.001) {
  vec2 reliefDx = dFdx(vMapUv) * 2.0;
  vec2 reliefDy = dFdy(vMapUv) * 2.0;
  float reliefLL = reliefLuminance(vMapUv - reliefDx);
  float reliefLR = reliefLuminance(vMapUv + reliefDx);
  float reliefLD = reliefLuminance(vMapUv - reliefDy);
  float reliefLU = reliefLuminance(vMapUv + reliefDy);
  float reliefScale = uReliefDepth * uReliefStrength;
  vec3 reliefN = normalize(vec3(
    -(reliefLR - reliefLL) * reliefScale,
    -(reliefLU - reliefLD) * reliefScale,
    1.0
  ));
  mat3 reliefTbn = reliefTangentFrame(-vViewPosition, normal, vMapUv);
  normal = normalize(reliefTbn * reliefN);
}
`;

export interface RuntimeReliefHandles {
  depth: { value: number };
}

/**
 * Adds the shader relief to a textured material. The depth uniform can be
 * changed at any time without rebuilding meshes.
 */
export function attachRuntimeNormalRelief(
  material: THREE.MeshStandardMaterial,
  depth: number,
  textureId: string | null
): void {
  material.userData.textureId = textureId;
  if (!material.map || material.userData.reliefDepthUniform) return;

  const depthUniform = { value: depth };
  material.userData.reliefDepthUniform = depthUniform;

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uReliefMap = { value: material.map };
    shader.uniforms.uReliefDepth = depthUniform;
    shader.uniforms.uReliefStrength = { value: 14.0 };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${RELIEF_COMMON}`)
      .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>\n${RELIEF_APPLY}`);
  };
  material.needsUpdate = true;
}

/** Updates the depth uniforms of the live scene without rebuilding meshes. */
export function syncRuntimeNormalRelief(
  group: THREE.Object3D,
  settings: NormalReliefSettings
): void {
  group.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of mats) {
      const std = mat as THREE.MeshStandardMaterial;
      const depthUniform = std.userData?.reliefDepthUniform as { value: number } | undefined;
      if (!depthUniform) continue;
      const textureId = (std.userData?.textureId as string | null) ?? null;
      depthUniform.value = resolveReliefDepth(settings, textureId);
    }
  });
}

/**
 * Builds a tangent-space normal map (OpenGL / glTF convention) from the
 * luminance of a canvas. Called only at download time.
 */
export function generateNormalMapCanvas(
  source: HTMLCanvasElement,
  depth: number
): HTMLCanvasElement {
  const max = 1024;
  const ratio = Math.min(1, max / Math.max(1, source.width, source.height));
  const w = Math.max(2, Math.round(source.width * ratio));
  const h = Math.max(2, Math.round(source.height * ratio));

  const heightCanvas = document.createElement('canvas');
  heightCanvas.width = w;
  heightCanvas.height = h;
  const hctx = heightCanvas.getContext('2d', { willReadFrequently: true })!;
  hctx.drawImage(source, 0, 0, w, h);
  const src = hctx.getImageData(0, 0, w, h).data;

  const height = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const r = src[i * 4] / 255;
    const g = src[i * 4 + 1] / 255;
    const b = src[i * 4 + 2] / 255;
    height[i] = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }

  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const octx = out.getContext('2d')!;
  const img = octx.createImageData(w, h);
  const data = img.data;
  const strength = Math.max(0, Math.min(1, depth)) * 8;

  const at = (x: number, y: number): number => {
    const cx = x < 0 ? 0 : x >= w ? w - 1 : x;
    const cy = y < 0 ? 0 : y >= h ? h - 1 : y;
    return height[cy * w + cx];
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      // Sobel gradient of the height field
      const gx =
        at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1) -
        (at(x - 1, y - 1) + 2 * at(x - 1, y) + at(x - 1, y + 1));
      const gy =
        at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1) -
        (at(x - 1, y - 1) + 2 * at(x, y - 1) + at(x + 1, y - 1));

      let nx = -gx * strength;
      let ny = gy * strength;
      const len = Math.sqrt(nx * nx + ny * ny + 1) || 1;
      nx /= len;
      ny /= len;
      const nz = 1 / len;

      const i = (y * w + x) * 4;
      data[i] = Math.round((nx * 0.5 + 0.5) * 255);
      data[i + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      data[i + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      data[i + 3] = 255;
    }
  }

  octx.putImageData(img, 0, 0);
  return out;
}

/**
 * Attaches generated normal maps to every textured material in the group, for
 * export only. Returns the created textures (dispose them after the export).
 */
export function applyExportNormalMaps(
  group: THREE.Object3D,
  settings: NormalReliefSettings
): THREE.Texture[] {
  if (!settings.enabled) return [];

  const cache = new Map<string, THREE.CanvasTexture>();
  const created: THREE.CanvasTexture[] = [];

  group.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of mats) {
      const std = mat as THREE.MeshStandardMaterial;
      const textureId = std.userData?.textureId as string | undefined;
      if (!textureId) continue;
      const depth = resolveReliefDepth(settings, textureId);
      if (depth <= 0.001) continue;

      const image = std.map?.image;
      const cacheKey = `${textureId}:${depth.toFixed(3)}`;
      let normalTex = cache.get(cacheKey);
      if (!normalTex && image instanceof HTMLCanvasElement) {
        const normalCanvas = generateNormalMapCanvas(image, depth);
        normalTex = new THREE.CanvasTexture(normalCanvas);
        normalTex.colorSpace = THREE.NoColorSpace;
        normalTex.needsUpdate = true;
        cache.set(cacheKey, normalTex);
        created.push(normalTex);
      }
      if (!normalTex) continue;

      std.normalMap = normalTex;
      std.normalScale = new THREE.Vector2(1, 1);
      std.needsUpdate = true;
    }
  });

  return created;
}

export function clearExportNormalMaps(group: THREE.Object3D): void {
  group.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of mats) {
      const std = mat as THREE.MeshStandardMaterial;
      if (std.normalMap) {
        std.normalMap = null;
        std.needsUpdate = true;
      }
    }
  });
}
