import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { OBJExporter } from 'three/addons/exporters/OBJExporter.js';
import { OctahedralProjection, OctahedralSettings } from '../types/editor3d';

export interface BakedOctahedralAtlas {
  albedoCanvas: HTMLCanvasElement;
  normalCanvas: HTMLCanvasElement;
  albedoDataUrl: string;
  normalDataUrl: string;
  center: THREE.Vector3;
  radius: number;
  gridSize: number;
  tileSize: number;
  projection: OctahedralProjection;
}

/**
 * Decodes normalized octahedral grid UV [0..1]^2 into unit 3D view direction (from center to camera).
 */
export function decodeOctahedralDirection(
  u: number,
  v: number,
  projection: OctahedralProjection
): THREE.Vector3 {
  const ox = u * 2 - 1;
  const oy = v * 2 - 1;

  if (projection === 'hemi') {
    const x = (ox + oy) * 0.5;
    const z = (ox - oy) * 0.5;
    const y = Math.max(0, 1 - Math.abs(x) - Math.abs(z));
    return new THREE.Vector3(x, y, z).normalize();
  }

  let x = ox;
  let z = oy;
  const y = 1 - Math.abs(x) - Math.abs(z);
  if (y < 0) {
    const sx = x >= 0 ? 1 : -1;
    const sz = z >= 0 ? 1 : -1;
    const nx = (1 - Math.abs(z)) * sx;
    const nz = (1 - Math.abs(x)) * sz;
    x = nx;
    z = nz;
  }
  return new THREE.Vector3(x, y, z).normalize();
}

function readTargetToUprightCanvas(
  renderer: THREE.WebGLRenderer,
  target: THREE.WebGLRenderTarget,
  width: number,
  height: number
): HTMLCanvasElement {
  const raw = new Uint8Array(width * height * 4);
  renderer.readRenderTargetPixels(target, 0, 0, width, height, raw);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  const imgData = ctx.createImageData(width, height);

  const rowBytes = width * 4;
  for (let y = 0; y < height; y++) {
    const srcStart = (height - 1 - y) * rowBytes;
    imgData.data.set(raw.subarray(srcStart, srcStart + rowBytes), y * rowBytes);
  }
  ctx.putImageData(imgData, 0, 0);
  return canvas;
}

/**
 * Bakes an arbitrary Three.js low-poly model into an Octahedral Impostor Atlas
 * (Albedo+Alpha sprite sheet + Normal sprite sheet) using offscreen WebGL tiles.
 */
export function bakeOctahedralImpostor(
  renderer: THREE.WebGLRenderer,
  sourceGroup: THREE.Group,
  settings: OctahedralSettings
): BakedOctahedralAtlas {
  sourceGroup.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(sourceGroup);
  const sphere = new THREE.Sphere();
  if (box.isEmpty()) {
    sphere.set(new THREE.Vector3(0, 0.5, 0), 1);
  } else {
    box.getBoundingSphere(sphere);
  }

  const center = sphere.center.clone();
  const radius = Math.max(0.25, sphere.radius);
  const grid = settings.gridSize;
  const tile = settings.tileSize;
  const atlasDim = grid * tile;

  // Build isolated bake scene with balanced neutral lighting
  const bakeScene = new THREE.Scene();
  const cloned = sourceGroup.clone(true);
  bakeScene.add(cloned);

  const hemi = new THREE.HemisphereLight(0xf8fafc, 0x334155, 1.35);
  const key = new THREE.DirectionalLight(0xfff7ed, 1.2);
  key.position.set(3, 5, 4);
  const fill = new THREE.DirectionalLight(0xdbeafe, 0.55);
  fill.position.set(-4, 2, -3);
  bakeScene.add(hemi, key, fill);

  // Ortho camera spanning exact bounding sphere diameter so every direction fits identically
  const cam = new THREE.OrthographicCamera(-radius, radius, radius, -radius, 0.05, radius * 10);

  const albedoTarget = new THREE.WebGLRenderTarget(atlasDim, atlasDim, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    format: THREE.RGBAFormat,
    type: THREE.UnsignedByteType,
    depthBuffer: true,
    generateMipmaps: false,
  });

  const normalTarget = new THREE.WebGLRenderTarget(atlasDim, atlasDim, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    format: THREE.RGBAFormat,
    type: THREE.UnsignedByteType,
    depthBuffer: true,
    generateMipmaps: false,
  });

  const prevTarget = renderer.getRenderTarget();
  const prevAutoClear = renderer.autoClear;
  const prevScissorTest = renderer.getScissorTest();
  const prevClearColor = renderer.getClearColor(new THREE.Color());
  const prevClearAlpha = renderer.getClearAlpha();

  renderer.autoClear = false;
  renderer.setClearColor(0x000000, 0);

  // 1. Render Albedo + Alpha Atlas
  renderer.setRenderTarget(albedoTarget);
  renderer.setScissorTest(false);
  renderer.setViewport(0, 0, atlasDim, atlasDim);
  renderer.clear(true, true, true);
  renderer.setScissorTest(true);

  const camDist = radius * 3.0;

  for (let iy = 0; iy < grid; iy++) {
    const v = grid > 1 ? iy / (grid - 1) : 0.5;
    for (let ix = 0; ix < grid; ix++) {
      const u = grid > 1 ? ix / (grid - 1) : 0.5;
      const dir = decodeOctahedralDirection(u, v, settings.projection);

      cam.position.copy(center).addScaledVector(dir, camDist);
      if (Math.abs(dir.y) > 0.996) {
        cam.up.set(0, 0, -1);
      } else {
        cam.up.set(0, 1, 0);
      }
      cam.lookAt(center);
      cam.updateMatrixWorld(true);

      const vx = ix * tile;
      const vy = iy * tile;
      renderer.setViewport(vx, vy, tile, tile);
      renderer.setScissor(vx, vy, tile, tile);
      renderer.clear(true, true, true);
      renderer.render(bakeScene, cam);
    }
  }

  // 2. Render World-Space Normal Atlas (preserving material alpha cutout!)
  const normalOverrides: Array<{ mesh: THREE.Mesh; prev: THREE.Material | THREE.Material[] }> = [];
  const tempNormalMats: THREE.ShaderMaterial[] = [];

  const makeNormalMatFor = (srcMat: THREE.Material): THREE.ShaderMaterial => {
    const std = srcMat as THREE.MeshStandardMaterial;
    const hasAlphaMap = Boolean(std.map && (std.alphaTest ?? 0) > 0);
    const mat = new THREE.ShaderMaterial({
      side: srcMat.side,
      uniforms: {
        uMap: { value: std.map ?? null },
        uHasAlpha: { value: hasAlphaMap ? 1 : 0 },
        uAlphaTest: { value: std.alphaTest ?? 0.25 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vNormalW;
        varying vec2 vUv;
        void main() {
          vUv = uv;
          vNormalW = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap;
        uniform float uHasAlpha;
        uniform float uAlphaTest;
        varying vec3 vNormalW;
        varying vec2 vUv;
        void main() {
          if (uHasAlpha > 0.5 && texture2D(uMap, vUv).a < uAlphaTest) {
            discard;
          }
          vec3 n = normalize(vNormalW);
          if (!gl_FrontFacing) n = -n;
          gl_FragColor = vec4(n * 0.5 + 0.5, 1.0);
        }
      `,
    });
    tempNormalMats.push(mat);
    return mat;
  };

  cloned.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const mesh = obj as THREE.Mesh;
      normalOverrides.push({ mesh, prev: mesh.material });
      if (Array.isArray(mesh.material)) {
        mesh.material = mesh.material.map(makeNormalMatFor);
      } else {
        mesh.material = makeNormalMatFor(mesh.material);
      }
    }
  });

  renderer.setRenderTarget(normalTarget);
  renderer.setScissorTest(false);
  renderer.setViewport(0, 0, atlasDim, atlasDim);
  renderer.clear(true, true, true);
  renderer.setScissorTest(true);

  for (let iy = 0; iy < grid; iy++) {
    const v = grid > 1 ? iy / (grid - 1) : 0.5;
    for (let ix = 0; ix < grid; ix++) {
      const u = grid > 1 ? ix / (grid - 1) : 0.5;
      const dir = decodeOctahedralDirection(u, v, settings.projection);

      cam.position.copy(center).addScaledVector(dir, camDist);
      if (Math.abs(dir.y) > 0.996) {
        cam.up.set(0, 0, -1);
      } else {
        cam.up.set(0, 1, 0);
      }
      cam.lookAt(center);
      cam.updateMatrixWorld(true);

      const vx = ix * tile;
      const vy = iy * tile;
      renderer.setViewport(vx, vy, tile, tile);
      renderer.setScissor(vx, vy, tile, tile);
      renderer.clear(true, true, true);
      renderer.render(bakeScene, cam);
    }
  }

  // Restore original materials
  for (const item of normalOverrides) {
    item.mesh.material = item.prev;
  }
  tempNormalMats.forEach((m) => m.dispose());

  const albedoCanvas = readTargetToUprightCanvas(renderer, albedoTarget, atlasDim, atlasDim);
  const normalCanvas = readTargetToUprightCanvas(renderer, normalTarget, atlasDim, atlasDim);

  albedoTarget.dispose();
  normalTarget.dispose();

  // Restore renderer state
  renderer.setRenderTarget(prevTarget);
  renderer.setScissorTest(prevScissorTest);
  renderer.autoClear = prevAutoClear;
  renderer.setClearColor(prevClearColor, prevClearAlpha);
  const sz = renderer.getSize(new THREE.Vector2());
  renderer.setViewport(0, 0, sz.x, sz.y);

  return {
    albedoCanvas,
    normalCanvas,
    albedoDataUrl: albedoCanvas.toDataURL('image/png'),
    normalDataUrl: normalCanvas.toDataURL('image/png'),
    center,
    radius,
    gridSize: grid,
    tileSize: tile,
    projection: settings.projection,
  };
}

const IMPOSTOR_VERT = /* glsl */ `
  uniform float uRadius;
  varying vec2 vUv;
  varying vec3 vViewDirLocal;

  void main() {
    vUv = uv;

    // Camera position in object local space
    vec3 camLocal = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz;
    vec3 dir = normalize(camLocal);
    vViewDirLocal = dir;

    // Match the exact ortho bake camera basis (right, up, dir)
    vec3 refUp = abs(dir.y) > 0.996 ? vec3(0.0, 0.0, -1.0) : vec3(0.0, 1.0, 0.0);
    vec3 rightVec = normalize(cross(refUp, dir));
    vec3 upVec = cross(dir, rightVec);

    vec3 localPos = rightVec * (position.x * uRadius * 2.0) + upVec * (position.y * uRadius * 2.0);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(localPos, 1.0);
  }
`;

const IMPOSTOR_FRAG = /* glsl */ `
  precision highp float;

  uniform sampler2D uAlbedoAtlas;
  uniform sampler2D uNormalAtlas;
  uniform float uGridSize;
  uniform int uProjection; // 0: hemi, 1: full
  uniform float uSmoothBlend;
  uniform float uUseNormalLighting;
  uniform float uAlphaTest;

  varying vec2 vUv;
  varying vec3 vViewDirLocal;

  vec2 octEncode(vec3 d) {
    d = normalize(d);
    if (uProjection == 0) {
      d.y = max(0.0, d.y);
      vec2 p = d.xz / (abs(d.x) + abs(d.y) + abs(d.z));
      vec2 o = vec2(p.x + p.y, p.x - p.y);
      return clamp(o * 0.5 + 0.5, 0.0, 1.0);
    } else {
      vec3 ad = abs(d);
      vec2 p = d.xz / (ad.x + ad.y + ad.z);
      if (d.y < 0.0) {
        vec2 s = vec2(p.x >= 0.0 ? 1.0 : -1.0, p.y >= 0.0 ? 1.0 : -1.0);
        p = (1.0 - abs(p.yx)) * s;
      }
      return clamp(p * 0.5 + 0.5, 0.0, 1.0);
    }
  }

  vec4 sampleTile(sampler2D tex, vec2 tileCoord, vec2 localUv) {
    // Clamp slightly inward to avoid bleeding from neighbor tiles
    vec2 safeLocal = clamp(localUv, 0.005, 0.995);
    vec2 atlasUv = (tileCoord + safeLocal) / uGridSize;
    return texture2D(tex, atlasUv);
  }

  void main() {
    vec2 gridCoord = octEncode(vViewDirLocal) * (uGridSize - 1.0);
    vec2 baseCell = floor(gridCoord);
    vec2 frac = fract(gridCoord);

    vec4 col;
    vec4 normSample;

    if (uSmoothBlend < 0.5) {
      vec2 nearestCell = clamp(floor(gridCoord + 0.5), 0.0, uGridSize - 1.0);
      col = sampleTile(uAlbedoAtlas, nearestCell, vUv);
      normSample = sampleTile(uNormalAtlas, nearestCell, vUv);
    } else {
      vec2 c00 = clamp(baseCell, 0.0, uGridSize - 1.0);
      vec2 c10 = clamp(baseCell + vec2(1.0, 0.0), 0.0, uGridSize - 1.0);
      vec2 c01 = clamp(baseCell + vec2(0.0, 1.0), 0.0, uGridSize - 1.0);
      vec2 c11 = clamp(baseCell + vec2(1.0, 1.0), 0.0, uGridSize - 1.0);

      vec4 a00 = sampleTile(uAlbedoAtlas, c00, vUv);
      vec4 a10 = sampleTile(uAlbedoAtlas, c10, vUv);
      vec4 a01 = sampleTile(uAlbedoAtlas, c01, vUv);
      vec4 a11 = sampleTile(uAlbedoAtlas, c11, vUv);

      float w00 = (1.0 - frac.x) * (1.0 - frac.y);
      float w10 = frac.x * (1.0 - frac.y);
      float w01 = (1.0 - frac.x) * frac.y;
      float w11 = frac.x * frac.y;

      float alpha = a00.a * w00 + a10.a * w10 + a01.a * w01 + a11.a * w11;
      vec3 premul = a00.rgb * a00.a * w00 + a10.rgb * a10.a * w10 + a01.rgb * a01.a * w01 + a11.rgb * a11.a * w11;
      col = vec4(alpha > 0.001 ? premul / alpha : vec3(0.0), alpha);

      vec4 n00 = sampleTile(uNormalAtlas, c00, vUv);
      vec4 n10 = sampleTile(uNormalAtlas, c10, vUv);
      vec4 n01 = sampleTile(uNormalAtlas, c01, vUv);
      vec4 n11 = sampleTile(uNormalAtlas, c11, vUv);
      normSample = n00 * w00 + n10 * w10 + n01 * w01 + n11 * w11;
    }

    if (col.a < uAlphaTest) {
      discard;
    }

    vec3 outRgb = col.rgb;
    if (uUseNormalLighting > 0.5) {
      vec3 N = normalize(normSample.xyz * 2.0 - 1.0);
      vec3 keyDir = normalize(vec3(0.55, 0.75, 0.6));
      float ndotl = max(dot(N, keyDir), 0.0);
      float hemi = N.y * 0.5 + 0.5;
      outRgb *= (0.72 + 0.34 * ndotl + 0.12 * hemi);
    }

    gl_FragColor = vec4(outRgb, 1.0);
  }
`;

export function createOctahedralImpostorMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: IMPOSTOR_VERT,
    fragmentShader: IMPOSTOR_FRAG,
    side: THREE.DoubleSide,
    transparent: false,
    uniforms: {
      uAlbedoAtlas: { value: null },
      uNormalAtlas: { value: null },
      uRadius: { value: 1.0 },
      uGridSize: { value: 8.0 },
      uProjection: { value: 0 },
      uSmoothBlend: { value: 1.0 },
      uUseNormalLighting: { value: 1.0 },
      uAlphaTest: { value: 0.35 },
    },
  });
}

export function syncOctahedralImpostorUniforms(
  mat: THREE.ShaderMaterial,
  albedoTex: THREE.Texture | null,
  normalTex: THREE.Texture | null,
  atlas: BakedOctahedralAtlas | null,
  settings: OctahedralSettings
): void {
  mat.uniforms.uAlbedoAtlas.value = albedoTex;
  mat.uniforms.uNormalAtlas.value = normalTex;
  mat.uniforms.uRadius.value = atlas?.radius ?? 1.0;
  mat.uniforms.uGridSize.value = settings.gridSize;
  mat.uniforms.uProjection.value = settings.projection === 'hemi' ? 0 : 1;
  mat.uniforms.uSmoothBlend.value = settings.smoothBlend ? 1 : 0;
  mat.uniforms.uUseNormalLighting.value = settings.useNormalLighting ? 1 : 0;
  mat.uniforms.uAlphaTest.value = settings.alphaTest;
}

export async function exportLowPolyGroupToGlb(group: THREE.Group, filename: string, animations: THREE.AnimationClip[] = []): Promise<void> {
  const exporter = new GLTFExporter();
  const result = await exporter.parseAsync(group, { binary: true, embedImages: true, animations });
  const blob = new Blob([result as ArrayBuffer], { type: 'model/gltf-binary' });
  triggerBlobDownload(blob, filename);
}

export function exportLowPolyGroupToObj(group: THREE.Group, filename: string): void {
  const exporter = new OBJExporter();
  const objText = exporter.parse(group);
  const blob = new Blob([objText], { type: 'text/plain;charset=utf-8' });
  triggerBlobDownload(blob, filename);
}

export async function exportImpostorQuadToGlb(
  atlas: BakedOctahedralAtlas,
  filename: string
): Promise<void> {
  const tex = new THREE.CanvasTexture(atlas.albedoCanvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;

  // Center tile (grid/2, grid/2) as default static UV preview on a 2-triangle quad
  const geo = new THREE.PlaneGeometry(atlas.radius * 2, atlas.radius * 2);
  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    alphaTest: 0.35,
    side: THREE.DoubleSide,
    roughness: 0.75,
    metalness: 0.05,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'OctahedralImpostorQuad';
  mesh.position.copy(atlas.center);
  mesh.userData = {
    octahedralImpostor: {
      gridSize: atlas.gridSize,
      tileSize: atlas.tileSize,
      projection: atlas.projection,
      radius: atlas.radius,
    },
  };

  try {
    const exporter = new GLTFExporter();
    const result = await exporter.parseAsync(mesh, { binary: true, embedImages: true });
    const blob = new Blob([result as ArrayBuffer], { type: 'model/gltf-binary' });
    triggerBlobDownload(blob, filename);
  } finally {
    geo.dispose();
    mat.dispose();
    tex.dispose();
  }
}

export function exportCanvasPng(canvas: HTMLCanvasElement, filename: string): void {
  canvas.toBlob((blob) => {
    if (blob) triggerBlobDownload(blob, filename);
  }, 'image/png');
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
