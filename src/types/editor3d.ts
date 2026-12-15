export type PrimitiveShape = 'box' | 'gable' | 'spire' | 'cylinder' | 'wedge' | 'plane' | 'custom_mesh';

export type FaceSlotId = 'front' | 'back' | 'right' | 'left' | 'top' | 'bottom';

export interface TextureAsset {
  id: string;
  name: string;
  canvas: HTMLCanvasElement;
  dataUrl: string;
  width: number;
  height: number;
  hasAlpha: boolean;
}

export interface FaceCropMapping {
  textureId: string | null;
  x: number; // normalized 0..1 from left
  y: number; // normalized 0..1 from top
  w: number; // normalized 0..1 width
  h: number; // normalized 0..1 height
  rotation: 0 | 90 | 180 | 270;
  flipX: boolean;
  tint: string; // fallback/tint color hex
}

export interface EditorPart {
  id: string;
  name: string;
  role?: string;
  shape: PrimitiveShape;
  radialSegments?: 6 | 12;
  cylinderTopRatio?: number;
  snowSeed?: number;
  customGeoId?: string;
  customTriCount?: number;
  position: [number, number, number];
  rotation: [number, number, number]; // degrees
  scale: [number, number, number];
  alphaCutout: boolean;
  faces: Record<FaceSlotId, FaceCropMapping>;
}

export type VariantFaceMap = Record<string, Record<FaceSlotId, FaceCropMapping>>;

export type OctahedralProjection = 'hemi' | 'full';
export type OctahedralGridSize = 4 | 6 | 8 | 12;
export type OctahedralTileSize = 64 | 128 | 256;

export interface OctahedralSettings {
  projection: OctahedralProjection;
  gridSize: OctahedralGridSize;
  tileSize: OctahedralTileSize;
  smoothBlend: boolean;
  useNormalLighting: boolean;
  alphaTest: number;
}

export type EditorViewMode = 'lowpoly' | 'impostor' | 'atlas';
export type ModelPresetId = 'signal' | 'kiosk' | 'radio' | 'quay_light' | 'desk' | 'acacia' | 'wand' | 'ink';

export const FACE_LABELS: Record<FaceSlotId, string> = {
  front: 'Front',
  back: 'Back',
  right: 'Right',
  left: 'Left',
  top: 'Top / Roof',
  bottom: 'Bottom',
};

export const SHAPE_LABELS: Record<PrimitiveShape, string> = {
  box: 'Block / Box',
  gable: 'House with roof',
  spire: 'Spire / Pyramid',
  cylinder: 'Column / Tower',
  wedge: 'Roof / Ramp',
  plane: 'Plane / Card',
  custom_mesh: '3D model',
};

export const SHAPE_AVAILABLE_FACES: Record<PrimitiveShape, FaceSlotId[]> = {
  box: ['front', 'back', 'right', 'left', 'top', 'bottom'],
  gable: ['front', 'back', 'right', 'left', 'top', 'bottom'],
  spire: ['front', 'right', 'back', 'left', 'bottom'],
  cylinder: ['front', 'top', 'bottom'],
  wedge: ['front', 'back', 'right', 'left', 'top', 'bottom'],
  plane: ['front'],
  custom_mesh: ['front'],
};

export function createDefaultFaceCrop(overrides?: Partial<FaceCropMapping>): FaceCropMapping {
  return {
    textureId: null,
    x: 0,
    y: 0,
    w: 1,
    h: 1,
    rotation: 0,
    flipX: false,
    tint: '#CBD5E1',
    ...overrides,
  };
}

export function createDefaultFaces(overrides?: Partial<Record<FaceSlotId, Partial<FaceCropMapping>>>): Record<FaceSlotId, FaceCropMapping> {
  return {
    front: createDefaultFaceCrop({ tint: '#E2E8F0', ...overrides?.front }),
    back: createDefaultFaceCrop({ tint: '#CBD5E1', ...overrides?.back }),
    right: createDefaultFaceCrop({ tint: '#94A3B8', ...overrides?.right }),
    left: createDefaultFaceCrop({ tint: '#94A3B8', ...overrides?.left }),
    top: createDefaultFaceCrop({ tint: '#64748B', ...overrides?.top }),
    bottom: createDefaultFaceCrop({ tint: '#475569', ...overrides?.bottom }),
  };
}
