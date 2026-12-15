import * as THREE from 'three';
import { DepthSettings } from '../types/studio';

/**
 * Generates a watertight 3D BufferGeometry from any image/PNG/GIF canvas.
 * - Supports arbitrary alpha cutouts (including islands and holes) via Marching-Squares triangulation.
 * - Supports rounded 3D Card mode for rectangular photos.
 * - Computes an interior Distance Field for smooth rounded bevels around any silhouette.
 * - Supports luminance + pillow relief displacement on front and back surfaces.
 * - Emits clean vertex attributes: position, uv, aFaceType (0 = front, 1 = back, 2 = side wall).
 */
function buildSubdividedCardPlane(
  worldW: number,
  worldH: number,
  segsX: number,
  segsY: number,
  bendAmp: number,
  angleY: number,
  tiltX: number,
  offsetZ: number,
  offsetY: number,
  pivotX: number,
  pivotY: number,
  keepCenterZero = false
): {
  positions: number[];
  normals: number[];
  uvs: number[];
  indices: number[];
} {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const cosY = Math.cos(angleY);
  const sinY = Math.sin(angleY);
  const cosX = Math.cos(tiltX);
  const sinX = Math.sin(tiltX);

  for (let iy = 0; iy <= segsY; iy++) {
    const v = iy / segsY;
    const ly = (v - (0.5 + pivotY)) * worldH;
    for (let ix = 0; ix <= segsX; ix++) {
      const u = ix / segsX;
      const lx = (u - (0.5 + pivotX)) * worldW;
      const nx = (u - (0.5 + pivotX)) * 2;
      const ny = (v - (0.5 + pivotY)) * 2;
      // In crossed_planes mode (keepCenterZero), curvature MUST be 0 at nx=0 so all planes intersect along the exact same trunk line.
      const lz = keepCenterZero
        ? offsetZ + bendAmp * (nx * nx * 0.75)
        : offsetZ + bendAmp * (1 - nx * nx * 0.65 - ny * ny * 0.35);

      // Apply local X tilt (e.g. horizontal canopy card) then Y rotation (crossed planes)
      const ty = ly * cosX - lz * sinX;
      const tz = ly * sinX + lz * cosX;

      const wx = lx * cosY + tz * sinY;
      const wy = ty + offsetY;
      const wz = -lx * sinY + tz * cosY;

      positions.push(wx, wy, wz);
      uvs.push(u, v);
    }
  }

  const stride = segsX + 1;
  for (let iy = 0; iy < segsY; iy++) {
    for (let ix = 0; ix < segsX; ix++) {
      const a = iy * stride + ix;
      const b = a + 1;
      const c = (iy + 1) * stride + ix;
      const d = c + 1;
      indices.push(a, b, d, a, d, c);
    }
  }

  const tempGeo = new THREE.BufferGeometry();
  tempGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  tempGeo.setIndex(indices);
  tempGeo.computeVertexNormals();
  const normAttr = tempGeo.getAttribute('normal') as THREE.BufferAttribute;
  const normals = Array.from(normAttr.array as Float32Array);
  tempGeo.dispose();

  return { positions, normals, uvs, indices };
}

function mergeCardParts(
  parts: Array<{ positions: number[]; normals: number[]; uvs: number[]; indices: number[] }>
): THREE.BufferGeometry {
  let totalVerts = 0;
  let totalIndices = 0;
  for (const p of parts) {
    totalVerts += p.positions.length / 3;
    totalIndices += p.indices.length;
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const faceTypes = new Float32Array(totalVerts);
  const indices = new Uint32Array(totalIndices);

  let vOffset = 0;
  let iOffset = 0;
  for (const p of parts) {
    positions.set(p.positions, vOffset * 3);
    normals.set(p.normals, vOffset * 3);
    uvs.set(p.uvs, vOffset * 2);
    const vCount = p.positions.length / 3;
    for (let k = 0; k < vCount; k++) {
      faceTypes[vOffset + k] = 0; // front/card face type
    }
    for (let k = 0; k < p.indices.length; k++) {
      indices[iOffset + k] = p.indices[k] + vOffset;
    }
    vOffset += vCount;
    iOffset += p.indices.length;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('aFaceType', new THREE.BufferAttribute(faceTypes, 1));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

export function buildDepthGeometry(canvas: HTMLCanvasElement, depth: DepthSettings): THREE.BufferGeometry {
  const aspect = canvas.width / Math.max(1, canvas.height);
  const maxDim = 2.15;
  const worldW = aspect >= 1 ? maxDim : maxDim * aspect;
  const worldH = aspect >= 1 ? maxDim / aspect : maxDim;

  const pivotX = depth.pivotX || 0;
  const pivotY = depth.pivotY || 0;

  if (depth.mode === 'alpha_cards') {
    const count = Math.max(1, Math.min(12, Math.round(depth.cardCount || 1)));
    const parts = [];
    for (let i = 0; i < count; i++) {
      const t = count === 1 ? 0 : (i / (count - 1)) - 0.5;
      const zOff = t * depth.thickness;
      parts.push(
        buildSubdividedCardPlane(worldW, worldH, 16, 16, depth.reliefStrength, 0, 0, zOff, 0, pivotX, pivotY)
      );
    }
    return mergeCardParts(parts);
  }

  if (depth.mode === 'crossed_planes') {
    const planes = Math.max(3, Math.min(12, Math.round(depth.crossPlanes || 4)));
    const parts = [];
    for (let i = 0; i < planes; i++) {
      const angleY = (i / planes) * Math.PI;
      parts.push(
        buildSubdividedCardPlane(
          worldW,
          worldH,
          16,
          16,
          depth.reliefStrength,
          angleY,
          0,
          0,
          0,
          pivotX,
          pivotY,
          true
        )
      );
    }
    if (depth.crossCanopy) {
      // Horizontal intersecting canopy card aligned to the same trunk pivot
      const canopySize = Math.min(worldW, worldH) * 0.92;
      parts.push(
        buildSubdividedCardPlane(
          canopySize,
          canopySize,
          12,
          12,
          depth.reliefStrength * 0.5,
          0,
          -Math.PI / 2,
          0,
          (0.08 - pivotY) * worldH,
          pivotX,
          0,
          true
        )
      );
    }
    return mergeCardParts(parts);
  }

  // Grid resolution: balanced for smooth curves + real-time slider updates (<8ms)
  const baseRes = depth.mode === 'relief' ? 112 : 96;
  const cols = aspect >= 1 ? baseRes : Math.max(24, Math.round(baseRes * aspect));
  const rows = aspect >= 1 ? Math.max(24, Math.round(baseRes / aspect)) : baseRes;

  const vw = cols + 1;
  const vh = rows + 1;

  // Downsample source canvas onto a (vw x vh) sampling buffer
  const sampleCanvas = document.createElement('canvas');
  sampleCanvas.width = vw;
  sampleCanvas.height = vh;
  const sCtx = sampleCanvas.getContext('2d', { willReadFrequently: true })!;
  sCtx.drawImage(canvas, 0, 0, vw, vh);
  const pixels = sCtx.getImageData(0, 0, vw, vh).data;

  // Build vertex scalar fields: alpha, luminance
  const alphaField = new Float32Array(vw * vh);
  const lumField = new Float32Array(vw * vh);
  const solidMask = new Uint8Array(vw * vh);

  const isCard = depth.mode === 'card';
  const thresh = isCard ? 0.5 : depth.alphaThreshold;

  for (let iy = 0; iy < vh; iy++) {
    for (let ix = 0; ix < vw; ix++) {
      const idx = iy * vw + ix;
      const pIdx = idx * 4;
      const r = pixels[pIdx] / 255;
      const g = pixels[pIdx + 1] / 255;
      const b = pixels[pIdx + 2] / 255;
      const a = pixels[pIdx + 3] / 255;

      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      lumField[idx] = lum;

      if (isCard) {
        // Signed distance to a rounded rectangle in normalized [0..1] space
        const u = ix / cols;
        const v = iy / rows;
        const cornerR = 0.065;
        const qx = Math.abs(u - 0.5) - (0.5 - cornerR);
        const qy = Math.abs(v - 0.5) - (0.5 - cornerR);
        const outDist = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - cornerR;
        // Convert SDF to smooth pseudo-alpha around 0.5 threshold
        const cardAlpha = THREE.MathUtils.clamp(0.5 - outDist * 28.0, 0, 1);
        alphaField[idx] = cardAlpha;
      } else {
        // Inset outer 1-pixel border slightly if opaque edge touches border so side walls always close cleanly
        const onOuterBorder = ix === 0 || ix === cols || iy === 0 || iy === rows;
        alphaField[idx] = onOuterBorder && a > thresh ? thresh * 0.45 : a;
      }

      solidMask[idx] = alphaField[idx] >= thresh ? 1 : 0;
    }
  }

  // If image was 100% transparent, create a small fallback quad mask so geometry isn't empty
  let anySolid = false;
  for (let i = 0; i < solidMask.length; i++) {
    if (solidMask[i]) {
      anySolid = true;
      break;
    }
  }
  if (!anySolid) {
    for (let iy = 1; iy < vh - 1; iy++) {
      for (let ix = 1; ix < vw - 1; ix++) {
        alphaField[iy * vw + ix] = 1;
        solidMask[iy * vw + ix] = 1;
      }
    }
  }

  // Fast 2-pass Chamfer Distance Transform (in grid units) from boundary to interior
  const distField = new Float32Array(vw * vh);
  const INF = 1e6;
  for (let i = 0; i < vw * vh; i++) {
    distField[i] = solidMask[i] ? INF : 0;
  }
  for (let iy = 0; iy < vh; iy++) {
    for (let ix = 0; ix < vw; ix++) {
      const idx = iy * vw + ix;
      let d = distField[idx];
      if (d === 0) continue;
      if (ix > 0) d = Math.min(d, distField[idx - 1] + 1.0);
      if (iy > 0) d = Math.min(d, distField[idx - vw] + 1.0);
      if (ix > 0 && iy > 0) d = Math.min(d, distField[idx - vw - 1] + 1.414);
      if (ix < vw - 1 && iy > 0) d = Math.min(d, distField[idx - vw + 1] + 1.414);
      distField[idx] = d;
    }
  }
  for (let iy = vh - 1; iy >= 0; iy--) {
    for (let ix = vw - 1; ix >= 0; ix--) {
      const idx = iy * vw + ix;
      let d = distField[idx];
      if (d === 0) continue;
      if (ix < vw - 1) d = Math.min(d, distField[idx + 1] + 1.0);
      if (iy < vh - 1) d = Math.min(d, distField[idx + vw] + 1.0);
      if (ix < vw - 1 && iy < vh - 1) d = Math.min(d, distField[idx + vw + 1] + 1.414);
      if (ix > 0 && iy < vh - 1) d = Math.min(d, distField[idx + vw - 1] + 1.414);
      distField[idx] = d;
    }
  }

  // Helper: evaluate smooth Z offset at continuous grid coordinates (gx, gy)
  const cellWorld = Math.max(worldW / cols, worldH / rows);
  const bevelGrid = Math.max(0.001, depth.bevel / cellWorld);
  const halfThick = depth.thickness * 0.5;
  const reliefAmp = depth.reliefStrength;

  function sampleField(field: Float32Array, gx: number, gy: number): number {
    const x0 = Math.max(0, Math.min(cols, Math.floor(gx)));
    const y0 = Math.max(0, Math.min(rows, Math.floor(gy)));
    const x1 = Math.min(cols, x0 + 1);
    const y1 = Math.min(rows, y0 + 1);
    const tx = gx - x0;
    const ty = gy - y0;
    const a = field[y0 * vw + x0];
    const b = field[y0 * vw + x1];
    const c = field[y1 * vw + x0];
    const d = field[y1 * vw + x1];
    return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
  }

  function computeZ(gx: number, gy: number): number {
    const dist = sampleField(distField, gx, gy);
    const lum = sampleField(lumField, gx, gy);

    // Bevel profile: quarter-ellipse falloff near silhouette boundary
    let bevelFactor = 1.0;
    if (depth.bevel > 0.002) {
      const t = THREE.MathUtils.clamp(dist / bevelGrid, 0, 1);
      bevelFactor = Math.sqrt(Math.max(0, 1 - (1 - t) * (1 - t)));
    }

    // Optional pillow + luminance relief in interior
    const interiorMask = THREE.MathUtils.smoothstep(dist, 0, Math.max(1.5, bevelGrid * 1.4));
    const relief =
      depth.mode === 'relief'
        ? (lum - 0.5) * reliefAmp * 1.6 * interiorMask + interiorMask * Math.abs(reliefAmp) * 0.35
        : (lum - 0.5) * reliefAmp * interiorMask;

    return Math.max(0.008, halfThick * bevelFactor + relief);
  }

  // Vertex caches for grid corners & horizontal/vertical edges so Marching Squares triangles share indices cleanly!
  // Point key: integer ID for (gx*2, gy*2) or edge key
  interface Pt2 {
    gx: number;
    gy: number;
    key: number;
  }

  const cornerPt = (ix: number, iy: number): Pt2 => ({
    gx: ix,
    gy: iy,
    key: iy * vw + ix,
  });

  const hEdgeCache = new Map<number, Pt2>();
  const vEdgeCache = new Map<number, Pt2>();

  function interpEdge(a0: number, a1: number): number {
    const denom = a1 - a0;
    if (Math.abs(denom) < 1e-5) return 0.5;
    return THREE.MathUtils.clamp((thresh - a0) / denom, 0.06, 0.94);
  }

  // Top/Bottom edge between (ix, iy) and (ix+1, iy)
  function getHEdge(ix: number, iy: number): Pt2 {
    const k = iy * vw + ix;
    let p = hEdgeCache.get(k);
    if (!p) {
      const t = interpEdge(alphaField[iy * vw + ix], alphaField[iy * vw + ix + 1]);
      p = { gx: ix + t, gy: iy, key: vw * vh + k };
      hEdgeCache.set(k, p);
    }
    return p;
  }

  // Left/Right edge between (ix, iy) and (ix, iy+1)
  function getVEdge(ix: number, iy: number): Pt2 {
    const k = iy * vw + ix;
    let p = vEdgeCache.get(k);
    if (!p) {
      const t = interpEdge(alphaField[iy * vw + ix], alphaField[(iy + 1) * vw + ix]);
      p = { gx: ix, gy: iy + t, key: vw * vh * 2 + k };
      vEdgeCache.set(k, p);
    }
    return p;
  }

  // Collect front/back triangles (via shared vertex indices) & boundary contour segments
  const frontPositions: number[] = [];
  const frontUvs: number[] = [];
  const frontIndices: number[] = [];
  const backIndices: number[] = [];
  const vertexMap = new Map<number, number>(); // Pt2.key -> local vertex index (shared topology for front & back)

  function getOrCreateFaceVertex(pt: Pt2): number {
    const existing = vertexMap.get(pt.key);
    if (existing !== undefined) return existing;

    const u = pt.gx / cols;
    const v = 1.0 - pt.gy / rows; // flip Y for standard UV
    const x = (u - (0.5 + pivotX)) * worldW;
    const y = (v - (0.5 + pivotY)) * worldH;
    const z = computeZ(pt.gx, pt.gy);

    const idx = frontPositions.length / 3;
    frontPositions.push(x, y, z);
    frontUvs.push(u, v);
    vertexMap.set(pt.key, idx);
    return idx;
  }

  function addPoly(pts: Pt2[]) {
    if (pts.length < 3) return;
    const idx0 = getOrCreateFaceVertex(pts[0]);
    for (let i = 1; i < pts.length - 1; i++) {
      const idx1 = getOrCreateFaceVertex(pts[i]);
      const idx2 = getOrCreateFaceVertex(pts[i + 1]);
      // Front face CCW (+Z)
      frontIndices.push(idx0, idx1, idx2);
      // Back face CCW (-Z, reversed winding)
      backIndices.push(idx0, idx2, idx1);
    }
  }

  // Boundary segments for side walls: [ptA, ptB] ordered so right-hand normal faces outward!
  const boundarySegments: Array<[Pt2, Pt2]> = [];

  for (let iy = 0; iy < rows; iy++) {
    for (let ix = 0; ix < cols; ix++) {
      // Corner indices in grid (y increases downward in image space, so iy is top, iy+1 is bottom)
      // In world space: top = +Y, bottom = -Y.
      // Let's keep consistent CCW order in world XY:
      // BL = (ix, iy+1), BR = (ix+1, iy+1), TR = (ix+1, iy), TL = (ix, iy)
      const tl = solidMask[iy * vw + ix];
      const tr = solidMask[iy * vw + ix + 1];
      const br = solidMask[(iy + 1) * vw + ix + 1];
      const bl = solidMask[(iy + 1) * vw + ix];

      const code = (tl << 3) | (tr << 2) | (br << 1) | bl;
      if (code === 0) continue;

      const pTL = cornerPt(ix, iy);
      const pTR = cornerPt(ix + 1, iy);
      const pBR = cornerPt(ix + 1, iy + 1);
      const pBL = cornerPt(ix, iy + 1);

      if (code === 15) {
        // Full quad CCW in world XY: BL -> BR -> TR -> TL
        addPoly([pBL, pBR, pTR, pTL]);
        continue;
      }

      const eTop = () => getHEdge(ix, iy);
      const eBottom = () => getHEdge(ix, iy + 1);
      const eLeft = () => getVEdge(ix, iy);
      const eRight = () => getVEdge(ix + 1, iy);

      // Standard Marching Squares 16-case triangulation + outward contour segments
      // Outward contour segment [A, B]: looking from +Z, solid is on the LEFT of A->B.
      switch (code) {
        case 1: // BL
          addPoly([pBL, eBottom(), eLeft()]);
          boundarySegments.push([eBottom(), eLeft()]);
          break;
        case 2: // BR
          addPoly([eBottom(), pBR, eRight()]);
          boundarySegments.push([eRight(), eBottom()]);
          break;
        case 3: // BL + BR
          addPoly([pBL, pBR, eRight(), eLeft()]);
          boundarySegments.push([eRight(), eLeft()]);
          break;
        case 4: // TR
          addPoly([eTop(), eRight(), pTR]);
          boundarySegments.push([eTop(), eRight()]);
          break;
        case 5: // TR + BL (saddle)
          addPoly([pBL, eBottom(), eLeft()]);
          addPoly([eTop(), eRight(), pTR]);
          boundarySegments.push([eBottom(), eLeft()], [eTop(), eRight()]);
          break;
        case 6: // TR + BR
          addPoly([eBottom(), pBR, pTR, eTop()]);
          boundarySegments.push([eTop(), eBottom()]);
          break;
        case 7: // TR + BR + BL
          addPoly([pBL, pBR, pTR, eTop(), eLeft()]);
          boundarySegments.push([eTop(), eLeft()]);
          break;
        case 8: // TL
          addPoly([eLeft(), eTop(), pTL]);
          boundarySegments.push([eLeft(), eTop()]);
          break;
        case 9: // TL + BL
          addPoly([pBL, eBottom(), eTop(), pTL]);
          boundarySegments.push([eBottom(), eTop()]);
          break;
        case 10: // TL + BR (saddle)
          addPoly([eLeft(), eTop(), pTL]);
          addPoly([eBottom(), pBR, eRight()]);
          boundarySegments.push([eLeft(), eTop()], [eRight(), eBottom()]);
          break;
        case 11: // TL + BL + BR
          addPoly([pBL, pBR, eRight(), eTop(), pTL]);
          boundarySegments.push([eRight(), eTop()]);
          break;
        case 12: // TL + TR
          addPoly([eLeft(), eRight(), pTR, pTL]);
          boundarySegments.push([eLeft(), eRight()]);
          break;
        case 13: // TL + TR + BL
          addPoly([pBL, eBottom(), eRight(), pTR, pTL]);
          boundarySegments.push([eBottom(), eRight()]);
          break;
        case 14: // TL + TR + BR
          addPoly([eLeft(), eBottom(), pBR, pTR, pTL]);
          boundarySegments.push([eLeft(), eBottom()]);
          break;
      }
    }
  }

  // Assemble non-indexed or cleanly grouped BufferGeometry with smooth front/back normals & crisp side normals
  // Using separate vertex blocks for Front (faceType 0), Back (faceType 1), and Side Walls (faceType 2)
  // gives razor-sharp crease lighting on side walls and silky smooth speculars on front/back!
  const vCountFront = frontPositions.length / 3;
  const sideQuadCount = boundarySegments.length;

  const totalVertices = vCountFront * 2 + sideQuadCount * 4;
  const positions = new Float32Array(totalVertices * 3);
  const normals = new Float32Array(totalVertices * 3);
  const uvs = new Float32Array(totalVertices * 2);
  const faceTypes = new Float32Array(totalVertices);
  const indices: number[] = [];

  // 1. Copy Front vertices [0 .. vCountFront - 1]
  for (let i = 0; i < vCountFront; i++) {
    positions[i * 3] = frontPositions[i * 3];
    positions[i * 3 + 1] = frontPositions[i * 3 + 1];
    positions[i * 3 + 2] = frontPositions[i * 3 + 2];
    uvs[i * 2] = frontUvs[i * 2];
    uvs[i * 2 + 1] = frontUvs[i * 2 + 1];
    faceTypes[i] = 0;
  }

  // 2. Copy Back vertices [vCountFront .. 2*vCountFront - 1] (z negated)
  for (let i = 0; i < vCountFront; i++) {
    const bIdx = vCountFront + i;
    positions[bIdx * 3] = frontPositions[i * 3];
    positions[bIdx * 3 + 1] = frontPositions[i * 3 + 1];
    positions[bIdx * 3 + 2] = -frontPositions[i * 3 + 2];
    uvs[bIdx * 2] = frontUvs[i * 2];
    uvs[bIdx * 2 + 1] = frontUvs[i * 2 + 1];
    faceTypes[bIdx] = 1;
  }

  // Compute smooth normals for front and back separately
  const frontTempGeo = new THREE.BufferGeometry();
  frontTempGeo.setAttribute('position', new THREE.BufferAttribute(positions.subarray(0, vCountFront * 3), 3));
  frontTempGeo.setIndex(frontIndices);
  frontTempGeo.computeVertexNormals();
  const frontNormAttr = frontTempGeo.getAttribute('normal') as THREE.BufferAttribute;
  for (let i = 0; i < vCountFront; i++) {
    const nx = frontNormAttr.getX(i);
    const ny = frontNormAttr.getY(i);
    const nz = frontNormAttr.getZ(i);
    normals[i * 3] = nx;
    normals[i * 3 + 1] = ny;
    normals[i * 3 + 2] = nz;
    // Back normals mirror Z
    const bIdx = vCountFront + i;
    normals[bIdx * 3] = nx;
    normals[bIdx * 3 + 1] = ny;
    normals[bIdx * 3 + 2] = -nz;
  }
  frontTempGeo.dispose();

  for (let i = 0; i < frontIndices.length; i++) {
    indices.push(frontIndices[i]);
  }
  for (let i = 0; i < backIndices.length; i++) {
    indices.push(vCountFront + backIndices[i]);
  }

  // 3. Emit Side Wall Quads [2*vCountFront .. totalVertices - 1]
  let sideOffset = vCountFront * 2;
  for (const [ptA, ptB] of boundarySegments) {
    const idxA = vertexMap.get(ptA.key);
    const idxB = vertexMap.get(ptB.key);
    if (idxA === undefined || idxB === undefined) continue;

    const ax = frontPositions[idxA * 3];
    const ay = frontPositions[idxA * 3 + 1];
    const az = frontPositions[idxA * 3 + 2];

    const bx = frontPositions[idxB * 3];
    const by = frontPositions[idxB * 3 + 1];
    const bz = frontPositions[idxB * 3 + 2];

    // Outward 2D normal (tangent = B - A, outward = (ty, -tx))
    const tx = bx - ax;
    const ty = by - ay;
    const len = Math.hypot(tx, ty) || 1;
    const nx = ty / len;
    const ny = -tx / len;

    const uA = frontUvs[idxA * 2];
    const vA = frontUvs[idxA * 2 + 1];
    const uB = frontUvs[idxB * 2];
    const vB = frontUvs[idxB * 2 + 1];

    // Nudge side UVs slightly inward toward solid interior so edge sampling never picks transparent border pixels
    const suA = THREE.MathUtils.clamp(uA - nx * 0.008, 0.002, 0.998);
    const svA = THREE.MathUtils.clamp(vA - ny * 0.008, 0.002, 0.998);
    const suB = THREE.MathUtils.clamp(uB - nx * 0.008, 0.002, 0.998);
    const svB = THREE.MathUtils.clamp(vB - ny * 0.008, 0.002, 0.998);

    const v0 = sideOffset; // front A
    const v1 = sideOffset + 1; // back A
    const v2 = sideOffset + 2; // back B
    const v3 = sideOffset + 3; // front B

    positions[v0 * 3] = ax; positions[v0 * 3 + 1] = ay; positions[v0 * 3 + 2] = az;
    positions[v1 * 3] = ax; positions[v1 * 3 + 1] = ay; positions[v1 * 3 + 2] = -az;
    positions[v2 * 3] = bx; positions[v2 * 3 + 1] = by; positions[v2 * 3 + 2] = -bz;
    positions[v3 * 3] = bx; positions[v3 * 3 + 1] = by; positions[v3 * 3 + 2] = bz;

    for (const vi of [v0, v1, v2, v3]) {
      normals[vi * 3] = nx;
      normals[vi * 3 + 1] = ny;
      normals[vi * 3 + 2] = 0;
      faceTypes[vi] = 2;
    }

    uvs[v0 * 2] = suA; uvs[v0 * 2 + 1] = svA;
    uvs[v1 * 2] = suA; uvs[v1 * 2 + 1] = svA;
    uvs[v2 * 2] = suB; uvs[v2 * 2 + 1] = svB;
    uvs[v3 * 2] = suB; uvs[v3 * 2 + 1] = svB;

    // Winding: frontA -> backA -> backB, frontA -> backB -> frontB (faces outward along (nx, ny, 0))
    indices.push(v0, v1, v2, v0, v2, v3);
    sideOffset += 4;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('aFaceType', new THREE.BufferAttribute(faceTypes, 1));
  geo.setIndex(indices);
  geo.computeBoundingBox();
  geo.computeBoundingSphere();

  return geo;
}

export function detectAlphaPivot(
  canvas: HTMLCanvasElement,
  threshold: number,
  mode: 'mass' | 'trunk'
): { pivotX: number; pivotY: number } {
  const maxS = 160;
  const ratio = Math.min(maxS / Math.max(1, canvas.width), maxS / Math.max(1, canvas.height), 1);
  const w = Math.max(8, Math.round(canvas.width * ratio));
  const h = Math.max(8, Math.round(canvas.height * ratio));
  const tmp = document.createElement('canvas');
  tmp.width = w;
  tmp.height = h;
  const ctx = tmp.getContext('2d', { willReadFrequently: true });
  if (!ctx) return { pivotX: 0, pivotY: 0 };
  ctx.drawImage(canvas, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h).data;
  const alphaCut = Math.max(10, Math.round(threshold * 255));

  let minY = h;
  let maxY = -1;
  let sumX = 0;
  let sumY = 0;
  let count = 0;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const a = data[(y * w + x) * 4 + 3];
      if (a >= alphaCut) {
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        sumX += x + 0.5;
        sumY += y + 0.5;
        count++;
      }
    }
  }

  if (count === 0 || maxY < minY) return { pivotX: 0, pivotY: 0 };

  const clampP = (v: number) => Math.max(-0.45, Math.min(0.45, Number(v.toFixed(3))));
  const centerMassY = 0.5 - sumY / count / h;

  if (mode === 'mass') {
    const centerMassX = sumX / count / w - 0.5;
    return { pivotX: clampP(centerMassX), pivotY: clampP(centerMassY) };
  }

  // Trunk / Base mode: scan lower half (60%..96%) and pick the narrowest horizontal rows (isolates the trunk!)
  const scanStartY = Math.floor(minY + (maxY - minY) * 0.6);
  const scanEndY = Math.floor(minY + (maxY - minY) * 0.96);
  const rowStats: Array<{ avgX: number; span: number; count: number }> = [];

  for (let y = scanStartY; y <= scanEndY; y++) {
    let rowMinX = w;
    let rowMaxX = -1;
    let rowSumX = 0;
    let rowCount = 0;
    for (let x = 0; x < w; x++) {
      const a = data[(y * w + x) * 4 + 3];
      if (a >= alphaCut) {
        if (x < rowMinX) rowMinX = x;
        if (x > rowMaxX) rowMaxX = x;
        rowSumX += x + 0.5;
        rowCount++;
      }
    }
    if (rowCount > 0) {
      rowStats.push({
        avgX: rowSumX / rowCount,
        span: rowMaxX - rowMinX + 1,
        count: rowCount,
      });
    }
  }

  let trunkX = sumX / count / w - 0.5;
  if (rowStats.length > 0) {
    // Sort by narrowest horizontal span to ignore foliage overhang or ground shadow
    rowStats.sort((a, b) => a.span - b.span);
    const keep = Math.max(1, Math.ceil(rowStats.length * 0.45));
    let weightedX = 0;
    let totalW = 0;
    for (let i = 0; i < keep; i++) {
      weightedX += rowStats[i].avgX * rowStats[i].count;
      totalW += rowStats[i].count;
    }
    if (totalW > 0) {
      trunkX = weightedX / totalW / w - 0.5;
    }
  }

  const boxCenterY = 0.5 - (minY + maxY + 1) / 2 / h;
  return { pivotX: clampP(trunkX), pivotY: clampP(boxCenterY) };
}

