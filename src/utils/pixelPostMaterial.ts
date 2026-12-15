import * as THREE from 'three';
import { PixelateShaderConfig, PixelateStyle } from '../types/studio';

const POST_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const POST_FRAGMENT = /* glsl */ `
  precision highp float;

  uniform sampler2D uSceneTex;
  uniform vec2 uTexSize;
  uniform float uTime;

  uniform int uStyle;           // 0:clean, 1:beveled, 2:voronoi, 3:crt
  uniform float uGrid;
  uniform float uJitter;
  uniform float uAnimSpeed;
  uniform float uIntensity;
  uniform float uOutlineStrength;
  uniform vec3 uOutlineColor;

  uniform vec3 uBgColor;
  uniform float uBgAlpha;

  varying vec2 vUv;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  vec2 hash22(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.xx + p3.yz) * p3.zy);
  }

  void main() {
    vec2 texel = 1.0 / max(vec2(1.0), uTexSize);
    vec2 cellId = floor(vUv * uTexSize);
    vec2 cellLocal = fract(vUv * uTexSize);
    float edgeDist = 1.0;
    vec4 samp = vec4(0.0);

    if (uStyle == 2) {
      // Voronoi cellular mosaic in screen space so outer silhouette edges also facet into Voronoi cells
      // Divide by 3.0 because Voronoi render target runs at 3x resolution for clean cell center sampling
      vec2 gridRes = max(vec2(4.0), uTexSize / 3.0);
      vec2 scaled = vUv * gridRes;
      vec2 n = floor(scaled);
      vec2 f = fract(scaled);

      float minDist1 = 8.0;
      float minDist2 = 8.0;
      vec2 bestCell = n;
      vec2 bestPoint = vec2(0.5);

      for (int j = -1; j <= 1; j++) {
        for (int i = -1; i <= 1; i++) {
          vec2 neighbor = vec2(float(i), float(j));
          vec2 cell = n + neighbor;
          vec2 rnd = hash22(cell);
          vec2 pt = 0.5 + 0.42 * sin(uTime * uAnimSpeed * 1.6 + 6.2831 * rnd);
          vec2 diff = neighbor + pt - f;
          float d = dot(diff, diff);
          if (d < minDist1) {
            minDist2 = minDist1;
            minDist1 = d;
            bestCell = cell;
            bestPoint = pt;
          } else if (d < minDist2) {
            minDist2 = d;
          }
        }
      }

      cellId = bestCell;
      cellLocal = f;
      edgeDist = clamp((sqrt(minDist2) - sqrt(minDist1)) * 1.4, 0.0, 1.0);
      vec2 centerUv = clamp((bestCell + bestPoint) / gridRes, 0.001, 0.999);
      samp = texture2D(uSceneTex, centerUv);
    } else {
      // Exact pixel-art center sample (NearestFilter)
      vec2 snappedUv = (cellId + 0.5) * texel;
      samp = texture2D(uSceneTex, clamp(snappedUv, 0.001, 0.999));
      float ex = min(cellLocal.x, 1.0 - cellLocal.x);
      float ey = min(cellLocal.y, 1.0 - cellLocal.y);
      edgeDist = clamp(min(ex, ey) * 2.0, 0.0, 1.0);
    }

    // Background pixel check
    if (samp.a < 0.5) {
      // Optional 1-pixel pixel-art silhouette outline
      if (uOutlineStrength > 0.01 && uStyle != 2) {
        vec2 baseUv = (cellId + 0.5) * texel;
        float aL = texture2D(uSceneTex, baseUv + vec2(-texel.x, 0.0)).a;
        float aR = texture2D(uSceneTex, baseUv + vec2(texel.x, 0.0)).a;
        float aU = texture2D(uSceneTex, baseUv + vec2(0.0, texel.y)).a;
        float aD = texture2D(uSceneTex, baseUv + vec2(0.0, -texel.y)).a;
        float neighborSolid = max(max(aL, aR), max(aU, aD));
        if (neighborSolid > 0.5) {
          vec3 outCol = mix(uBgColor, uOutlineColor, uOutlineStrength);
          float outAlpha = max(uBgAlpha, uOutlineStrength);
          gl_FragColor = vec4(outCol, outAlpha);
          return;
        }
      }
      gl_FragColor = vec4(uBgColor, uBgAlpha);
      return;
    }

    // Object pixel: apply procedural pixel-art styling
    vec3 col = samp.rgb;
    float timeBucket = uAnimSpeed > 0.01 ? floor(uTime * uAnimSpeed * 5.0) : 0.0;
    float rnd = hash21(cellId + vec2(timeBucket * 0.37, timeBucket * 0.71));

    float jitterShift = (rnd - 0.5) * uJitter * 1.25;
    vec3 styled = clamp(col + vec3(jitterShift, jitterShift * 0.85, -jitterShift * 0.4), 0.0, 1.0);

    if (uStyle == 0) {
      // Clean pixel art with optional subtle pixel grid seam
      float seam = smoothstep(0.0, 0.14, edgeDist);
      styled *= mix(1.0 - uGrid * 0.55, 1.0, seam);
    } else if (uStyle == 1) {
      // Beveled 3D LED pixel tile
      float seam = smoothstep(0.02, 0.18, edgeDist);
      float topLeft = smoothstep(0.38, 0.02, cellLocal.x) * 0.2 + smoothstep(0.62, 0.98, cellLocal.y) * 0.24;
      float botRight = smoothstep(0.62, 0.98, cellLocal.x) * 0.24 + smoothstep(0.38, 0.02, cellLocal.y) * 0.26;
      vec3 tile = styled * (1.0 + topLeft - botRight);
      styled = mix(styled * (1.0 - uGrid * 0.78), tile, mix(1.0, seam, 0.6 + uGrid * 0.4));
    } else if (uStyle == 2) {
      // Voronoi crystal cell border
      float border = smoothstep(0.02, 0.18 + uGrid * 0.14, edgeDist);
      styled *= mix(1.0 - uGrid * 0.85, 1.0 + 0.08 * (1.0 - edgeDist), border);
    } else if (uStyle == 3) {
      // CRT Phosphor RGB subpixel triad per pixel-art block
      float third = cellLocal.x * 3.0;
      vec3 phosphor = vec3(
        smoothstep(0.0, 0.5, 1.0 - abs(third - 0.5)),
        smoothstep(0.0, 0.5, 1.0 - abs(third - 1.5)),
        smoothstep(0.0, 0.5, 1.0 - abs(third - 2.5))
      );
      float scan = smoothstep(0.0, 0.22, cellLocal.y) * smoothstep(1.0, 0.78, cellLocal.y);
      vec3 crt = styled * (0.45 + 1.25 * phosphor) * mix(1.0 - uGrid * 0.65, 1.05, scan);
      styled = mix(styled, crt, 0.35 + 0.65 * uGrid);
    }

    vec3 finalCol = mix(col, clamp(styled, 0.0, 1.0), uIntensity);
    gl_FragColor = vec4(finalCol, 1.0);
  }
`;

function styleToInt(s: PixelateStyle): number {
  switch (s) {
    case 'clean': return 0;
    case 'beveled': return 1;
    case 'voronoi': return 2;
    case 'crt': return 3;
  }
}

export function createPixelPostMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: POST_VERTEX,
    fragmentShader: POST_FRAGMENT,
    depthTest: false,
    depthWrite: false,
    transparent: false,
    uniforms: {
      uSceneTex: { value: null },
      uTexSize: { value: new THREE.Vector2(64, 64) },
      uTime: { value: 0 },
      uStyle: { value: 0 },
      uGrid: { value: 0.25 },
      uJitter: { value: 0.08 },
      uAnimSpeed: { value: 0.4 },
      uIntensity: { value: 1.0 },
      uOutlineStrength: { value: 0.0 },
      uOutlineColor: { value: new THREE.Color('#090b10') },
      uBgColor: { value: new THREE.Color('#0E1015') },
      uBgAlpha: { value: 1.0 },
    },
  });
}

export function syncPixelPostUniforms(
  mat: THREE.ShaderMaterial,
  sceneTex: THREE.Texture,
  texW: number,
  texH: number,
  cfg: PixelateShaderConfig,
  bgHex: string | null,
  elapsedSec: number
): void {
  const u = mat.uniforms;
  u.uSceneTex.value = sceneTex;
  u.uTexSize.value.set(texW, texH);
  u.uTime.value = elapsedSec;
  u.uStyle.value = styleToInt(cfg.style);
  u.uGrid.value = cfg.gridStrength;
  u.uJitter.value = cfg.jitter;
  u.uAnimSpeed.value = cfg.animSpeed;
  u.uIntensity.value = cfg.intensity;
  u.uOutlineStrength.value = cfg.outlineStrength;
  u.uOutlineColor.value.set(cfg.outlineColor);

  if (bgHex === null) {
    u.uBgColor.value.set(0x000000);
    u.uBgAlpha.value = 0.0;
  } else {
    u.uBgColor.value.set(bgHex);
    u.uBgAlpha.value = 1.0;
  }
}
