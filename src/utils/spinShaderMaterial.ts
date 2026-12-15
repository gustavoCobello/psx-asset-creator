import * as THREE from 'three';
import {
  DepthSettings,
  DitherColorDepth,
  DitherPattern,
  MetallicTintPreset,
  PosterizePaletteMode,
  ShaderModuleKey,
  SlideShaderStack,
} from '../types/studio';

const VERTEX_SHADER = /* glsl */ `
  attribute float aFaceType;
  varying vec2 vUv;
  varying vec3 vWorldNormal;
  varying vec3 vWorldPos;
  varying float vFaceType;

  void main() {
    vUv = uv;
    vFaceType = aFaceType;
    vec4 worldPosition = modelMatrix * vec4(position, 1.0);
    vWorldPos = worldPosition.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * worldPosition;
  }
`;

const FRAGMENT_SHADER = /* glsl */ `
  precision highp float;

  uniform sampler2D uMap;
  uniform float uHasTexture;
  uniform float uTime;

  // Image & face settings
  uniform float uBrightness;
  uniform float uContrast;
  uniform float uSaturation;
  uniform int uEdgeMode;      // 0: mirror, 1: metallic, 2: solid
  uniform vec3 uEdgeColor;
  uniform int uBackMode;      // 0: mirror (aligned), 1: same (flipped X), 2: solid
  uniform vec3 uBackColor;
  uniform float uAlphaCutout;
  uniform float uAlphaThreshold;

  // Shader pipeline order (0=metallic, 1=posterize, 2=dither)
  uniform ivec3 uStageOrder;

  // Metallic shader uniforms
  uniform float uMetalEnabled;
  uniform float uMetalIntensity;
  uniform float uMetalness;
  uniform float uRoughness;
  uniform float uMetalFresnel;
  uniform float uMetalEnvIntensity;
  uniform int uMetalTintMode; // 0:chrome, 1:gold, 2:copper, 3:obsidian, 4:iridescent, 5:custom
  uniform vec3 uMetalCustomTint;
  uniform float uMetalLightAngle;

  // Posterize shader uniforms
  uniform float uPostEnabled;
  uniform float uPostLevels;
  uniform float uPostSoftness;
  uniform float uPostSaturation;
  uniform int uPostPaletteMode; // 0:original, 1:duotone, 2:tricolor
  uniform vec3 uPostShadow;
  uniform vec3 uPostMid;
  uniform vec3 uPostHighlight;

  // Dither shader uniforms
  uniform float uDitherEnabled;
  uniform int uDitherPattern;    // 0:bayer2, 1:bayer4, 2:bayer8, 3:halftone, 4:scanline
  uniform float uDitherScale;
  uniform int uDitherDepth;      // 0:1bit, 1:2bit, 2:4bit, 3:rgb
  uniform float uDitherIntensity;
  uniform vec3 uDitherDark;
  uniform vec3 uDitherLight;
  uniform float uPixelRatio;

  varying vec2 vUv;
  varying vec3 vWorldNormal;
  varying vec3 vWorldPos;
  varying float vFaceType;

  float getLuminance(vec3 c) {
    return dot(c, vec3(0.2126, 0.7152, 0.0722));
  }

  vec3 adjustSat(vec3 c, float sat) {
    float l = getLuminance(c);
    return mix(vec3(l), c, sat);
  }

  // Procedural studio environment reflection for crisp metallic & bevel highlights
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

  vec3 applyMetallicStage(vec3 col, vec3 N, vec3 V, float isSide) {
    if (uMetalEnabled < 0.5) return col;

    vec3 tint = vec3(0.92, 0.94, 0.98);
    if (uMetalTintMode == 1) tint = vec3(1.0, 0.81, 0.38);
    else if (uMetalTintMode == 2) tint = vec3(0.95, 0.56, 0.40);
    else if (uMetalTintMode == 3) tint = vec3(0.32, 0.35, 0.42);
    else if (uMetalTintMode == 4) {
      float ndv = max(dot(N, V), 0.0);
      tint = mix(vec3(0.88, 0.92, 1.0), iridescenceColor(ndv), 0.78);
    } else if (uMetalTintMode == 5) {
      tint = uMetalCustomTint;
    }

    float rad = radians(uMetalLightAngle);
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
    vec3 env = sampleStudioEnv(R, uRoughness) * uMetalEnvIntensity;

    float fresnel = pow(1.0 - ndotv, 2.6) * uMetalFresnel;
    vec3 metalAlbedo = mix(col * tint, col * 0.45 + tint * 0.55, uMetalness * 0.72);
    if (isSide > 0.5) {
      metalAlbedo = mix(metalAlbedo, tint, 0.45);
    }

    vec3 diffusePart = metalAlbedo * (0.28 + 0.72 * ndotl1 + 0.25 * ndotl2) * (1.0 - uMetalness * 0.68);
    vec3 specTint = mix(vec3(1.0), metalAlbedo, uMetalness * 0.75);
    vec3 specularPart = specTint * (env * (0.35 + uMetalness * 0.75) + spec1 * vec3(1.0, 0.97, 0.92) + spec2 * vec3(0.7, 0.85, 1.0));
    vec3 fresnelPart = tint * fresnel * 0.65;

    vec3 metallicResult = diffusePart + specularPart + fresnelPart;
    metallicResult = metallicResult / (1.0 + metallicResult * 0.22);

    return mix(col, metallicResult, uMetalIntensity);
  }

  float quantizeBand(float v, float levels, float softness) {
    float scaled = clamp(v, 0.0, 0.9999) * levels;
    float base = floor(scaled);
    float frac = scaled - base;
    float halfSoft = clamp(softness, 0.0, 0.49);
    float stepVal = smoothstep(0.5 - halfSoft, 0.5 + halfSoft, frac);
    return (base + stepVal) / max(1.0, levels - 1.0);
  }

  vec3 applyPosterizeStage(vec3 col) {
    if (uPostEnabled < 0.5) return col;

    vec3 c = adjustSat(clamp(col, 0.0, 1.0), uPostSaturation);
    float levels = max(2.0, uPostLevels);

    if (uPostPaletteMode == 0) {
      return vec3(
        quantizeBand(c.r, levels, uPostSoftness),
        quantizeBand(c.g, levels, uPostSoftness),
        quantizeBand(c.b, levels, uPostSoftness)
      );
    }

    float lum = quantizeBand(getLuminance(c), levels, uPostSoftness);
    if (uPostPaletteMode == 1) {
      return mix(uPostShadow, uPostHighlight, lum);
    }
    if (lum < 0.5) {
      return mix(uPostShadow, uPostMid, lum * 2.0);
    }
    return mix(uPostMid, uPostHighlight, (lum - 0.5) * 2.0);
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

  float getDitherThreshold(vec2 fragCoord) {
    float scale = max(1.0, uDitherScale * uPixelRatio);
    vec2 cellCoord = floor(fragCoord / scale);

    if (uDitherPattern == 0) return bayer2(cellCoord);
    if (uDitherPattern == 1) return bayer4(cellCoord);
    if (uDitherPattern == 2) return bayer8(cellCoord);
    if (uDitherPattern == 3) {
      vec2 local = fract(fragCoord / (scale * 2.0)) - 0.5;
      return clamp(length(local) * 1.45, 0.0, 1.0);
    }
    float row = mod(cellCoord.y, 2.0);
    float col = mod(cellCoord.x, 2.0);
    return clamp(row * 0.55 + col * 0.25 + 0.1, 0.0, 1.0);
  }

  vec3 applyDitherStage(vec3 col) {
    if (uDitherEnabled < 0.5) return col;

    vec3 c = clamp(col, 0.0, 1.0);
    float thresh = getDitherThreshold(gl_FragCoord.xy);
    vec3 outCol = c;

    if (uDitherDepth == 0) {
      float lum = getLuminance(c);
      float bitVal = step(thresh, lum);
      outCol = mix(uDitherDark, uDitherLight, bitVal);
    } else {
      float steps = 3.0;
      if (uDitherDepth == 2) steps = 15.0;
      else if (uDitherDepth == 3) steps = 5.0;

      float spread = 0.85 / steps;
      vec3 dithered = c + (thresh - 0.5) * spread;
      outCol = floor(clamp(dithered, 0.0, 0.9999) * (steps + 1.0)) / steps;
    }

    return mix(c, outCol, uDitherIntensity);
  }

  vec3 runStage(int stageId, vec3 col, vec3 N, vec3 V, float isSide) {
    if (stageId == 0) return applyMetallicStage(col, N, V, isSide);
    if (stageId == 1) return applyPosterizeStage(col);
    return applyDitherStage(col);
  }

  void main() {
    vec3 N = normalize(vWorldNormal);
    if (!gl_FrontFacing) {
      N = -N;
    }
    vec3 V = normalize(cameraPosition - vWorldPos);
    bool isBack = (vFaceType > 0.5 && vFaceType < 1.5) || (uAlphaCutout > 0.5 && !gl_FrontFacing);
    bool isSide = vFaceType > 1.5;

    vec2 sampleUv = vUv;
    if (isBack && uBackMode == 1) {
      sampleUv.x = 1.0 - vUv.x;
    }

    vec4 tex = uHasTexture > 0.5 ? texture2D(uMap, sampleUv) : vec4(0.85, 0.87, 0.92, 1.0);
    if (uAlphaCutout > 0.5 && uHasTexture > 0.5 && tex.a < uAlphaThreshold) {
      discard;
    }
    vec3 baseCol = tex.rgb;

    // Brightness, contrast, saturation
    baseCol = (baseCol - 0.5) * uContrast + 0.5;
    baseCol *= uBrightness;
    baseCol = adjustSat(clamp(baseCol, 0.0, 1.0), uSaturation);

    if (isBack && uBackMode == 2) {
      baseCol = uBackColor;
    }

    if (isSide) {
      if (uEdgeMode == 0) {
        baseCol *= 0.88;
      } else if (uEdgeMode == 1) {
        baseCol = vec3(0.82, 0.85, 0.90);
      } else {
        baseCol = uEdgeColor;
      }
    }

    vec3 keyDir = normalize(vec3(0.55, 0.72, 0.65));
    vec3 rimDir = normalize(vec3(-0.6, 0.25, -0.75));
    float keyDiff = max(dot(N, keyDir), 0.0);
    float hemi = N.y * 0.5 + 0.5;
    float rim = pow(1.0 - max(dot(N, V), 0.0), 3.0) * max(dot(N, rimDir) * 0.5 + 0.5, 0.0);

    vec3 litCol = baseCol * (0.48 + 0.52 * keyDiff + 0.14 * hemi) + vec3(0.18, 0.21, 0.26) * rim * 0.55;
    if (isSide && uEdgeMode == 1) {
      vec3 R = reflect(-V, N);
      litCol = mix(litCol, sampleStudioEnv(R, 0.22) * vec3(0.86, 0.89, 0.94), 0.65);
    }

    vec3 working = mix(litCol, baseCol, uMetalEnabled * uMetalIntensity * 0.55);

    float sideFlag = isSide ? 1.0 : 0.0;
    working = runStage(uStageOrder.x, working, N, V, sideFlag);
    working = runStage(uStageOrder.y, working, N, V, sideFlag);
    working = runStage(uStageOrder.z, working, N, V, sideFlag);

    gl_FragColor = vec4(clamp(working, 0.0, 1.0), 1.0);
  }
`;

function stageToInt(k: ShaderModuleKey): number {
  if (k === 'metallic') return 0;
  if (k === 'posterize') return 1;
  return 2;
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

export function createSpinShaderMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: VERTEX_SHADER,
    fragmentShader: FRAGMENT_SHADER,
    side: THREE.FrontSide,
    uniforms: {
      uMap: { value: null },
      uHasTexture: { value: 0 },
      uTime: { value: 0 },

      uBrightness: { value: 1.0 },
      uContrast: { value: 1.0 },
      uSaturation: { value: 1.0 },
      uEdgeMode: { value: 0 },
      uEdgeColor: { value: new THREE.Color('#d4d8e0') },
      uBackMode: { value: 0 },
      uBackColor: { value: new THREE.Color('#1b1f29') },
      uAlphaCutout: { value: 0 },
      uAlphaThreshold: { value: 0.25 },

      uStageOrder: { value: new THREE.Vector3(0, 1, 2) },

      uMetalEnabled: { value: 0 },
      uMetalIntensity: { value: 0.85 },
      uMetalness: { value: 0.92 },
      uRoughness: { value: 0.18 },
      uMetalFresnel: { value: 0.75 },
      uMetalEnvIntensity: { value: 1.4 },
      uMetalTintMode: { value: 0 },
      uMetalCustomTint: { value: new THREE.Color('#e2e8f0') },
      uMetalLightAngle: { value: 42 },

      uPostEnabled: { value: 0 },
      uPostLevels: { value: 5 },
      uPostSoftness: { value: 0.12 },
      uPostSaturation: { value: 1.15 },
      uPostPaletteMode: { value: 0 },
      uPostShadow: { value: new THREE.Color('#0f172a') },
      uPostMid: { value: new THREE.Color('#f59e0b') },
      uPostHighlight: { value: new THREE.Color('#fef3c7') },

      uDitherEnabled: { value: 0 },
      uDitherPattern: { value: 1 },
      uDitherScale: { value: 3 },
      uDitherDepth: { value: 1 },
      uDitherIntensity: { value: 0.9 },
      uDitherDark: { value: new THREE.Color('#0b0e14') },
      uDitherLight: { value: new THREE.Color('#f8fafc') },
      uPixelRatio: { value: 1 },
    },
  });
}

export function syncSpinShaderUniforms(
  mat: THREE.ShaderMaterial,
  texture: THREE.Texture | null,
  depth: DepthSettings,
  shaders: SlideShaderStack,
  pixelRatio: number,
  elapsedSec: number
): void {
  const u = mat.uniforms;
  u.uMap.value = texture;
  u.uHasTexture.value = texture ? 1 : 0;
  u.uTime.value = elapsedSec;
  u.uPixelRatio.value = pixelRatio;

  u.uBrightness.value = depth.brightness;
  u.uContrast.value = depth.contrast;
  u.uSaturation.value = depth.saturation;
  u.uEdgeMode.value = depth.edgeMode === 'mirror' ? 0 : depth.edgeMode === 'metallic' ? 1 : 2;
  u.uEdgeColor.value.set(depth.edgeColor);
  u.uBackMode.value = depth.backMode === 'mirror' ? 0 : depth.backMode === 'same' ? 1 : 2;
  u.uBackColor.value.set(depth.backColor);

  const isCardCutout = depth.mode === 'alpha_cards' || depth.mode === 'crossed_planes';
  u.uAlphaCutout.value = isCardCutout ? 1 : 0;
  u.uAlphaThreshold.value = depth.alphaThreshold;
  const targetSide = isCardCutout ? THREE.DoubleSide : THREE.FrontSide;
  if (mat.side !== targetSide) {
    mat.side = targetSide;
    mat.needsUpdate = true;
  }

  const surfaceOrder = shaders.order.filter((k) => k !== 'pixelate');
  u.uStageOrder.value.set(
    stageToInt(surfaceOrder[0] ?? 'metallic'),
    stageToInt(surfaceOrder[1] ?? 'posterize'),
    stageToInt(surfaceOrder[2] ?? 'dither')
  );

  // Metallic
  const m = shaders.metallic;
  u.uMetalEnabled.value = m.enabled ? 1 : 0;
  u.uMetalIntensity.value = m.intensity;
  u.uMetalness.value = m.metalness;
  u.uRoughness.value = m.roughness;
  u.uMetalFresnel.value = m.fresnel;
  u.uMetalEnvIntensity.value = m.envIntensity;
  u.uMetalTintMode.value = tintToInt(m.tintPreset);
  u.uMetalCustomTint.value.set(m.customTint);
  u.uMetalLightAngle.value = m.lightAngle;

  // Posterize
  const p = shaders.posterize;
  u.uPostEnabled.value = p.enabled ? 1 : 0;
  u.uPostLevels.value = p.levels;
  u.uPostSoftness.value = p.edgeSoftness;
  u.uPostSaturation.value = p.saturation;
  u.uPostPaletteMode.value = paletteToInt(p.paletteMode);
  u.uPostShadow.value.set(p.shadowColor);
  u.uPostMid.value.set(p.midColor);
  u.uPostHighlight.value.set(p.highlightColor);

  // Dither
  const d = shaders.dither;
  u.uDitherEnabled.value = d.enabled ? 1 : 0;
  u.uDitherPattern.value = ditherPatternToInt(d.pattern);
  u.uDitherScale.value = d.pixelScale;
  u.uDitherDepth.value = ditherDepthToInt(d.colorDepth);
  u.uDitherIntensity.value = d.intensity;
  u.uDitherDark.value.set(d.darkColor);
  u.uDitherLight.value.set(d.lightColor);
}
