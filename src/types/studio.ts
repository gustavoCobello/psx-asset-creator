export type MediaKind = 'image' | 'png' | 'gif' | 'svg';

export interface MediaFrame {
  width: number;
  height: number;
  canvas: HTMLCanvasElement;
  delayMs: number;
}

export interface SlideMedia {
  id: string;
  name: string;
  kind: MediaKind;
  width: number;
  height: number;
  frames: MediaFrame[];
  totalDurationMs: number;
  thumbnailUrl: string;
  hasAlpha: boolean;
}

export type DepthMode = 'extrude' | 'relief' | 'card' | 'alpha_cards' | 'crossed_planes';
export type EdgeMode = 'mirror' | 'metallic' | 'solid';
export type BackMode = 'mirror' | 'same' | 'solid';

export interface DepthSettings {
  mode: DepthMode;
  thickness: number; // 0.04 to 1.4
  bevel: number; // 0 to 0.14
  reliefStrength: number; // -0.35 to 0.35
  alphaThreshold: number; // 0.05 to 0.9
  cardCount: number; // 1 to 12 layers for alpha_cards
  crossPlanes: number; // 3 to 12 intersecting planes for crossed_planes
  crossCanopy: boolean; // optional horizontal canopy plane for trees
  pivotX: number; // -0.45 to 0.45 horizontal center offset
  pivotY: number; // -0.45 to 0.45 vertical center offset
  edgeMode: EdgeMode;
  edgeColor: string;
  backMode: BackMode;
  backColor: string;
  scale: number; // 0.5 to 1.5
  brightness: number; // 0.5 to 1.6
  contrast: number; // 0.5 to 1.8
  saturation: number; // 0 to 2.0
}

export type MotionType =
  | 'turntable'
  | 'flip_x'
  | 'tumble'
  | 'pendulum'
  | 'coin_float'
  | 'snap_spin'
  | 'orbit_tilt';

export type EasingType = 'linear' | 'smooth' | 'elastic' | 'pulse';
export type TransitionType = 'cut' | 'spin_whip' | 'scale_pop';

export interface SlideMotionSettings {
  type: MotionType;
  duration: number; // seconds
  rotations: number; // turns per slide
  direction: 1 | -1;
  tiltX: number; // degrees
  tiltZ: number; // degrees
  floatAmplitude: number; // 0 to 0.35
  easing: EasingType;
}

export type MetallicTintPreset = 'chrome' | 'gold' | 'copper' | 'obsidian' | 'iridescent' | 'custom';

export interface MetallicShaderConfig {
  enabled: boolean;
  intensity: number; // 0..1 blend over diffuse
  metalness: number; // 0..1
  roughness: number; // 0.04..1
  fresnel: number; // 0..1.5
  envIntensity: number; // 0..2.5
  tintPreset: MetallicTintPreset;
  customTint: string;
  lightAngle: number; // 0..360
}

export type PosterizePaletteMode = 'original' | 'duotone' | 'tricolor';

export interface PosterizeShaderConfig {
  enabled: boolean;
  levels: number; // 2..16
  edgeSoftness: number; // 0..1
  saturation: number; // 0..2
  paletteMode: PosterizePaletteMode;
  shadowColor: string;
  midColor: string;
  highlightColor: string;
}

export type DitherPattern = 'bayer2' | 'bayer4' | 'bayer8' | 'halftone' | 'scanline';
export type DitherColorDepth = '1bit' | '2bit' | '4bit' | 'rgb';

export interface DitherShaderConfig {
  enabled: boolean;
  pattern: DitherPattern;
  pixelScale: number; // 1..10
  colorDepth: DitherColorDepth;
  intensity: number; // 0..1
  darkColor: string;
  lightColor: string;
}

export type PixelateStyle = 'clean' | 'beveled' | 'voronoi' | 'crt';

export interface PixelateShaderConfig {
  enabled: boolean;
  resolution: number; // 16..160 virtual pixel grid across frame
  style: PixelateStyle;
  gridStrength: number; // 0..1
  jitter: number; // 0..0.5 procedural variation
  animSpeed: number; // 0..3 procedural animation speed
  intensity: number; // 0..1
  outlineStrength: number; // 0..1 crisp 1-pixel pixel-art outline
  outlineColor: string;
}

export type ShaderModuleKey = 'pixelate' | 'metallic' | 'posterize' | 'dither';

export interface SlideShaderStack {
  order: ShaderModuleKey[];
  pixelate: PixelateShaderConfig;
  metallic: MetallicShaderConfig;
  posterize: PosterizeShaderConfig;
  dither: DitherShaderConfig;
}

export interface Slide {
  id: string;
  title: string;
  media: SlideMedia;
  depth: DepthSettings;
  motion: SlideMotionSettings;
  shaders: SlideShaderStack;
  transition: TransitionType;
}

export type BackgroundPreset =
  | 'studio_dark'
  | 'studio_light'
  | 'chroma_green'
  | 'chroma_blue'
  | 'chroma_magenta'
  | 'transparent'
  | 'custom';

export type AspectRatioPreset = '1:1' | '16:9' | '9:16' | '4:5';

export interface ProjectSettings {
  background: BackgroundPreset;
  customBgColor: string;
  aspectRatio: AspectRatioPreset;
  loopAll: boolean;
}

export const BACKGROUND_PRESETS: Array<{
  id: BackgroundPreset;
  label: string;
  color: string | null;
  swatch: string;
}> = [
  { id: 'chroma_green', label: 'Green screen', color: '#00FF00', swatch: '#00FF00' },
  { id: 'chroma_blue', label: 'Blue screen', color: '#0000FF', swatch: '#0047FF' },
  { id: 'chroma_magenta', label: 'Magenta screen', color: '#FF00FF', swatch: '#FF00FF' },
  { id: 'transparent', label: 'Transparent', color: null, swatch: 'transparent' },
  { id: 'studio_dark', label: 'Dark studio', color: '#0E1015', swatch: '#0E1015' },
  { id: 'studio_light', label: 'Infinite white', color: '#F3F4F6', swatch: '#F3F4F6' },
  { id: 'custom', label: 'Custom color', color: '#1A1E29', swatch: '#1A1E29' },
];

export const ASPECT_RATIOS: Record<AspectRatioPreset, { label: string; ratio: number; exportW: number; exportH: number }> = {
  '1:1': { label: '1:1 Square', ratio: 1, exportW: 720, exportH: 720 },
  '16:9': { label: '16:9 Widescreen', ratio: 16 / 9, exportW: 960, exportH: 540 },
  '9:16': { label: '9:16 Portrait', ratio: 9 / 16, exportW: 540, exportH: 960 },
  '4:5': { label: '4:5 Portrait', ratio: 4 / 5, exportW: 640, exportH: 800 },
};

export const MOTION_PRESETS: Array<{ id: MotionType; label: string; desc: string }> = [
  { id: 'turntable', label: 'Turntable 360°', desc: 'Continuous Y-axis spin' },
  { id: 'coin_float', label: 'Floating coin', desc: 'Horizontal spin with vertical float' },
  { id: 'orbit_tilt', label: 'Tilted orbit', desc: 'Stylized axial rotation' },
  { id: 'tumble', label: 'Three-axis tumble', desc: 'Free rotation on X, Y and Z' },
  { id: 'flip_x', label: 'Vertical flip', desc: 'Somersault on the X axis' },
  { id: 'pendulum', label: 'Soft pendulum', desc: 'Gentle back-and-forth swing' },
  { id: 'snap_spin', label: 'Elastic spin', desc: 'Quick acceleration on each turn' },
];

export function createDefaultDepth(overrides?: Partial<DepthSettings>): DepthSettings {
  return {
    mode: 'extrude',
    thickness: 0.28,
    bevel: 0.045,
    reliefStrength: 0.08,
    alphaThreshold: 0.25,
    cardCount: 1,
    crossPlanes: 4,
    crossCanopy: false,
    pivotX: 0,
    pivotY: 0,
    edgeMode: 'mirror',
    edgeColor: '#d4d8e0',
    backMode: 'mirror',
    backColor: '#1b1f29',
    scale: 1.0,
    brightness: 1.0,
    contrast: 1.0,
    saturation: 1.0,
    ...overrides,
  };
}

export function createDefaultMotion(overrides?: Partial<SlideMotionSettings>): SlideMotionSettings {
  return {
    type: 'turntable',
    duration: 3.5,
    rotations: 1,
    direction: 1,
    tiltX: 8,
    tiltZ: 0,
    floatAmplitude: 0.08,
    easing: 'linear',
    ...overrides,
  };
}

export function createDefaultShaders(overrides?: {
  order?: ShaderModuleKey[];
  pixelate?: Partial<PixelateShaderConfig>;
  metallic?: Partial<MetallicShaderConfig>;
  posterize?: Partial<PosterizeShaderConfig>;
  dither?: Partial<DitherShaderConfig>;
}): SlideShaderStack {
  return {
    order: overrides?.order ?? ['pixelate', 'metallic', 'posterize', 'dither'],
    pixelate: {
      enabled: false,
      resolution: 56,
      style: 'clean',
      gridStrength: 0.2,
      jitter: 0.08,
      animSpeed: 0.4,
      intensity: 1.0,
      outlineStrength: 0.0,
      outlineColor: '#090b10',
      ...overrides?.pixelate,
    },
    metallic: {
      enabled: false,
      intensity: 0.85,
      metalness: 0.92,
      roughness: 0.18,
      fresnel: 0.75,
      envIntensity: 1.4,
      tintPreset: 'chrome',
      customTint: '#e2e8f0',
      lightAngle: 42,
      ...overrides?.metallic,
    },
    posterize: {
      enabled: false,
      levels: 5,
      edgeSoftness: 0.12,
      saturation: 1.15,
      paletteMode: 'original',
      shadowColor: '#0f172a',
      midColor: '#f59e0b',
      highlightColor: '#fef3c7',
      ...overrides?.posterize,
    },
    dither: {
      enabled: false,
      pattern: 'bayer4',
      pixelScale: 3,
      colorDepth: '2bit',
      intensity: 0.9,
      darkColor: '#0b0e14',
      lightColor: '#f8fafc',
      ...overrides?.dither,
    },
  };
}
