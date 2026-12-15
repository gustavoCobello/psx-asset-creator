import * as THREE from 'three';
import {
  EditorPart,
  FaceCropMapping,
  FaceSlotId,
  PrimitiveShape,
} from '../types/editor3d';

const FACE_ORDER: FaceSlotId[] = ['front', 'back', 'right', 'left', 'top', 'bottom'];

/**
 * Transforms normalized local face UV (u, v) where u=0..1 left-to-right and v=0..1 bottom-to-top
 * into the selected crop box (x, y, w, h) where y=0 is top of source photo.
 */
export function transformFaceUv(u: number, v: number, crop: FaceCropMapping): [number, number] {
  let lu = crop.flipX ? 1 - u : u;
  let lv = v;

  if (crop.rotation === 90) {
    const nu = lv;
    const nv = 1 - lu;
    lu = nu;
    lv = nv;
  } else if (crop.rotation === 180) {
    lu = 1 - lu;
    lv = 1 - lv;
  } else if (crop.rotation === 270) {
    const nu = 1 - lv;
    const nv = lu;
    lu = nu;
    lv = nv;
  }

  // Convert top-left canvas coordinates (crop.x, crop.y, crop.w, crop.h) to WebGL UV (bottom-left origin)
  const outU = crop.x + lu * crop.w;
  const vBottom = 1 - (crop.y + crop.h);
  const outV = vBottom + lv * crop.h;
  return [outU, outV];
}

interface RawQuadData {
  positions: number[];
  uvs: number[];
  indices: number[];
  groups: Array<{ start: number; count: number; materialIndex: number }>;
}

function pushFaceQuad(
  data: RawQuadData,
  p0: [number, number, number], // bottom-left
  p1: [number, number, number], // bottom-right
  p2: [number, number, number], // top-right
  p3: [number, number, number], // top-left
  crop: FaceCropMapping,
  faceIdx: number,
  uvScale: [number, number] = [1, 1]
) {
  const baseV = data.positions.length / 3;
  const startIdx = data.indices.length;

  data.positions.push(...p0, ...p1, ...p2, ...p3);

  const [u0, v0] = transformFaceUv(0, 0, crop);
  const [u1, v1] = transformFaceUv(uvScale[0], 0, crop);
  const [u2, v2] = transformFaceUv(uvScale[0], uvScale[1], crop);
  const [u3, v3] = transformFaceUv(0, uvScale[1], crop);
  data.uvs.push(u0, v0, u1, v1, u2, v2, u3, v3);

  data.indices.push(baseV, baseV + 1, baseV + 2, baseV, baseV + 2, baseV + 3);
  data.groups.push({ start: startIdx, count: 6, materialIndex: faceIdx });
}

function pushFaceTri(
  data: RawQuadData,
  p0: [number, number, number],
  p1: [number, number, number],
  p2: [number, number, number],
  uv0: [number, number],
  uv1: [number, number],
  uv2: [number, number],
  crop: FaceCropMapping,
  faceIdx: number
) {
  const baseV = data.positions.length / 3;
  const startIdx = data.indices.length;

  data.positions.push(...p0, ...p1, ...p2);
  const [tu0, tv0] = transformFaceUv(uv0[0], uv0[1], crop);
  const [tu1, tv1] = transformFaceUv(uv1[0], uv1[1], crop);
  const [tu2, tv2] = transformFaceUv(uv2[0], uv2[1], crop);
  data.uvs.push(tu0, tv0, tu1, tv1, tu2, tv2);

  data.indices.push(baseV, baseV + 1, baseV + 2);
  data.groups.push({ start: startIdx, count: 3, materialIndex: faceIdx });
}

function buildBoxQuads(faces: EditorPart['faces']): RawQuadData {
  const data: RawQuadData = { positions: [], uvs: [], indices: [], groups: [] };
  const h = 0.5;
  // Front (+Z)
  pushFaceQuad(data, [-h, -h, h], [h, -h, h], [h, h, h], [-h, h, h], faces.front, 0);
  // Back (-Z)
  pushFaceQuad(data, [h, -h, -h], [-h, -h, -h], [-h, h, -h], [h, h, -h], faces.back, 1);
  // Right (+X)
  pushFaceQuad(data, [h, -h, h], [h, -h, -h], [h, h, -h], [h, h, h], faces.right, 2);
  // Left (-X)
  pushFaceQuad(data, [-h, -h, -h], [-h, -h, h], [-h, h, h], [-h, h, -h], faces.left, 3);
  // Top (+Y)
  pushFaceQuad(data, [-h, h, h], [h, h, h], [h, h, -h], [-h, h, -h], faces.top, 4);
  // Bottom (-Y)
  pushFaceQuad(data, [-h, -h, -h], [h, -h, -h], [h, -h, h], [-h, -h, h], faces.bottom, 5);
  return data;
}

function buildGableHouseQuads(faces: EditorPart['faces']): RawQuadData {
  const data: RawQuadData = { positions: [], uvs: [], indices: [], groups: [] };
  const w = 0.5;
  const yBot = -0.5;
  const yEave = 0.14;
  const yPeak = 0.5;

  // Front wall + gable triangle mapped cleanly inside front UV
  pushFaceQuad(data, [-w, yBot, w], [w, yBot, w], [w, yEave, w], [-w, yEave, w], faces.front, 0, [1, 0.64]);
  pushFaceTri(
    data,
    [-w, yEave, w],
    [w, yEave, w],
    [0, yPeak, w],
    [0, 0.64],
    [1, 0.64],
    [0.5, 1.0],
    faces.front,
    0
  );

  // Back wall + gable triangle
  pushFaceQuad(data, [w, yBot, -w], [-w, yBot, -w], [-w, yEave, -w], [w, yEave, -w], faces.back, 1, [1, 0.64]);
  pushFaceTri(
    data,
    [w, yEave, -w],
    [-w, yEave, -w],
    [0, yPeak, -w],
    [0, 0.64],
    [1, 0.64],
    [0.5, 1.0],
    faces.back,
    1
  );

  // Right & Left lower walls
  pushFaceQuad(data, [w, yBot, w], [w, yBot, -w], [w, yEave, -w], [w, yEave, w], faces.right, 2);
  pushFaceQuad(data, [-w, yBot, -w], [-w, yBot, w], [-w, yEave, w], [-w, yEave, -w], faces.left, 3);

  // Pitched Roof slopes (material slot 4 = top/roof)
  pushFaceQuad(data, [w, yEave, w], [w, yEave, -w], [0, yPeak, -w], [0, yPeak, w], faces.top, 4);
  pushFaceQuad(data, [-w, yEave, -w], [-w, yEave, w], [0, yPeak, w], [0, yPeak, -w], faces.top, 4);

  // Bottom
  pushFaceQuad(data, [-w, yBot, -w], [w, yBot, -w], [w, yBot, w], [-w, yBot, w], faces.bottom, 5);
  return data;
}

function buildSpireQuads(faces: EditorPart['faces']): RawQuadData {
  const data: RawQuadData = { positions: [], uvs: [], indices: [], groups: [] };
  const h = 0.5;
  const apex: [number, number, number] = [0, h, 0];

  // Front triangle
  pushFaceTri(data, [-h, -h, h], [h, -h, h], apex, [0, 0], [1, 0], [0.5, 1], faces.front, 0);
  // Right triangle
  pushFaceTri(data, [h, -h, h], [h, -h, -h], apex, [0, 0], [1, 0], [0.5, 1], faces.right, 2);
  // Back triangle
  pushFaceTri(data, [h, -h, -h], [-h, -h, -h], apex, [0, 0], [1, 0], [0.5, 1], faces.back, 1);
  // Left triangle
  pushFaceTri(data, [-h, -h, -h], [-h, -h, h], apex, [0, 0], [1, 0], [0.5, 1], faces.left, 3);
  // Bottom
  pushFaceQuad(data, [-h, -h, -h], [h, -h, -h], [h, -h, h], [-h, -h, h], faces.bottom, 5);
  return data;
}

// A closed mound with an uneven skirt, projected onto the snow crop from above.
const snowSides = 9;
function buildSnowMound(faces: EditorPart['faces'], seed: number): RawQuadData {
  const data: RawQuadData = { positions: [], uvs: [], indices: [], groups: [] };
  function vertex(x: number, y: number, z: number) {
    data.positions.push(x, y, z);
    data.uvs.push(...transformFaceUv(x + 0.5, z + 0.5, faces.front));
  }
  vertex(0.08 * Math.sin(seed), 0.5, 0.06 * Math.cos(seed));
  for (const rim of [false, true]) {
    for (let i = 0; i < snowSides; i++) {
      const angle = i * 2 * Math.PI / snowSides;
      const wave = Math.sin(3 * angle + seed) + 0.6 * Math.cos(5 * angle - seed);
      const radius = (rim ? 0.44 : 0.29) + 0.037 * wave;
      vertex(radius * Math.cos(angle), (rim ? -0.23 : 0.25) + wave * 0.095,
        radius * Math.sin(angle));
    }
  }
  const bottom = 1 + 2 * snowSides;
  vertex(0, -0.5, 0);
  for (let i = 0; i < snowSides; i++) {
    const a = i + 1, b = (i + 1) % snowSides + 1;
    const c = a + snowSides, d = b + snowSides;
    data.indices.push(0, b, a, a, b, c, b, d, c, bottom, c, d);
  }
  data.groups.push({ start: 0, count: data.indices.length, materialIndex: 0 });
  return data;
}

function buildCylinderQuads(faces: EditorPart['faces'], sides: 6 | 12, topRatio = 1): RawQuadData {
  const data: RawQuadData = { positions: [], uvs: [], indices: [], groups: [] };
  const offset = sides === 6 ? Math.PI / 6 : 0;
  const r = 0.5;
  const h = 0.5;

  for (let i = 0; i < sides; i++) {
    const a0 = (i / sides) * Math.PI * 2 - offset;
    const a1 = ((i + 1) / sides) * Math.PI * 2 - offset;
    const x0 = Math.cos(a0) * r;
    const z0 = Math.sin(a0) * r;
    const x1 = Math.cos(a1) * r;
    const z1 = Math.sin(a1) * r;

    const u0 = i / sides;
    const u1 = (i + 1) / sides;
    const crop = faces.front;
    const baseV = data.positions.length / 3;
    const startIdx = data.indices.length;

    // Winding CCW outward: (x1, -h, z1) -> (x0, -h, z0) -> (x0, h, z0) -> (x1, h, z1)
    data.positions.push(
      x1, -h, z1,
      x0, -h, z0,
      x0 * topRatio, h, z0 * topRatio,
      x1 * topRatio, h, z1 * topRatio
    );
    const [tu0, tv0] = transformFaceUv(u0, 0, crop);
    const [tu1, tv1] = transformFaceUv(u1, 0, crop);
    const [tu2, tv2] = transformFaceUv(u1, 1, crop);
    const [tu3, tv3] = transformFaceUv(u0, 1, crop);
    data.uvs.push(tu0, tv0, tu1, tv1, tu2, tv2, tu3, tv3);
    data.indices.push(baseV, baseV + 1, baseV + 2, baseV, baseV + 2, baseV + 3);
    data.groups.push({ start: startIdx, count: 6, materialIndex: 0 });
  }

  // Top & Bottom caps
  const topStart = data.indices.length;
  const topBase = data.positions.length / 3;
  const centerTopIdx = topBase;
  const [tcU, tcV] = transformFaceUv(0.5, 0.5, faces.top);
  data.positions.push(0, h, 0);
  data.uvs.push(tcU, tcV);
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2 - offset;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    data.positions.push(x * topRatio, h, z * topRatio);
    const [tu, tv] = transformFaceUv(0.5 + x, 0.5 - z, faces.top);
    data.uvs.push(tu, tv);
  }
  for (let i = 0; i < sides; i++) {
    const next = (i + 1) % sides;
    data.indices.push(centerTopIdx, centerTopIdx + 1 + next, centerTopIdx + 1 + i);
  }
  data.groups.push({ start: topStart, count: sides * 3, materialIndex: 4 });

  const botStart = data.indices.length;
  const botBase = data.positions.length / 3;
  const [bcU, bcV] = transformFaceUv(0.5, 0.5, faces.bottom);
  data.positions.push(0, -h, 0);
  data.uvs.push(bcU, bcV);
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2 - offset;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    data.positions.push(x, -h, z);
    const [tu, tv] = transformFaceUv(0.5 + x, 0.5 + z, faces.bottom);
    data.uvs.push(tu, tv);
  }
  for (let i = 0; i < sides; i++) {
    const next = (i + 1) % sides;
    data.indices.push(botBase, botBase + 1 + i, botBase + 1 + next);
  }
  data.groups.push({ start: botStart, count: sides * 3, materialIndex: 5 });

  return data;
}

function buildWedgeQuads(faces: EditorPart['faces']): RawQuadData {
  // Sloped shed roof / porch awning: high at Back (-Z), slopes down toward Front (+Z)
  const data: RawQuadData = { positions: [], uvs: [], indices: [], groups: [] };
  const h = 0.5;
  // Back vertical wall (-Z)
  pushFaceQuad(data, [h, -h, -h], [-h, -h, -h], [-h, h, -h], [h, h, -h], faces.back, 1);
  // Sloped Top surface (+Y/+Z) mapped to 'top'
  pushFaceQuad(data, [-h, -h, h], [h, -h, h], [h, h, -h], [-h, h, -h], faces.top, 4);
  // Right triangle (+X)
  pushFaceTri(data, [h, -h, h], [h, -h, -h], [h, h, -h], [0, 0], [1, 0], [1, 1], faces.right, 2);
  // Left triangle (-X)
  pushFaceTri(data, [-h, -h, -h], [-h, -h, h], [-h, h, -h], [0, 0], [1, 0], [0, 1], faces.left, 3);
  // Bottom (-Y)
  pushFaceQuad(data, [-h, -h, -h], [h, -h, -h], [h, -h, h], [-h, -h, h], faces.bottom, 5);
  return data;
}

function buildPlaneQuads(faces: EditorPart['faces']): RawQuadData {
  const data: RawQuadData = { positions: [], uvs: [], indices: [], groups: [] };
  const h = 0.5;
  pushFaceQuad(data, [-h, -h, 0], [h, -h, 0], [h, h, 0], [-h, h, 0], faces.front, 0);
  return data;
}

export function buildEditorPartGeometry(
  part: EditorPart,
  customGeo?: THREE.BufferGeometry
): THREE.BufferGeometry {
  if (part.shape === 'custom_mesh') {
    const srcGeo = customGeo;
    if (srcGeo) {
      const geo = srcGeo.clone();
      const uvAttr = geo.getAttribute('uv');
      if (uvAttr && uvAttr.itemSize >= 2) {
        const nextUvs = new Float32Array(uvAttr.count * 2);
        const crop = part.faces.front;
        for (let i = 0; i < uvAttr.count; i++) {
          const [tu, tv] = transformFaceUv(uvAttr.getX(i), uvAttr.getY(i), crop);
          nextUvs[i * 2] = tu;
          nextUvs[i * 2 + 1] = tv;
        }
        geo.setAttribute('uv', new THREE.BufferAttribute(nextUvs, 2));
      }
      geo.clearGroups();
      const count = geo.index ? geo.index.count : geo.getAttribute('position').count;
      geo.addGroup(0, count, 0);
      if (!geo.getAttribute('normal')) {
        geo.computeVertexNormals();
      }
      geo.computeBoundingBox();
      geo.computeBoundingSphere();
      return geo;
    }
  }

  let raw: RawQuadData;
  switch (part.shape) {
    case 'box':
    case 'custom_mesh':
      raw = buildBoxQuads(part.faces);
      break;
    case 'gable':
      raw = buildGableHouseQuads(part.faces);
      break;
    case 'spire':
      raw = buildSpireQuads(part.faces);
      break;
    case 'cylinder':
      raw = part.snowSeed !== undefined
        ? buildSnowMound(part.faces, part.snowSeed)
        : buildCylinderQuads(part.faces, part.radialSegments === 12 ? 12 : 6, part.cylinderTopRatio);
      break;
    case 'wedge':
      raw = buildWedgeQuads(part.faces);
      break;
    case 'plane':
      raw = buildPlaneQuads(part.faces);
      break;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(raw.positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(raw.uvs, 2));
  geo.setIndex(raw.indices);

  const sortedGroups = [...raw.groups];
  for (const g of sortedGroups) {
    geo.addGroup(g.start, g.count, g.materialIndex);
  }

  geo.computeVertexNormals();
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

export function getShapeTriangleCount(shape: PrimitiveShape): number {
  switch (shape) {
    case 'box':
      return 12;
    case 'gable':
      return 16;
    case 'spire':
      return 6;
    case 'cylinder':
      return 24;
    case 'wedge':
      return 8;
    case 'plane':
      return 2;
    case 'custom_mesh':
      return 0;
  }
}

export function getPartTriangleCount(part: EditorPart): number {
  if (part.shape === 'custom_mesh') {
    return part.customTriCount ?? 0;
  }
  if (part.shape === 'cylinder' && part.snowSeed !== undefined) return 4 * snowSides;
  if (part.shape === 'cylinder' && part.radialSegments === 12) return 48;
  return getShapeTriangleCount(part.shape);
}

export function getFaceSlotMaterialIndex(faceId: FaceSlotId): number {
  return FACE_ORDER.indexOf(faceId);
}
