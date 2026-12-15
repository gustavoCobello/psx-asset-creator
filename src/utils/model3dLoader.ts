import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { PLYLoader } from 'three/addons/loaders/PLYLoader.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { createDefaultFaces, EditorPart, TextureAsset } from '../types/editor3d';

export interface Loaded3DModelResult {
  parts: EditorPart[];
  customGeometries: Map<string, THREE.BufferGeometry>;
  extractedTextures: TextureAsset[];
}

export function isSupported3DModelFile(fileName: string): boolean {
  return /\.(glb|gltf|obj|stl|ply|fbx)$/i.test(fileName);
}

function makeUniqueId(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 8)}_${Date.now().toString(36)}`;
}

function extractTextureAssetFromThreeTex(
  tex: THREE.Texture,
  fallbackName: string
): TextureAsset | null {
  const img = tex.image as
    | (HTMLImageElement & { naturalWidth?: number; naturalHeight?: number })
    | HTMLCanvasElement
    | ImageBitmap
    | undefined;
  if (!img) return null;

  const rawW =
    'naturalWidth' in img && img.naturalWidth
      ? img.naturalWidth
      : 'width' in img && typeof img.width === 'number'
        ? img.width
        : 0;
  const rawH =
    'naturalHeight' in img && img.naturalHeight
      ? img.naturalHeight
      : 'height' in img && typeof img.height === 'number'
        ? img.height
        : 0;
  if (rawW <= 0 || rawH <= 0) return null;

  const maxSide = 1024;
  const scale = Math.min(1, maxSide / Math.max(1, rawW, rawH));
  const w = Math.max(16, Math.round(rawW * scale));
  const h = Math.max(16, Math.round(rawH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  try {
    ctx.drawImage(img as CanvasImageSource, 0, 0, w, h);
  } catch {
    return null;
  }

  const data = ctx.getImageData(0, 0, w, h).data;
  let hasAlpha = false;
  for (let i = 3; i < data.length; i += 64) {
    if (data[i] < 245) {
      hasAlpha = true;
      break;
    }
  }

  return {
    id: makeUniqueId('tex3d'),
    name: tex.name?.trim() || fallbackName,
    canvas,
    dataUrl: canvas.toDataURL('image/png'),
    width: w,
    height: h,
    hasAlpha,
  };
}

function assignBoxProjectedUvs(geo: THREE.BufferGeometry): void {
  const pos = geo.getAttribute('position');
  if (!pos) return;
  if (!geo.getAttribute('normal')) {
    geo.computeVertexNormals();
  }
  const norm = geo.getAttribute('normal');
  geo.computeBoundingBox();
  const box = geo.boundingBox ?? new THREE.Box3();
  const size = box.getSize(new THREE.Vector3());
  const min = box.min;
  const sx = Math.max(0.001, size.x);
  const sy = Math.max(0.001, size.y);
  const sz = Math.max(0.001, size.z);

  const uvs = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const x = (pos.getX(i) - min.x) / sx;
    const y = (pos.getY(i) - min.y) / sy;
    const z = (pos.getZ(i) - min.z) / sz;

    const nx = norm ? Math.abs(norm.getX(i)) : 0;
    const ny = norm ? Math.abs(norm.getY(i)) : 0;
    const nz = norm ? Math.abs(norm.getZ(i)) : 1;

    if (nx >= ny && nx >= nz) {
      uvs[i * 2] = z;
      uvs[i * 2 + 1] = y;
    } else if (ny >= nx && ny >= nz) {
      uvs[i * 2] = x;
      uvs[i * 2 + 1] = z;
    } else {
      uvs[i * 2] = x;
      uvs[i * 2 + 1] = y;
    }
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
}

function extractSubGeometryForMaterial(
  nonIndexedGeo: THREE.BufferGeometry,
  ranges: Array<{ start: number; count: number }>
): THREE.BufferGeometry {
  const posAttr = nonIndexedGeo.getAttribute('position');
  const normAttr = nonIndexedGeo.getAttribute('normal');
  const uvAttr = nonIndexedGeo.getAttribute('uv');

  let totalVerts = 0;
  for (const r of ranges) {
    totalVerts += Math.max(0, Math.min(r.count, posAttr.count - r.start));
  }

  const outPos = new Float32Array(totalVerts * 3);
  const outNorm = normAttr ? new Float32Array(totalVerts * 3) : null;
  const outUv = uvAttr ? new Float32Array(totalVerts * 2) : null;

  let writeIdx = 0;
  for (const r of ranges) {
    const end = Math.min(posAttr.count, r.start + r.count);
    for (let i = r.start; i < end; i++) {
      outPos[writeIdx * 3] = posAttr.getX(i);
      outPos[writeIdx * 3 + 1] = posAttr.getY(i);
      outPos[writeIdx * 3 + 2] = posAttr.getZ(i);
      if (outNorm && normAttr) {
        outNorm[writeIdx * 3] = normAttr.getX(i);
        outNorm[writeIdx * 3 + 1] = normAttr.getY(i);
        outNorm[writeIdx * 3 + 2] = normAttr.getZ(i);
      }
      if (outUv && uvAttr) {
        outUv[writeIdx * 2] = uvAttr.getX(i);
        outUv[writeIdx * 2 + 1] = uvAttr.getY(i);
      }
      writeIdx++;
    }
  }

  const sub = new THREE.BufferGeometry();
  sub.setAttribute('position', new THREE.BufferAttribute(outPos, 3));
  if (outNorm) sub.setAttribute('normal', new THREE.BufferAttribute(outNorm, 3));
  if (outUv) sub.setAttribute('uv', new THREE.BufferAttribute(outUv, 2));
  return sub;
}

function flipInvertedWinding(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const nonIdx = geo.index ? geo.toNonIndexed() : geo.clone();
  const pos = nonIdx.getAttribute('position');
  const norm = nonIdx.getAttribute('normal');
  const uv = nonIdx.getAttribute('uv');
  for (let i = 0; i + 2 < pos.count; i += 3) {
    // Swap vertex i+1 and i+2
    for (const attr of [pos, norm]) {
      if (!attr) continue;
      const x1 = attr.getX(i + 1), y1 = attr.getY(i + 1), z1 = attr.getZ(i + 1);
      attr.setXYZ(i + 1, attr.getX(i + 2), attr.getY(i + 2), attr.getZ(i + 2));
      attr.setXYZ(i + 2, x1, y1, z1);
    }
    if (uv) {
      const u1 = uv.getX(i + 1), v1 = uv.getY(i + 1);
      uv.setXY(i + 1, uv.getX(i + 2), uv.getY(i + 2));
      uv.setXY(i + 2, u1, v1);
    }
  }
  return nonIdx;
}

function disposeObjectTree(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh) {
      mesh.geometry?.dispose();
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        if (!m) continue;
        const std = m as THREE.MeshStandardMaterial;
        std.map?.dispose();
        std.normalMap?.dispose();
        std.roughnessMap?.dispose();
        std.metalnessMap?.dispose();
        std.emissiveMap?.dispose();
        m.dispose();
      }
    }
  });
}

export async function load3DModelFile(file: File): Promise<Loaded3DModelResult> {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  const baseName = file.name.replace(/\.[^/.]+$/, '');
  const isGltf = ext === 'glb' || ext === 'gltf';

  let root: THREE.Object3D;

  if (isGltf) {
    const url = URL.createObjectURL(file);
    try {
      const gltf = await new GLTFLoader().loadAsync(url);
      root = gltf.scene;
    } finally {
      URL.revokeObjectURL(url);
    }
  } else if (ext === 'obj') {
    const text = await file.text();
    root = new OBJLoader().parse(text);
  } else if (ext === 'stl') {
    const buf = await file.arrayBuffer();
    const geo = new STLLoader().parse(buf);
    root = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0xcbd5e1 }));
  } else if (ext === 'ply') {
    const buf = await file.arrayBuffer();
    const geo = new PLYLoader().parse(buf);
    root = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0xcbd5e1 }));
  } else if (ext === 'fbx') {
    const buf = await file.arrayBuffer();
    root = new FBXLoader().parse(buf, '');
  } else {
    throw new Error(`Format .${ext} is unsupported. Use GLB, GLTF, OBJ, STL, PLY or FBX.`);
  }

  try {
    root.updateMatrixWorld(true);
    const fullBox = new THREE.Box3().setFromObject(root);
    if (fullBox.isEmpty()) {
      throw new Error(`Model "${file.name}" has no visible 3D meshes.`);
    }

    const fullSize = fullBox.getSize(new THREE.Vector3());
    const fullCenter = fullBox.getCenter(new THREE.Vector3());
    const scaleFactor = 1.9 / Math.max(fullSize.x, fullSize.y, fullSize.z, 0.001);

    const normMatrix = new THREE.Matrix4()
      .makeScale(scaleFactor, scaleFactor, scaleFactor)
      .multiply(new THREE.Matrix4().makeTranslation(-fullCenter.x, -fullBox.min.y, -fullCenter.z));

    const parts: EditorPart[] = [];
    const customGeometries = new Map<string, THREE.BufferGeometry>();
    const extractedTextures: TextureAsset[] = [];
    const seenTexUuids = new Map<string, TextureAsset>();

    let meshCounter = 0;

    root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh || !mesh.geometry) return;
      const pos = mesh.geometry.getAttribute('position');
      if (!pos || pos.count === 0) return;

      meshCounter++;
      const worldDet = mesh.matrixWorld.determinant();
      let bakedGeo = mesh.geometry.clone();
      bakedGeo.applyMatrix4(mesh.matrixWorld);
      bakedGeo.applyMatrix4(normMatrix);

      if (worldDet < 0) {
        const flipped = flipInvertedWinding(bakedGeo);
        bakedGeo.dispose();
        bakedGeo = flipped;
      }

      const rawMats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const hasMultiGroups = rawMats.length > 1 && bakedGeo.groups.length > 0;

      const slices: Array<{ geo: THREE.BufferGeometry; mat: THREE.Material | undefined; suffix: string }> = [];

      if (hasMultiGroups) {
        const nonIdx = bakedGeo.index ? bakedGeo.toNonIndexed() : bakedGeo.clone();
        const byMat = new Map<number, Array<{ start: number; count: number }>>();
        // Use original geometry groups BEFORE/ON non-indexed mapping: wait!
        // Note: Geometry.toNonIndexed() expands indexed groups into matching non-indexed ranges!
        for (const g of nonIdx.groups) {
          const arr = byMat.get(g.materialIndex ?? 0) ?? [];
          arr.push({ start: g.start, count: g.count });
          byMat.set(g.materialIndex ?? 0, arr);
        }
        for (const [matIdx, ranges] of byMat.entries()) {
          const sub = extractSubGeometryForMaterial(nonIdx, ranges);
          if (sub.getAttribute('position').count > 0) {
            slices.push({
              geo: sub,
              mat: rawMats[matIdx] ?? rawMats[0],
              suffix: byMat.size > 1 ? ` · Mat ${matIdx + 1}` : '',
            });
          } else {
            sub.dispose();
          }
        }
        nonIdx.dispose();
        bakedGeo.dispose();
      } else {
        slices.push({
          geo: bakedGeo,
          mat: rawMats[0],
          suffix: '',
        });
      }

      for (const slice of slices) {
        const subGeo = slice.geo;
        const stdMat = slice.mat as THREE.MeshStandardMaterial | undefined;
        const srcMap = stdMat?.map ?? null;

        let texAssetId: string | null = null;
        if (srcMap) {
          let asset = seenTexUuids.get(srcMap.uuid);
          if (!asset) {
            const extracted = extractTextureAssetFromThreeTex(
              srcMap,
              `${baseName}${slice.suffix || ` #${meshCounter}`}`
            );
            if (extracted) {
              asset = extracted;
              seenTexUuids.set(srcMap.uuid, asset);
              extractedTextures.push(asset);
            }
          }
          if (asset) texAssetId = asset.id;
        }

        // Ensure UV coordinates exist and align to CanvasTexture(flipY = true)
        if (!subGeo.getAttribute('uv')) {
          assignBoxProjectedUvs(subGeo);
        } else if (isGltf && (!srcMap || srcMap.flipY === false)) {
          const uvAttr = subGeo.getAttribute('uv');
          for (let i = 0; i < uvAttr.count; i++) {
            uvAttr.setY(i, 1 - uvAttr.getY(i));
          }
          uvAttr.needsUpdate = true;
        }

        if (!subGeo.getAttribute('normal')) {
          subGeo.computeVertexNormals();
        }

        subGeo.computeBoundingBox();
        const partBox = subGeo.boundingBox ?? new THREE.Box3();
        const partCenter = partBox.getCenter(new THREE.Vector3());
        subGeo.translate(-partCenter.x, -partCenter.y, -partCenter.z);
        subGeo.computeBoundingBox();
        subGeo.computeBoundingSphere();

        const triCount = subGeo.index
          ? Math.floor(subGeo.index.count / 3)
          : Math.floor(subGeo.getAttribute('position').count / 3);

        const customGeoId = makeUniqueId('geo');
        customGeometries.set(customGeoId, subGeo);

        const tintHex = stdMat?.color ? `#${stdMat.color.getHexString()}` : '#cbd5e1';
        const hasCutout = Boolean(
          stdMat && (stdMat.transparent || (stdMat.alphaTest && stdMat.alphaTest > 0.05))
        );

        const partNameBase = mesh.name?.trim() || `${baseName} ${meshCounter}`;
        parts.push({
          id: makeUniqueId('part3d'),
          name: `${partNameBase}${slice.suffix}`,
          shape: 'custom_mesh',
          customGeoId,
          customTriCount: triCount,
          position: [
            Number(partCenter.x.toFixed(3)),
            Number(partCenter.y.toFixed(3)),
            Number(partCenter.z.toFixed(3)),
          ],
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
          alphaCutout: hasCutout,
          faces: createDefaultFaces({
            front: {
              textureId: texAssetId,
              tint: texAssetId ? '#ffffff' : tintHex,
            },
          }),
        });
      }
    });

    if (parts.length === 0) {
      throw new Error(`No valid geometry found in "${file.name}".`);
    }

    return { parts, customGeometries, extractedTextures };
  } finally {
    disposeObjectTree(root);
  }
}
