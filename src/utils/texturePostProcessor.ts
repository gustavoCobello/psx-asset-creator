import * as THREE from 'three';
import { TextureAsset } from '../types/editor3d';
import {
  createDefaultShaders,
  DitherColorDepth,
  DitherPattern,
  MetallicTintPreset,
  PixelateStyle,
  PosterizePaletteMode,
  SlideShaderStack,
} from '../types/studio';

export const SESSION_SHADERS_STORAGE_KEY = 'rotativa_editor3d_session_shaders_v1';

export interface SessionShaderPresetState {
  enabled: boolean;
  shaders: SlideShaderStack;
}

export function hasAnyActiveShader(shaders: SlideShaderStack): boolean {
  return (
    shaders.pixelate.enabled ||
    shaders.metallic.enabled ||
    shaders.posterize.enabled ||
    shaders.dither.enabled
  );
}

export function cloneShaderStack(s: SlideShaderStack): SlideShaderStack {
  return {
    order: [...s.order],
    pixelate: { ...s.pixelate },
    metallic: { ...s.metallic },
    posterize: { ...s.posterize },
    dither: { ...s.dither },
  };
}

export function loadSessionShaderPreset(): SessionShaderPresetState {
  const fallback: SessionShaderPresetState = {
    enabled: false,
    shaders: createDefaultShaders(),
  };
  try {
    const raw = window.sessionStorage.getItem(SESSION_SHADERS_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<SessionShaderPresetState>;
    const defaults = createDefaultShaders();
    const s = parsed.shaders;
    if (!s) return fallback;
    return {
      enabled: Boolean(parsed.enabled),
      shaders: {
        order: Array.isArray(s.order) && s.order.length === 4 ? s.order : defaults.order,
        pixelate: { ...defaults.pixelate, ...(s.pixelate ?? {}) },
        metallic: { ...defaults.metallic, ...(s.metallic ?? {}) },
        posterize: { ...defaults.posterize, ...(s.posterize ?? {}) },
        dither: { ...defaults.dither, ...(s.dither ?? {}) },
      },
    };
  } catch {
    return fallback;
  }
}

export function saveSessionShaderPreset(enabled: boolean, shaders: SlideShaderStack): void {
  try {
    window.sessionStorage.setItem(
      SESSION_SHADERS_STORAGE_KEY,
      JSON.stringify({ enabled, shaders })
    );
  } catch {
    // Ignore storage quota errors in restricted iframe environments
  }
}

const PASS_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const PIXELATE_FRAG = /* glsl */ `
  precision highp float;

  uniform sampler2D uMap;
  uniform vec2 uOutSize;
  uniform float uResolution;
  uniform int uStyle;           // 0:clean, 1:beveled, 2:voronoi, 3:crt
  uniform float uGrid;
  uniform float uJitter;
  uniform float uIntensity;
  uniform float uOutlineStrength;
  uniform vec3 uOutlineColor;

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
    float aspect = uOutSize.x / max(1.0, uOutSize.y);
    vec2 gridRes = aspect >= 1.0
      ? vec2(uResolution, max(4.0, floor(uResolution / aspect + 0.5)))
      : vec2(max(4.0, floor(uResolution * aspect + 0.5)), uResolution);

    vec2 texel = 1.0 / gridRes;
    vec2 cellId = floor(vUv * gridRes);
    vec2 cellLocal = fract(vUv * gridRes);
    float edgeDist = 1.0;
    vec4 samp = vec4(0.0);

    if (uStyle == 2) {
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
          vec2 pt = 0.5 + 0.42 * sin(6.2831 * rnd);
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
      samp = texture2D(uMap, centerUv);
    } else {
      vec2 snappedUv = clamp((cellId + 0.5) * texel, 0.001, 0.999);
      samp = texture2D(uMap, snappedUv);
      float ex = min(cellLocal.x, 1.0 - cellLocal.x);
      float ey = min(cellLocal.y, 1.0 - cellLocal.y);
      edgeDist = clamp(min(ex, ey) * 2.0, 0.0, 1.0);
    }

    if (samp.a < 0.5) {
      if (uOutlineStrength > 0.01 && uStyle != 2) {
        vec2 baseUv = (cellId + 0.5) * texel;
        float aL = texture2D(uMap, clamp(baseUv + vec2(-texel.x, 0.0), 0.001, 0.999)).a;
        float aR = texture2D(uMap, clamp(baseUv + vec2(texel.x, 0.0), 0.001, 0.999)).a;
        float aU = texture2D(uMap, clamp(baseUv + vec2(0.0, texel.y), 0.001, 0.999)).a;
        float aD = texture2D(uMap, clamp(baseUv + vec2(0.0, -texel.y), 0.001, 0.999)).a;
        float neighborSolid = max(max(aL, aR), max(aU, aD));
        if (neighborSolid > 0.5) {
          gl_FragColor = vec4(uOutlineColor, uOutlineStrength);
          return;
        }
      }
      gl_FragColor = vec4(0.0);
      return;
    }

    vec3 col = samp.rgb;
    float rnd = hash21(cellId);
    float jitterShift = (rnd - 0.5) * uJitter * 1.25;
    vec3 styled = clamp(col + vec3(jitterShift, jitterShift * 0.85, -jitterShift * 0.4), 0.0, 1.0);

    if (uStyle == 0) {
      float seam = smoothstep(0.0, 0.14, edgeDist);
      styled *= mix(1.0 - uGrid * 0.55, 1.0, seam);
    } else if (uStyle == 1) {
      float seam = smoothstep(0.02, 0.18, edgeDist);
      float topLeft = smoothstep(0.38, 0.02, cellLocal.x) * 0.2 + smoothstep(0.62, 0.98, cellLocal.y) * 0.24;
      float botRight = smoothstep(0.62, 0.98, cellLocal.x) * 0.24 + smoothstep(0.38, 0.02, cellLocal.y) * 0.26;
      vec3 tile = styled * (1.0 + topLeft - botRight);
      styled = mix(styled * (1.0 - uGrid * 0.78), tile, mix(1.0, seam, 0.6 + uGrid * 0.4));
    } else if (uStyle == 2) {
      float border = smoothstep(0.02, 0.18 + uGrid * 0.14, edgeDist);
      styled *= mix(1.0 - uGrid * 0.85, 1.0 + 0.08 * (1.0 - edgeDist), border);
    } else if (uStyle == 3) {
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

    gl_FragColor = vec4(mix(col, clamp(styled, 0.0, 1.0), uIntensity), samp.a);
  }
`;

const METALLIC_FRAG = /* glsl */ `
  precision highp float;

  uniform sampler2D uMap;
  uniform vec2 uOutSize;
  uniform float uIntensity;
  uniform float uMetalness;
  uniform float uRoughness;
  uniform float uFresnel;
  uniform float uEnvIntensity;
  uniform int uTintMode;
  uniform vec3 uCustomTint;
  uniform float uLightAngle;

  varying vec2 vUv;

  float getLuminance(vec3 c) {
    return dot(c, vec3(0.2126, 0.7152, 0.0722));
  }

  vec3 sampleStudioEnv(vec3 refl, float rough) {
    float y = clamp(refl.y * 0.5 + 0.5, 0.0, 1.0);
    vec3 sky = mix(vec3(0.10, 0.12, 0.16), vec3(0.95, 0.97, 1.0), smoothstep(0.45, 0.92, y));
    float horizonGlow = exp(-abs(refl.y) * 5.5) * 0.65;
    float softbox1 = smoothstep(0.62, 0.96, dot(refl, normalize(vec3(0.65, 0.6, 0.45))));
    float softbox2 = smoothstep(0.68, 0.98, dot(refl, normalize(vec3(-0.7, 0.35, -0.55))));
    float strip = smoothstep(0.85, 0.99, abs(sin(refl.x * 2.2 + refl.z * 1.4))) * 0.45;

    vec3 sharpEnv = sky + vec3(horizonGlow) + vec3(1.0, 0.96, 0.90) * softbox1 * 1.35 + vec3(0.65, 0.82, 1.0) * softbox2 * 0.95 + vec3(strip);
    vec3 diffuseEnv = mix(vec3(0.14, 0.16, 0.21), vec3(0.75, 0.78, 0.84), y);
    return mix(sharpEnv, diffuseEnv, clamp(rough * 1.15, 0.0, 1.0));
  }

  vec3 iridescenceColor(float ndotv) {
    float t = clamp(1.0 - ndotv, 0.0, 1.0) * 6.28318;
    return 0.5 + 0.5 * cos(t + vec3(0.0, 2.094, 4.188));
  }

  void main() {
    vec4 tex = texture2D(uMap, vUv);
    if (tex.a < 0.01) {
      gl_FragColor = tex;
      return;
    }

    vec2 px = 1.5 / max(vec2(1.0), uOutSize);
    float lL = getLuminance(texture2D(uMap, clamp(vUv - vec2(px.x, 0.0), 0.001, 0.999)).rgb);
    float lR = getLuminance(texture2D(uMap, clamp(vUv + vec2(px.x, 0.0), 0.001, 0.999)).rgb);
    float lD = getLuminance(texture2D(uMap, clamp(vUv - vec2(0.0, px.y), 0.001, 0.999)).rgb);
    float lU = getLuminance(texture2D(uMap, clamp(vUv + vec2(0.0, px.y), 0.001, 0.999)).rgb);

    vec3 N = normalize(vec3((lL - lR) * 4.5, (lD - lU) * 4.5, 1.0));
    float rad = radians(uLightAngle);
    vec3 V = normalize(vec3(cos(rad) * 0.22, sin(rad) * 0.16, 1.0));

    vec3 tint = vec3(0.92, 0.94, 0.98);
    if (uTintMode == 1) tint = vec3(1.0, 0.81, 0.38);
    else if (uTintMode == 2) tint = vec3(0.95, 0.56, 0.40);
    else if (uTintMode == 3) tint = vec3(0.32, 0.35, 0.42);
    else if (uTintMode == 4) {
      float ndv = max(dot(N, V), 0.0);
      tint = mix(vec3(0.88, 0.92, 1.0), iridescenceColor(ndv), 0.78);
    } else if (uTintMode == 5) {
      tint = uCustomTint;
    }

    vec3 L1 = normalize(vec3(cos(rad) * 1.2, 0.85, sin(rad) * 1.2 + 0.4));
    vec3 L2 = normalize(vec3(-cos(rad), -0.35, -sin(rad) + 0.3));
    vec3 H1 = normalize(L1 + V);
    vec3 H2 = normalize(L2 + V);

    float ndotl1 = max(dot(N, L1), 0.0);
    float ndotl2 = max(dot(N, L2), 0.0);
    float ndotv = max(dot(N, V), 0.0);

    float shininess = mix(140.0, 8.0, uRoughness * uRoughness);
    float spec1 = pow(max(dot(N, H1), 0.0), shininess) * (1.25 - uRoughness * 0.7);
    float spec2 = pow(max(dot(N, H2), 0.0), shininess * 0.6) * 0.65;

    vec3 R = reflect(-V, N);
    vec3 env = sampleStudioEnv(R, uRoughness) * uEnvIntensity;

    float fresnel = pow(1.0 - ndotv, 2.4) * uFresnel;
    vec3 col = tex.rgb;
    vec3 metalAlbedo = mix(col * tint, col * 0.45 + tint * 0.55, uMetalness * 0.72);

    vec3 diffusePart = metalAlbedo * (0.28 + 0.72 * ndotl1 + 0.25 * ndotl2) * (1.0 - uMetalness * 0.68);
    vec3 specTint = mix(vec3(1.0), metalAlbedo, uMetalness * 0.75);
    vec3 specularPart = specTint * (env * (0.35 + uMetalness * 0.75) + spec1 * vec3(1.0, 0.97, 0.92) + spec2 * vec3(0.7, 0.85, 1.0));
    vec3 fresnelPart = tint * fresnel * 0.65;

    vec3 metallicResult = diffusePart + specularPart + fresnelPart;
    metallicResult = metallicResult / (1.0 + metallicResult * 0.22);

    gl_FragColor = vec4(clamp(mix(col, metallicResult, uIntensity), 0.0, 1.0), tex.a);
  }
`;

const POSTERIZE_FRAG = /* glsl */ `
  precision highp float;

  uniform sampler2D uMap;
  uniform float uLevels;
  uniform float uSoftness;
  uniform float uSaturation;
  uniform int uPaletteMode;
  uniform vec3 uShadow;
  uniform vec3 uMid;
  uniform vec3 uHighlight;

  varying vec2 vUv;

  float getLuminance(vec3 c) {
    return dot(c, vec3(0.2126, 0.7152, 0.0722));
  }

  vec3 adjustSat(vec3 c, float sat) {
    float l = getLuminance(c);
    return mix(vec3(l), c, sat);
  }

  float quantizeBand(float v, float levels, float softness) {
    float scaled = clamp(v, 0.0, 0.9999) * levels;
    float base = floor(scaled);
    float frac = scaled - base;
    float halfSoft = clamp(softness, 0.0, 0.49);
    float stepVal = smoothstep(0.5 - halfSoft, 0.5 + halfSoft, frac);
    return (base + stepVal) / max(1.0, levels - 1.0);
  }

  void main() {
    vec4 tex = texture2D(uMap, vUv);
    if (tex.a < 0.01) {
      gl_FragColor = tex;
      return;
    }

    vec3 c = adjustSat(clamp(tex.rgb, 0.0, 1.0), uSaturation);
    float levels = max(2.0, uLevels);
    vec3 outCol = c;

    if (uPaletteMode == 0) {
      outCol = vec3(
        quantizeBand(c.r, levels, uSoftness),
        quantizeBand(c.g, levels, uSoftness),
        quantizeBand(c.b, levels, uSoftness)
      );
    } else {
      float lum = quantizeBand(getLuminance(c), levels, uSoftness);
      if (uPaletteMode == 1) {
        outCol = mix(uShadow, uHighlight, lum);
      } else if (lum < 0.5) {
        outCol = mix(uShadow, uMid, lum * 2.0);
      } else {
        outCol = mix(uMid, uHighlight, (lum - 0.5) * 2.0);
      }
    }

    gl_FragColor = vec4(clamp(outCol, 0.0, 1.0), tex.a);
  }
`;

const DITHER_FRAG = /* glsl */ `
  precision highp float;

  uniform sampler2D uMap;
  uniform vec2 uOutSize;
  uniform int uPattern;      // 0:bayer2, 1:bayer4, 2:bayer8, 3:halftone, 4:scanline
  uniform float uScale;
  uniform int uDepth;        // 0:1bit, 1:2bit, 2:4bit, 3:rgb
  uniform float uIntensity;
  uniform vec3 uDark;
  uniform vec3 uLight;

  varying vec2 vUv;

  float getLuminance(vec3 c) {
    return dot(c, vec3(0.2126, 0.7152, 0.0722));
  }

  float bayer8(vec2 pos) {
    int x = int(mod(pos.x, 8.0));
    int y = int(mod(pos.y, 8.0));
    int index = 0;
    for (int i = 0; i < 3; i++) {
      int bx = (x >> i) & 1;
      int by = (y >> i) & 1;
      int xorBit = bx ^ by;
      index |= (xorBit << (2 * (2 - i) + 1)) | (by << (2 * (2 - i)));
    }
    return (float(index) + 0.5) / 64.0;
  }

  float bayer4(vec2 pos) {
    int x = int(mod(pos.x, 4.0));
    int y = int(mod(pos.y, 4.0));
    int m[16];
    m[0]=0;  m[1]=8;  m[2]=2;  m[3]=10;
    m[4]=12; m[5]=4;  m[6]=14; m[7]=6;
    m[8]=3;  m[9]=11; m[10]=1; m[11]=9;
    m[12]=15;m[13]=7; m[14]=13;m[15]=5;
    int idx = y * 4 + x;
    float val = 0.0;
    for (int i = 0; i < 16; i++) {
      if (i == idx) val = float(m[i]);
    }
    return (val + 0.5) / 16.0;
  }

  float bayer2(vec2 pos) {
    int x = int(mod(pos.x, 2.0));
    int y = int(mod(pos.y, 2.0));
    int idx = y * 2 + x;
    if (idx == 0) return 0.125;
    if (idx == 1) return 0.625;
    if (idx == 2) return 0.875;
    return 0.375;
  }

  float getDitherThreshold(vec2 texCoord) {
    float scale = max(1.0, uScale);
    vec2 cellCoord = floor(texCoord / scale);

    if (uPattern == 0) return bayer2(cellCoord);
    if (uPattern == 1) return bayer4(cellCoord);
    if (uPattern == 2) return bayer8(cellCoord);
    if (uPattern == 3) {
      vec2 local = fract(texCoord / (scale * 2.0)) - 0.5;
      return clamp(length(local) * 1.45, 0.0, 1.0);
    }
    float row = mod(cellCoord.y, 2.0);
    float col = mod(cellCoord.x, 2.0);
    return clamp(row * 0.55 + col * 0.25 + 0.1, 0.0, 1.0);
  }

  void main() {
    vec4 tex = texture2D(uMap, vUv);
    if (tex.a < 0.01) {
      gl_FragColor = tex;
      return;
    }

    vec3 c = clamp(tex.rgb, 0.0, 1.0);
    float thresh = getDitherThreshold(vUv * uOutSize);
    vec3 outCol = c;

    if (uDepth == 0) {
      float lum = getLuminance(c);
      float bitVal = step(thresh, lum);
      outCol = mix(uDark, uLight, bitVal);
    } else {
      float steps = 3.0;
      if (uDepth == 2) steps = 15.0;
      else if (uDepth == 3) steps = 5.0;

      float spread = 0.85 / steps;
      vec3 dithered = c + (thresh - 0.5) * spread;
      outCol = floor(clamp(dithered, 0.0, 0.9999) * (steps + 1.0)) / steps;
    }

    gl_FragColor = vec4(mix(c, outCol, uIntensity), tex.a);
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

function tintToInt(t: MetallicTintPreset): number {
  switch (t) {
    case 'chrome': return 0;
    case 'gold': return 1;
    case 'copper': return 2;
    case 'obsidian': return 3;
    case 'iridescent': return 4;
    case 'custom': return 5;
  }
}

function paletteToInt(p: PosterizePaletteMode): number {
  switch (p) {
    case 'original': return 0;
    case 'duotone': return 1;
    case 'tricolor': return 2;
  }
}

function ditherPatternToInt(p: DitherPattern): number {
  switch (p) {
    case 'bayer2': return 0;
    case 'bayer4': return 1;
    case 'bayer8': return 2;
    case 'halftone': return 3;
    case 'scanline': return 4;
  }
}

function ditherDepthToInt(d: DitherColorDepth): number {
  switch (d) {
    case '1bit': return 0;
    case '2bit': return 1;
    case '4bit': return 2;
    case 'rgb': return 3;
  }
}

export class TexturePostProcessor {
  private scene = new THREE.Scene();
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private quadGeo = new THREE.PlaneGeometry(2, 2);
  private quad: THREE.Mesh;

  private pixelMat: THREE.ShaderMaterial;
  private metalMat: THREE.ShaderMaterial;
  private postMat: THREE.ShaderMaterial;
  private ditherMat: THREE.ShaderMaterial;

  private rawTexCache = new Map<string, THREE.CanvasTexture>();
  private rtA: THREE.WebGLRenderTarget | null = null;
  private rtB: THREE.WebGLRenderTarget | null = null;
  private rtSize = '';

  constructor() {
    this.pixelMat = new THREE.ShaderMaterial({
      vertexShader: PASS_VERTEX,
      fragmentShader: PIXELATE_FRAG,
      depthTest: false,
      depthWrite: false,
      transparent: false,
      uniforms: {
        uMap: { value: null },
        uOutSize: { value: new THREE.Vector2(512, 512) },
        uResolution: { value: 56 },
        uStyle: { value: 0 },
        uGrid: { value: 0.2 },
        uJitter: { value: 0.08 },
        uIntensity: { value: 1.0 },
        uOutlineStrength: { value: 0.0 },
        uOutlineColor: { value: new THREE.Color('#090b10') },
      },
    });

    this.metalMat = new THREE.ShaderMaterial({
      vertexShader: PASS_VERTEX,
      fragmentShader: METALLIC_FRAG,
      depthTest: false,
      depthWrite: false,
      transparent: false,
      uniforms: {
        uMap: { value: null },
        uOutSize: { value: new THREE.Vector2(512, 512) },
        uIntensity: { value: 0.85 },
        uMetalness: { value: 0.92 },
        uRoughness: { value: 0.18 },
        uFresnel: { value: 0.75 },
        uEnvIntensity: { value: 1.4 },
        uTintMode: { value: 0 },
        uCustomTint: { value: new THREE.Color('#e2e8f0') },
        uLightAngle: { value: 42 },
      },
    });

    this.postMat = new THREE.ShaderMaterial({
      vertexShader: PASS_VERTEX,
      fragmentShader: POSTERIZE_FRAG,
      depthTest: false,
      depthWrite: false,
      transparent: false,
      uniforms: {
        uMap: { value: null },
        uLevels: { value: 5 },
        uSoftness: { value: 0.12 },
        uSaturation: { value: 1.15 },
        uPaletteMode: { value: 0 },
        uShadow: { value: new THREE.Color('#0f172a') },
        uMid: { value: new THREE.Color('#f59e0b') },
        uHighlight: { value: new THREE.Color('#fef3c7') },
      },
    });

    this.ditherMat = new THREE.ShaderMaterial({
      vertexShader: PASS_VERTEX,
      fragmentShader: DITHER_FRAG,
      depthTest: false,
      depthWrite: false,
      transparent: false,
      uniforms: {
        uMap: { value: null },
        uOutSize: { value: new THREE.Vector2(512, 512) },
        uPattern: { value: 1 },
        uScale: { value: 3 },
        uDepth: { value: 1 },
        uIntensity: { value: 0.9 },
        uDark: { value: new THREE.Color('#0b0e14') },
        uLight: { value: new THREE.Color('#f8fafc') },
      },
    });

    this.quad = new THREE.Mesh(this.quadGeo, this.pixelMat);
    this.scene.add(this.quad);
  }

  private ensureTargets(w: number, h: number): void {
    const key = `${w}x${h}`;
    if (this.rtSize === key && this.rtA && this.rtB) return;
    this.rtA?.dispose();
    this.rtB?.dispose();
    const opts: THREE.RenderTargetOptions = {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      type: THREE.UnsignedByteType,
      depthBuffer: false,
      generateMipmaps: false,
    };
    this.rtA = new THREE.WebGLRenderTarget(w, h, opts);
    this.rtB = new THREE.WebGLRenderTarget(w, h, opts);
    this.rtSize = key;
  }

  private getSourceTexture(asset: TextureAsset): THREE.CanvasTexture {
    const existing = this.rawTexCache.get(asset.id);
    if (existing && existing.image === asset.canvas) return existing;
    existing?.dispose();
    const tex = new THREE.CanvasTexture(asset.canvas);
    // Keep NoColorSpace so fragment math executes identically to Spin Studio shaders without double gamma
    tex.colorSpace = THREE.NoColorSpace;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.generateMipmaps = false;
    tex.needsUpdate = true;
    this.rawTexCache.set(asset.id, tex);
    return tex;
  }

  processTexture(
    renderer: THREE.WebGLRenderer,
    asset: TextureAsset,
    shaders: SlideShaderStack
  ): HTMLCanvasElement {
    if (!hasAnyActiveShader(shaders)) {
      return asset.canvas;
    }

    const enabledStages = shaders.order.filter((k) => shaders[k].enabled);
    if (enabledStages.length === 0) {
      return asset.canvas;
    }

    const maxOut = 768;
    const scale = Math.min(1, maxOut / Math.max(1, asset.width, asset.height));
    const outW = Math.max(16, Math.round(asset.width * scale));
    const outH = Math.max(16, Math.round(asset.height * scale));

    this.ensureTargets(outW, outH);
    if (!this.rtA || !this.rtB) return asset.canvas;

    const prevTarget = renderer.getRenderTarget();
    const prevClearCol = renderer.getClearColor(new THREE.Color());
    const prevClearAlpha = renderer.getClearAlpha();
    const prevToneMapping = renderer.toneMapping;
    const prevOutputColorSpace = renderer.outputColorSpace;

    renderer.toneMapping = THREE.NoToneMapping;
    renderer.outputColorSpace = THREE.LinearSRGBColorSpace;

    let currentInput: THREE.Texture = this.getSourceTexture(asset);
    let writeTarget = this.rtA;
    let altTarget = this.rtB;

    for (const stage of enabledStages) {
      if (stage === 'pixelate') {
        const px = shaders.pixelate;
        this.pixelMat.uniforms.uMap.value = currentInput;
        this.pixelMat.uniforms.uOutSize.value.set(outW, outH);
        this.pixelMat.uniforms.uResolution.value = px.resolution;
        this.pixelMat.uniforms.uStyle.value = styleToInt(px.style);
        this.pixelMat.uniforms.uGrid.value = px.gridStrength;
        this.pixelMat.uniforms.uJitter.value = px.jitter;
        this.pixelMat.uniforms.uIntensity.value = px.intensity;
        this.pixelMat.uniforms.uOutlineStrength.value = px.outlineStrength;
        this.pixelMat.uniforms.uOutlineColor.value.set(px.outlineColor);
        this.quad.material = this.pixelMat;
      } else if (stage === 'metallic') {
        const m = shaders.metallic;
        this.metalMat.uniforms.uMap.value = currentInput;
        this.metalMat.uniforms.uOutSize.value.set(outW, outH);
        this.metalMat.uniforms.uIntensity.value = m.intensity;
        this.metalMat.uniforms.uMetalness.value = m.metalness;
        this.metalMat.uniforms.uRoughness.value = m.roughness;
        this.metalMat.uniforms.uFresnel.value = m.fresnel;
        this.metalMat.uniforms.uEnvIntensity.value = m.envIntensity;
        this.metalMat.uniforms.uTintMode.value = tintToInt(m.tintPreset);
        this.metalMat.uniforms.uCustomTint.value.set(m.customTint);
        this.metalMat.uniforms.uLightAngle.value = m.lightAngle;
        this.quad.material = this.metalMat;
      } else if (stage === 'posterize') {
        const p = shaders.posterize;
        this.postMat.uniforms.uMap.value = currentInput;
        this.postMat.uniforms.uLevels.value = p.levels;
        this.postMat.uniforms.uSoftness.value = p.edgeSoftness;
        this.postMat.uniforms.uSaturation.value = p.saturation;
        this.postMat.uniforms.uPaletteMode.value = paletteToInt(p.paletteMode);
        this.postMat.uniforms.uShadow.value.set(p.shadowColor);
        this.postMat.uniforms.uMid.value.set(p.midColor);
        this.postMat.uniforms.uHighlight.value.set(p.highlightColor);
        this.quad.material = this.postMat;
      } else {
        const d = shaders.dither;
        this.ditherMat.uniforms.uMap.value = currentInput;
        this.ditherMat.uniforms.uOutSize.value.set(outW, outH);
        this.ditherMat.uniforms.uPattern.value = ditherPatternToInt(d.pattern);
        this.ditherMat.uniforms.uScale.value = d.pixelScale;
        this.ditherMat.uniforms.uDepth.value = ditherDepthToInt(d.colorDepth);
        this.ditherMat.uniforms.uIntensity.value = d.intensity;
        this.ditherMat.uniforms.uDark.value.set(d.darkColor);
        this.ditherMat.uniforms.uLight.value.set(d.lightColor);
        this.quad.material = this.ditherMat;
      }

      renderer.setRenderTarget(writeTarget);
      renderer.setClearColor(0x000000, 0);
      renderer.clear();
      renderer.render(this.scene, this.cam);

      currentInput = writeTarget.texture;
      const tmp = writeTarget;
      writeTarget = altTarget;
      altTarget = tmp;
    }

    // Last rendered target is altTarget
    const raw = new Uint8Array(outW * outH * 4);
    renderer.readRenderTargetPixels(altTarget, 0, 0, outW, outH, raw);

    renderer.setRenderTarget(prevTarget);
    renderer.setClearColor(prevClearCol, prevClearAlpha);
    renderer.toneMapping = prevToneMapping;
    renderer.outputColorSpace = prevOutputColorSpace;

    const outCanvas = document.createElement('canvas');
    outCanvas.width = outW;
    outCanvas.height = outH;
    const ctx = outCanvas.getContext('2d')!;
    const imgData = ctx.createImageData(outW, outH);
    const rowBytes = outW * 4;
    for (let y = 0; y < outH; y++) {
      const srcStart = (outH - 1 - y) * rowBytes;
      imgData.data.set(raw.subarray(srcStart, srcStart + rowBytes), y * rowBytes);
    }
    ctx.putImageData(imgData, 0, 0);
    return outCanvas;
  }

  dispose(): void {
    this.quadGeo.dispose();
    this.pixelMat.dispose();
    this.metalMat.dispose();
    this.postMat.dispose();
    this.ditherMat.dispose();
    this.rtA?.dispose();
    this.rtB?.dispose();
    for (const tex of this.rawTexCache.values()) {
      tex.dispose();
    }
    this.rawTexCache.clear();
  }
}
