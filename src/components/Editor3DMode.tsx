import { parseRecipe } from '../utils/recipe';
import { CharacterStudio } from './CharacterStudio';
import { navigate, useRoute } from '../utils/navigation';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { PosterOverlays } from './PosterOverlays';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  Box,
  Camera,
  Copy,
  Crop,
  Download,
  FlipHorizontal,
  Grid,
  Layers,
  Move,
  Plus,
  RefreshCw,
  RotateCw,
  Sliders,
  Sparkles,
  Sun,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  createDefaultFaces,
  EditorPart,
  EditorViewMode,
  FACE_LABELS,
  FaceCropMapping,
  FaceSlotId,
  ModelPresetId,
  OctahedralGridSize,
  OctahedralSettings,
  OctahedralTileSize,
  PrimitiveShape,
  SHAPE_AVAILABLE_FACES,
  SHAPE_LABELS,
  TextureAsset,
} from '../types/editor3d';
import { createDefaultShaders, SlideShaderStack } from '../types/studio';
import {
  buildEditorPartGeometry,
  getPartTriangleCount,
} from '../utils/editor3dGeometry';
import {
  createPresetModel,
  loadStarterTextureAssets,
  loadTextureAssetFromFile,
} from '../utils/editor3dPresets';
import { isSupported3DModelFile, load3DModelFile } from '../utils/model3dLoader';
import {
  BakedOctahedralAtlas,
  bakeOctahedralImpostor,
  createOctahedralImpostorMaterial,
  exportCanvasPng,
  exportImpostorQuadToGlb,
  exportLowPolyGroupToGlb,
  exportLowPolyGroupToObj,
  syncOctahedralImpostorUniforms,
} from '../utils/octahedralImpostor';
import {
  hasAnyActiveShader,
  loadSessionShaderPreset,
  saveSessionShaderPreset,
  TexturePostProcessor,
} from '../utils/texturePostProcessor';
import {
  applyExportNormalMaps,
  attachRuntimeNormalRelief,
  clearExportNormalMaps,
  createDefaultNormalRelief,
  NormalReliefSettings,
  resolveReliefDepth,
  syncRuntimeNormalRelief,
} from '../utils/normalRelief';
import { Editor3DShaderPanel } from './Editor3DShaderPanel';
import { PhotoCropPad } from './PhotoCropPad';

type InspectorTab3D = 'crop' | 'transform' | 'shaders' | 'light' | 'impostor';

interface ViewportLightSettings {
  keyAzimuth: number; // degrees
  keyElevation: number; // degrees
  keyIntensity: number;
  fillIntensity: number;
  ambientIntensity: number;
  envIntensity: number;
  exposure: number;
}

const DEFAULT_LIGHTS: ViewportLightSettings = {
  keyAzimuth: 38,
  keyElevation: 52,
  keyIntensity: 2.8,
  fillIntensity: 0.7,
  ambientIntensity: 0.3,
  envIntensity: 0.25,
  exposure: 1.0,
};

const FACE_SLOTS: FaceSlotId[] = ['front', 'back', 'right', 'left', 'top', 'bottom'];

function detectSoftwareWebGL(): boolean {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

function makePartId(): string {
  return `part_${Math.random().toString(36).slice(2, 8)}_${Date.now().toString(36)}`;
}

interface NumberInputRowProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit?: string;
  onChange: (v: number) => void;
}

const NumberInputRow: React.FC<NumberInputRowProps> = ({
  label,
  value,
  min,
  max,
  step,
  unit = '',
  onChange,
}) => (
  <div className="space-y-1">
    <div className="flex items-center justify-between text-xs">
      <span className="text-[#C9C9C4]">{label}</span>
      <span className="font-mono-nums text-[#F2F2F0]">
        {value.toFixed(step >= 1 ? 0 : 2)}
        {unit}
      </span>
    </div>
    <input
      type="range"
      className="studio-slider"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(parseFloat(e.target.value))}
    />
  </div>
);

const categories = [
  { id: "buildings", label: "Buildings" },
  { id: "objects", label: "Objects" },
  { id: "props", label: "Props" },
  { id: "furniture", label: "Furniture" },
  { id: "trees", label: "Trees" },
  { id: "weapons", label: "Fantasy" },
  { id: "items", label: "Items" },
  { id: "character", label: "Character" },
] as const;
type PresetCategory = typeof categories[number]["id"];

const BUILDING_PRESETS = [{id:'signal',label:'Signal Point'},{id:'kiosk',label:'Harbor Kiosk'}] as const;
const OBJECT_PRESETS = [{id:'radio',label:'Travel Radio'}] as const;
const PROP_PRESETS = [{id:'quay_light',label:'Quay Light'}] as const;
const FURNITURE_PRESETS = [{id:'desk',label:'Map Desk'}] as const;
const TREE_PRESETS = [{id:'acacia',label:'Island Acacia'}] as const;
const WEAPON_PRESETS = [{id:'wand',label:'Tide Wand'}] as const;
const ITEM_PRESETS = [{id:'ink',label:'Tidal Ink'}] as const;
const presetLists = { buildings: BUILDING_PRESETS, objects: OBJECT_PRESETS, props: PROP_PRESETS, furniture: FURNITURE_PRESETS, trees: TREE_PRESETS, weapons: WEAPON_PRESETS, items: ITEM_PRESETS, character: [] };

const PRIMITIVE_SHAPES: PrimitiveShape[] = [
  'box',
  'gable',
  'spire',
  'cylinder',
  'wedge',
  'plane',
];

export const Editor3DMode: React.FC = () => {
  const loading = useRef<Promise<TextureAsset[]> | null>(null);
  const [assets, setAssets] = useState<TextureAsset[] | null>(null);
  useEffect(() => {
    let cancelled = false;
    loading.current ??= loadStarterTextureAssets();
    loading.current.then(result => { if (!cancelled) setAssets(result); });
    return () => { cancelled = true; };
  }, []);
  if (!assets) return <div role="status" className="flex flex-1 items-center justify-center text-xs">Loading textures…</div>;
  return <EditorWorkspace starterAssets={assets} />;
};

const EditorWorkspace = ({ starterAssets }: { starterAssets: TextureAsset[] }) => {
  const initialSessionRef = useRef<ReturnType<typeof loadSessionShaderPreset> | null>(null);
  if (!initialSessionRef.current) {
    initialSessionRef.current = loadSessionShaderPreset();
  }

  const [textures, setTextures] = useState<TextureAsset[]>(starterAssets);
  const [displayTextures, setDisplayTextures] = useState<TextureAsset[]>(starterAssets);
  const [parts, setParts] = useState<EditorPart[]>(() =>
    createPresetModel('signal', starterAssets)
  );
  const [initialized, setInitialized] = useState(false);

  const [activePreset, setActivePreset] = useState<ModelPresetId | 'custom_imported'>('signal');
  const [importedModelName, setImportedModelName] = useState<string | null>(null);
  const [isLoadingModel, setIsLoadingModel] = useState(false);
  const route = useRoute();
  const owner = categories.find(c=>presetLists[c.id].some(p=>p.id===route.get('preset')));
  const requestedPreset = owner ? presetLists[owner.id].find(p=>p.id===route.get('preset'))?.id : undefined;
  const presetCategory = categories.find(c=>c.id===route.get('category'))?.id ?? owner?.id ?? 'buildings';
  const setPresetCategory = (category:PresetCategory) => {
    if (category===presetCategory) return;
    const preset = category==='character' ? null : activePreset==='custom_imported'
      ? null : activePreset;
    navigate({category,preset,character:null,animation:null});
  };
  const [selectedPartId, setSelectedPartId] = useState<string>('');
  const [selectedFace, setSelectedFace] = useState<FaceSlotId>('front');
  const [activeTextureId, setActiveTextureId] = useState<string>(starterAssets[0].id);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab3D>('crop');
  const [viewMode, setViewMode] = useState<EditorViewMode>('lowpoly');
  const [wireframe, setWireframe] = useState(false);
  const [viewportDropActive, setViewportDropActive] = useState(false);
  const [railDropActive, setRailDropActive] = useState(false);
  const DEFAULT_RAIL_WIDTH = 445;
  const [railWidth, setRailWidth] = useState(DEFAULT_RAIL_WIDTH);
  const railResizeRef = useRef<{ startX: number; startWidth: number } | null>(null);
  const [uploadErr, setUploadErr] = useState<string | null>(null);
  const [bakeStatus, setBakeStatus] = useState<string | null>(null);

  const [sessionPostEnabled, setSessionPostEnabled] = useState<boolean>(
    initialSessionRef.current.enabled
  );
  const [sessionShaders, setSessionShaders] = useState<SlideShaderStack>(
    initialSessionRef.current.shaders
  );
  const [savedPresetNotice, setSavedPresetNotice] = useState(false);

  const [normalRelief, setNormalRelief] = useState<NormalReliefSettings>(createDefaultNormalRelief);
  const [lightSettings, setLightSettings] = useState<ViewportLightSettings>(DEFAULT_LIGHTS);

  const [octaSettings, setOctaSettings] = useState<OctahedralSettings>({
    projection: 'hemi',
    gridSize: 8,
    tileSize: 128,
    smoothBlend: true,
    useNormalLighting: true,
    alphaTest: 0.35,
  });

  const [bakedAtlas, setBakedAtlas] = useState<BakedOctahedralAtlas | null>(null);
  const [atlasViewTab, setAtlasViewTab] = useState<'albedo' | 'normal'>('albedo');

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const modelFileInputRef = useRef<HTMLInputElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const customGeoCacheRef = useRef<Map<string, THREE.BufferGeometry>>(new Map());
  const postProcessorRef = useRef<TexturePostProcessor | null>(null);
  const normalReliefRef = useRef<NormalReliefSettings>(normalRelief);
  normalReliefRef.current = normalRelief;
  const processedCanvasMapRef = useRef<Map<string, HTMLCanvasElement>>(new Map());

  // Sync initial selection once
  useEffect(() => {
    if (!initialized && parts.length > 0) {
      setSelectedPartId(parts[0].id);
      setInitialized(true);
    }
  }, [initialized, parts]);

  const activePart = useMemo(
    () => parts.find((p) => p.id === selectedPartId) ?? parts[0] ?? null,
    [parts, selectedPartId]
  );

  const availableFaces = activePart ? SHAPE_AVAILABLE_FACES[activePart.shape] : FACE_SLOTS;
  const safeFace: FaceSlotId = availableFaces.includes(selectedFace)
    ? selectedFace
    : availableFaces[0] ?? 'front';

  const activeCrop = activePart?.faces[safeFace] ?? createDefaultFaces().front;
  const activeCropTexture = useMemo(() => {
    if (activeCrop.textureId) {
      const found = displayTextures.find((t) => t.id === activeCrop.textureId);
      if (found) return found;
    }
    return displayTextures.find((t) => t.id === activeTextureId) ?? displayTextures[0] ?? null;
  }, [activeCrop.textureId, activeTextureId, displayTextures]);

  const totalTriangles = useMemo(
    () => parts.reduce((acc, p) => acc + getPartTriangleCount(p), 0),
    [parts]
  );

  // Textures actually used by the current model (for the per-material depth sliders)
  const reliefTextureOptions = useMemo(() => {
    const usedIds = new Set<string>();
    for (const part of parts) {
      for (const slot of FACE_SLOTS) {
        const id = part.faces[slot].textureId;
        if (id) usedIds.add(id);
      }
    }
    return textures.filter((t) => usedIds.has(t.id));
  }, [parts, textures]);

  // Three.js mutable runtime refs
  const threeRef = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    controls: OrbitControls;
    modelGroup: THREE.Group;
    selectionHelper: THREE.BoxHelper | null;
    impostorMesh: THREE.Mesh;
    impostorMaterial: THREE.ShaderMaterial;
    albedoTex: THREE.CanvasTexture | null;
    normalTex: THREE.CanvasTexture | null;
    texCache: Map<string, THREE.CanvasTexture>;
    partMeshes: Map<string, THREE.Mesh>;
    bakedAtlas: BakedOctahedralAtlas | null;
    hemi: THREE.HemisphereLight;
    keyLight: THREE.DirectionalLight;
    rimLight: THREE.DirectionalLight;
  } | null>(null);

  const stateRef = useRef({
    parts,
    textures,
    selectedPartId: activePart?.id ?? '',
    viewMode,
    wireframe,
    octaSettings,
    sessionPostEnabled,
    sessionShaders,
  });
  stateRef.current = {
    parts,
    textures,
    selectedPartId: activePart?.id ?? '',
    viewMode,
    wireframe,
    octaSettings,
    sessionPostEnabled,
    sessionShaders,
  };

  // Rebuild Three.js model group whenever parts, textures, post-processing, or wireframe change
  const syncModelMeshes = () => {
    const ctx = threeRef.current;
    if (!ctx) return;

    const {
      parts: curParts,
      textures: curTextures,
      wireframe: wf,
      selectedPartId: selId,
      sessionPostEnabled: postOn,
      sessionShaders: sh,
    } = stateRef.current;

    const crispNearest = postOn && (sh.pixelate.enabled || sh.dither.enabled);

    // 1. Sync texture cache
    const maxAniso = Math.min(8, ctx.renderer.capabilities.getMaxAnisotropy());
    const liveTexIds = new Set(curTextures.map((t) => t.id));
    for (const [tid, cTex] of ctx.texCache.entries()) {
      if (!liveTexIds.has(tid)) {
        cTex.dispose();
        ctx.texCache.delete(tid);
      }
    }
    for (const asset of curTextures) {
      const targetCanvas =
        postOn && hasAnyActiveShader(sh)
          ? processedCanvasMapRef.current.get(asset.id) ?? asset.canvas
          : asset.canvas;

      let tex = ctx.texCache.get(asset.id);
      if (!tex) {
        tex = new THREE.CanvasTexture(targetCanvas);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.wrapS = THREE.ClampToEdgeWrapping;
        tex.wrapT = THREE.ClampToEdgeWrapping;
        ctx.texCache.set(asset.id, tex);
      } else if (tex.image !== targetCanvas) {
        tex.image = targetCanvas;
      }

      if (crispNearest) {
        tex.minFilter = THREE.NearestFilter;
        tex.magFilter = THREE.NearestFilter;
        tex.generateMipmaps = false;
        tex.anisotropy = 1;
      } else {
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.generateMipmaps = true;
        tex.anisotropy = maxAniso;
      }
      tex.needsUpdate = true;
    }

    // 2. Dispose previous part meshes
    for (const mesh of ctx.partMeshes.values()) {
      ctx.modelGroup.remove(mesh);
      mesh.geometry.dispose();
      if (Array.isArray(mesh.material)) {
        mesh.material.forEach((m) => m.dispose());
      } else {
        mesh.material.dispose();
      }
    }
    ctx.partMeshes.clear();

    if (ctx.selectionHelper) {
      ctx.scene.remove(ctx.selectionHelper);
      ctx.selectionHelper.dispose();
      ctx.selectionHelper = null;
    }

    // 2b. Prune unused imported custom geometries
    const liveCustomGeoIds = new Set(
      curParts.map((p) => p.customGeoId).filter((id): id is string => Boolean(id))
    );
    for (const [gid, cGeo] of customGeoCacheRef.current.entries()) {
      if (!liveCustomGeoIds.has(gid)) {
        cGeo.dispose();
        customGeoCacheRef.current.delete(gid);
      }
    }

    // 3. Build fresh low-poly meshes
    for (const part of curParts) {
      const customGeo = part.customGeoId ? customGeoCacheRef.current.get(part.customGeoId) : undefined;
      const geo = buildEditorPartGeometry(part, customGeo);
      const mats = FACE_SLOTS.map((slot) => {
        const faceCfg = part.faces[slot];
        const tex = faceCfg.textureId ? ctx.texCache.get(faceCfg.textureId) ?? null : null;
        const mat = new THREE.MeshStandardMaterial({
          name: `${part.id}_${slot}`,
          map: tex,
          color: tex ? new THREE.Color(0xffffff) : new THREE.Color(faceCfg.tint || '#cbd5e1'),
          roughness: 0.72,
          metalness: 0.08,
          side: part.shape === 'plane' || part.alphaCutout ? THREE.DoubleSide : THREE.FrontSide,
          alphaTest: part.alphaCutout ? 0.36 : 0,
          wireframe: wf,
        });
        mat.userData.textureId = faceCfg.textureId ?? null;
        attachRuntimeNormalRelief(
          mat,
          resolveReliefDepth(normalReliefRef.current, faceCfg.textureId),
          faceCfg.textureId
        );
        return mat;
      });

      const mesh = new THREE.Mesh(geo, mats);
      mesh.name = part.id;
      mesh.userData.partId = part.id;
      mesh.position.set(part.position[0], part.position[1], part.position[2]);
      mesh.rotation.set(
        THREE.MathUtils.degToRad(part.rotation[0]),
        THREE.MathUtils.degToRad(part.rotation[1]),
        THREE.MathUtils.degToRad(part.rotation[2])
      );
      mesh.scale.set(part.scale[0], part.scale[1], part.scale[2]);
      ctx.modelGroup.add(mesh);
      ctx.partMeshes.set(part.id, mesh);

      if (part.id === selId && stateRef.current.viewMode === 'lowpoly') {
        const helper = new THREE.BoxHelper(mesh, 0xf59e0b);
        ctx.scene.add(helper);
        ctx.selectionHelper = helper;
      }
    }
  };

  const runOctahedralBake = () => {
    const ctx = threeRef.current;
    if (!ctx) return;

    // Temporarily ensure modelGroup is visible and non-wireframe for clean baking
    const prevWireStates: Array<{ mat: THREE.MeshStandardMaterial; wf: boolean }> = [];
    ctx.modelGroup.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const m = (obj as THREE.Mesh).material;
        const arr = Array.isArray(m) ? m : [m];
        arr.forEach((mat) => {
          const std = mat as THREE.MeshStandardMaterial;
          if (std.wireframe) {
            prevWireStates.push({ mat: std, wf: std.wireframe });
            std.wireframe = false;
          }
        });
      }
    });

    const atlas = bakeOctahedralImpostor(ctx.renderer, ctx.modelGroup, stateRef.current.octaSettings);

    for (const p of prevWireStates) p.mat.wireframe = p.wf;

    ctx.albedoTex?.dispose();
    ctx.normalTex?.dispose();

    const albedoTex = new THREE.CanvasTexture(atlas.albedoCanvas);
    albedoTex.colorSpace = THREE.SRGBColorSpace;
    albedoTex.minFilter = THREE.LinearFilter;
    albedoTex.magFilter = THREE.LinearFilter;
    albedoTex.needsUpdate = true;

    const normalTex = new THREE.CanvasTexture(atlas.normalCanvas);
    normalTex.colorSpace = THREE.NoColorSpace;
    normalTex.minFilter = THREE.LinearFilter;
    normalTex.magFilter = THREE.LinearFilter;
    normalTex.needsUpdate = true;

    ctx.albedoTex = albedoTex;
    ctx.normalTex = normalTex;
    ctx.bakedAtlas = atlas;

    ctx.impostorMesh.position.copy(atlas.center);
    syncOctahedralImpostorUniforms(
      ctx.impostorMaterial,
      albedoTex,
      normalTex,
      atlas,
      stateRef.current.octaSettings
    );

    setBakedAtlas(atlas);
    setBakeStatus(
      `Atlas ${atlas.gridSize}×${atlas.gridSize} (${atlas.albedoCanvas.width}px) generated!`
    );
    setTimeout(() => setBakeStatus(null), 2600);
  };

  // Initialize Three.js WebGL Viewport once
  useEffect(() => {
    const mountEl = canvasMountRef.current;
    const containerEl = containerRef.current;
    if (!mountEl || !containerEl) return;

    const isSoftwareGl = detectSoftwareWebGL();
    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      alpha: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true,
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));

    const rect = containerEl.getBoundingClientRect();
    const w = Math.max(100, Math.floor(rect.width));
    const h = Math.max(100, Math.floor(rect.height));
    renderer.setSize(w, h);

    mountEl.innerHTML = '';
    mountEl.appendChild(renderer.domElement);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#0E1118');

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmrem.dispose();

    scene.environmentIntensity = DEFAULT_LIGHTS.envIntensity;

    const hemi = new THREE.HemisphereLight(0xf8fafc, 0x1e293b, DEFAULT_LIGHTS.ambientIntensity);
    const key = new THREE.DirectionalLight(0xfff7ed, DEFAULT_LIGHTS.keyIntensity);
    key.position.set(3.5, 5.5, 4.5);
    const rim = new THREE.DirectionalLight(0x93c5fd, DEFAULT_LIGHTS.fillIntensity);
    rim.position.set(-4, 2.5, -4);
    scene.add(hemi, key, rim);

    const grid = new THREE.GridHelper(10, 20, 0x2a3142, 0x191e29);
    scene.add(grid);

    const camera = new THREE.PerspectiveCamera(40, w / h, 0.05, 100);
    camera.position.set(2.4, 1.85, 3.6);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.target.set(0, 0.9, 0);
    controls.minDistance = 1.1;
    controls.maxDistance = 14;
    controls.update();

    const modelGroup = new THREE.Group();
    modelGroup.name = 'LowPolyModel';
    scene.add(modelGroup);

    const impostorMaterial = createOctahedralImpostorMaterial();
    const impostorGeo = new THREE.PlaneGeometry(1, 1);
    const impostorMesh = new THREE.Mesh(impostorGeo, impostorMaterial);
    impostorMesh.name = 'OctahedralImpostorBillboard';
    impostorMesh.visible = false;
    scene.add(impostorMesh);

    threeRef.current = {
      renderer,
      scene,
      camera,
      controls,
      modelGroup,
      selectionHelper: null,
      impostorMesh,
      impostorMaterial,
      albedoTex: null,
      normalTex: null,
      texCache: new Map(),
      partMeshes: new Map(),
      bakedAtlas: null,
      hemi,
      keyLight: key,
      rimLight: rim,
    };

    syncModelMeshes();

    // Click-to-select piece via raycasting
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    let downX = 0;
    let downY = 0;

    const onPointerDown = (ev: PointerEvent) => {
      downX = ev.clientX;
      downY = ev.clientY;
    };

    const onPointerUp = (ev: PointerEvent) => {
      if (stateRef.current.viewMode !== 'lowpoly') return;
      if (Math.hypot(ev.clientX - downX, ev.clientY - downY) > 5) return;
      const b = renderer.domElement.getBoundingClientRect();
      pointerNdc.x = ((ev.clientX - b.left) / Math.max(1, b.width)) * 2 - 1;
      pointerNdc.y = -((ev.clientY - b.top) / Math.max(1, b.height)) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(modelGroup.children, false);
      if (hits.length > 0) {
        const hitPartId = hits[0].object.userData.partId as string | undefined;
        if (hitPartId) {
          setSelectedPartId(hitPartId);
        }
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const nw = Math.max(100, Math.floor(entry.contentRect.width));
        const nh = Math.max(100, Math.floor(entry.contentRect.height));
        camera.aspect = nw / nh;
        camera.updateProjectionMatrix();
        renderer.setSize(nw, nh);
      }
    });
    ro.observe(containerEl);

    let frameId = 0;
    let disposed = false;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (typeof gl.fenceSync === 'function') {
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (disposed) return;
          const status = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
          if (status === gl.UNSIGNALED) {
            frameId = window.setTimeout(poll, 5);
          } else {
            if (sync) gl.deleteSync(sync);
            frameId = window.setTimeout(cb, 80);
          }
        };
        frameId = window.setTimeout(poll, 5);
      } else {
        frameId = window.setTimeout(cb, 80);
      }
    }

    function tick() {
      if (disposed) return;
      if (!renderer.domElement.getClientRects().length) {
        frameId = requestAnimationFrame(tick);
        return;
      }
      controls.update();
      const ctx = threeRef.current;
      if (ctx) {
        const isImp = stateRef.current.viewMode === 'impostor';
        ctx.modelGroup.visible = !isImp;
        ctx.impostorMesh.visible = isImp;
        if (ctx.selectionHelper) {
          ctx.selectionHelper.visible = !isImp;
        }
      }
      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    }

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      ro.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      controls.dispose();
      const ctx = threeRef.current;
      if (ctx) {
        ctx.albedoTex?.dispose();
        ctx.normalTex?.dispose();
        for (const t of ctx.texCache.values()) t.dispose();
        for (const m of ctx.partMeshes.values()) {
          m.geometry.dispose();
          if (Array.isArray(m.material)) m.material.forEach((mat) => mat.dispose());
          else m.material.dispose();
        }
        ctx.selectionHelper?.dispose();
      }
      for (const g of customGeoCacheRef.current.values()) {
        g.dispose();
      }
      customGeoCacheRef.current.clear();
      impostorGeo.dispose();
      impostorMaterial.dispose();
      envTex.dispose();
      postProcessorRef.current?.dispose();
      postProcessorRef.current = null;
      renderer.dispose();
      threeRef.current = null;
    };
  }, []);

  const pendingFrameRef = useRef(false);

  // Persist Session Shader Preset in sessionStorage so it remains active for all textures & mode switches
  useEffect(() => {
    saveSessionShaderPreset(sessionPostEnabled, sessionShaders);
  }, [sessionPostEnabled, sessionShaders]);

  // Process all textures with Session Post-Processing shaders in real time
  useEffect(() => {
    const ctx = threeRef.current;
    if (!ctx) return;

    if (!postProcessorRef.current) {
      postProcessorRef.current = new TexturePostProcessor();
    }

    const activeEffects = sessionPostEnabled && hasAnyActiveShader(sessionShaders);

    if (!activeEffects) {
      processedCanvasMapRef.current.clear();
      syncModelMeshes();
      setDisplayTextures(textures);
      if (stateRef.current.viewMode === 'impostor' || stateRef.current.viewMode === 'atlas') {
        runOctahedralBake();
      }
      return;
    }

    let cancelled = false;
    let thumbTimer = 0;

    const rafId = requestAnimationFrame(() => {
      if (cancelled || !threeRef.current || !postProcessorRef.current) return;
      const processor = postProcessorRef.current;
      const renderer = threeRef.current.renderer;

      const nextMap = new Map<string, HTMLCanvasElement>();
      for (const asset of textures) {
        nextMap.set(asset.id, processor.processTexture(renderer, asset, sessionShaders));
      }
      processedCanvasMapRef.current = nextMap;
      syncModelMeshes();

      if (stateRef.current.viewMode === 'impostor' || stateRef.current.viewMode === 'atlas') {
        runOctahedralBake();
      }

      thumbTimer = window.setTimeout(() => {
        if (cancelled) return;
        setDisplayTextures(
          textures.map((asset) => {
            const c = nextMap.get(asset.id);
            if (!c || c === asset.canvas) return asset;
            return {
              ...asset,
              canvas: c,
              dataUrl: c.toDataURL('image/png'),
              width: c.width,
              height: c.height,
            };
          })
        );
      }, 90);
    });

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      clearTimeout(thumbTimer);
    };
  }, [textures, sessionPostEnabled, sessionShaders]);

  // Re-sync 3D meshes when parts, textures, wireframe, or selection changes
  useEffect(() => {
    syncModelMeshes();
    if (pendingFrameRef.current) {
      pendingFrameRef.current = false;
      frameModelCamera();
    }
  }, [parts, textures, wireframe, activePart?.id, viewMode]);

  // Apply the viewport light controls to the live lights (no rebuild needed)
  useEffect(() => {
    const ctx = threeRef.current;
    if (!ctx) return;
    const az = THREE.MathUtils.degToRad(lightSettings.keyAzimuth);
    const el = THREE.MathUtils.degToRad(lightSettings.keyElevation);
    const r = 7;
    ctx.keyLight.position.set(
      Math.cos(el) * Math.cos(az) * r,
      Math.sin(el) * r,
      Math.cos(el) * Math.sin(az) * r
    );
    ctx.keyLight.intensity = lightSettings.keyIntensity;
    ctx.rimLight.intensity = lightSettings.fillIntensity;
    ctx.rimLight.position.set(
      -Math.cos(el) * Math.cos(az) * r,
      Math.max(0.5, Math.sin(el) * r * 0.5),
      -Math.cos(el) * Math.sin(az) * r
    );
    ctx.hemi.intensity = lightSettings.ambientIntensity;
    ctx.scene.environmentIntensity = lightSettings.envIntensity;
    ctx.renderer.toneMappingExposure = lightSettings.exposure;
  }, [lightSettings]);

  // Update normal relief depth uniforms in real time without rebuilding meshes
  useEffect(() => {
    const ctx = threeRef.current;
    if (!ctx) return;
    syncRuntimeNormalRelief(ctx.modelGroup, normalRelief);
  }, [normalRelief]);

  // Re-sync impostor uniforms whenever octahedral settings change; rebake if grid/tile/projection changed
  useEffect(() => {
    const ctx = threeRef.current;
    if (!ctx) return;
    if (
      (viewMode === 'impostor' || viewMode === 'atlas') &&
      (!ctx.bakedAtlas ||
        ctx.bakedAtlas.gridSize !== octaSettings.gridSize ||
        ctx.bakedAtlas.tileSize !== octaSettings.tileSize ||
        ctx.bakedAtlas.projection !== octaSettings.projection)
    ) {
      runOctahedralBake();
      return;
    }
    syncOctahedralImpostorUniforms(
      ctx.impostorMaterial,
      ctx.albedoTex,
      ctx.normalTex,
      ctx.bakedAtlas,
      octaSettings
    );
  }, [octaSettings, viewMode]);

  const handleSwitchViewMode = (mode: EditorViewMode) => {
    setViewMode(mode);
    if (mode === 'impostor' || mode === 'atlas') {
      runOctahedralBake();
    }
  };

  const handleUpload3DModelFiles = async (modelFiles: File[], companionImages: File[] = []) => {
    if (modelFiles.length === 0) return;
    setUploadErr(null);
    setIsLoadingModel(true);

    try {
      const allParts: EditorPart[] = [];
      const allExtracted: TextureAsset[] = [];

      for (const file of modelFiles) {
        const result = await load3DModelFile(file);
        for (const [gid, geo] of result.customGeometries.entries()) {
          customGeoCacheRef.current.set(gid, geo);
        }
        allParts.push(...result.parts);
        allExtracted.push(...result.extractedTextures);
      }

      const companionAssets: TextureAsset[] = [];
      for (const imgFile of companionImages) {
        try {
          companionAssets.push(await loadTextureAssetFromFile(imgFile));
        } catch {
          // ignore unreadable companion image
        }
      }

      if (companionAssets.length > 0) {
        const fallbackTex = companionAssets[0];
        for (let i = 0; i < allParts.length; i++) {
          if (!allParts[i].faces.front.textureId) {
            allParts[i] = {
              ...allParts[i],
              alphaCutout: allParts[i].alphaCutout || fallbackTex.hasAlpha,
              faces: {
                ...allParts[i].faces,
                front: {
                  ...allParts[i].faces.front,
                  textureId: fallbackTex.id,
                  tint: '#ffffff',
                },
              },
            };
          }
        }
      }

      const combinedNewTextures = [...allExtracted, ...companionAssets];
      if (combinedNewTextures.length > 0) {
        setTextures((prev) => [...prev, ...combinedNewTextures]);
        setActiveTextureId(combinedNewTextures[0].id);
      }

      setActivePreset('custom_imported');
      setImportedModelName(
        modelFiles.length === 1 ? modelFiles[0].name : `${modelFiles.length} 3D models`
      );
      setParts(allParts);
      setBakedAtlas(null);
      if (threeRef.current) {
        threeRef.current.bakedAtlas = null;
      }
      if (allParts.length > 0) {
        setSelectedPartId(allParts[0].id);
      }
      pendingFrameRef.current = true;
      setViewMode('lowpoly');
      setSelectedFace('front');
    } catch (err) {
      setUploadErr(err instanceof Error ? err.message : 'Could not load 3D model.');
    } finally {
      setIsLoadingModel(false);
    }
  };

  const handleUploadFiles = async (fileList: FileList | File[], assignToFace = false) => {
    setUploadErr(null);
    const files = Array.from(fileList);
    const modelFiles = files.filter((f) => isSupported3DModelFile(f.name));
    const imageFiles = files.filter(
      (f) => f.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp|svg)$/i.test(f.name)
    );

    if (modelFiles.length > 0) {
      await handleUpload3DModelFiles(modelFiles, imageFiles);
      navigate({preset:null},true);
      return;
    }

    if (imageFiles.length === 0) {
      setUploadErr(
        'Unsupported format. Upload an image (PNG, JPG, WebP) or a 3D model (GLB, GLTF, OBJ, STL, PLY, FBX).'
      );
      return;
    }

    const added: TextureAsset[] = [];

    for (const file of imageFiles) {
      try {
        const asset = await loadTextureAssetFromFile(file);
        added.push(asset);
      } catch (err) {
        setUploadErr(err instanceof Error ? err.message : 'Could not load texture.');
      }
    }

    if (added.length > 0) {
      setTextures((prev) => [...prev, ...added]);
      const first = added[0];
      setActiveTextureId(first.id);
      if (assignToFace && activePart) {
        const nextFaces = {
          ...activePart.faces,
          [safeFace]: {
            ...activePart.faces[safeFace],
            textureId: first.id,
            x: 0,
            y: 0,
            w: 1,
            h: 1,
          },
        };
        updateActivePart({
          faces: nextFaces,
          ...(first.hasAlpha ? { alphaCutout: true } : {}),
        });
      }
    }
  };

  const updateActivePart = (patch: Partial<EditorPart>) => {
    if (!activePart) return;
    setParts((prev) => prev.map((p) => (p.id === activePart.id ? { ...p, ...patch } : p)));
  };

  const updateActiveFaceCrop = (patch: Partial<FaceCropMapping>) => {
    if (!activePart) return;
    const prevFace = activePart.faces[safeFace];
    const nextFace: FaceCropMapping = {
      ...prevFace,
      textureId: prevFace.textureId ?? activeCropTexture?.id ?? null,
      ...patch,
    };
    updateActivePart({
      faces: {
        ...activePart.faces,
        [safeFace]: nextFace,
      },
    });
  };

  const handleAddPrimitive = (shape: PrimitiveShape) => {
    const texId = activeCropTexture?.id ?? textures[0]?.id ?? null;
    const offset = (parts.length % 4) * 0.35;
    const newPart: EditorPart = {
      id: makePartId(),
      name: `${SHAPE_LABELS[shape]} ${parts.length + 1}`,
      shape,
      position: [offset, shape === 'plane' ? 0.75 : 0.6, 0],
      rotation: [0, 0, 0],
      scale: shape === 'spire' ? [0.7, 0.9, 0.7] : [1.0, 1.2, 1.0],
      alphaCutout: Boolean(activeCropTexture?.hasAlpha),
      faces: createDefaultFaces({
        front: { textureId: texId },
        back: { textureId: texId, flipX: true },
        right: { textureId: texId },
        left: { textureId: texId },
        top: { textureId: texId },
        bottom: { textureId: texId },
      }),
    };
    setParts((prev) => [...prev, newPart]);
    setSelectedPartId(newPart.id);
    setViewMode('lowpoly');
  };

  const handleDuplicatePart = (part: EditorPart) => {
    const copy: EditorPart = {
      ...part,
      id: makePartId(),
      name: `${part.name} (Copy)`,
      position: [part.position[0] + 0.45, part.position[1], part.position[2]],
      faces: {
        front: { ...part.faces.front },
        back: { ...part.faces.back },
        right: { ...part.faces.right },
        left: { ...part.faces.left },
        top: { ...part.faces.top },
        bottom: { ...part.faces.bottom },
      },
    };
    setParts((prev) => [...prev, copy]);
    setSelectedPartId(copy.id);
  };

  const handleDeletePart = (id: string) => {
    if (parts.length <= 1) return;
    const next = parts.filter((p) => p.id !== id);
    setParts(next);
    if (selectedPartId === id && next.length > 0) {
      setSelectedPartId(next[0].id);
    }
  };

  const frameModelCamera = () => {
    const ctx = threeRef.current;
    if (!ctx) return;
    const box = new THREE.Box3().setFromObject(ctx.modelGroup);
    if (box.isEmpty()) return;
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const maxDim = Math.max(size.x, size.y, size.z, 1.1);
    const dist = maxDim * 1.95;
    ctx.controls.target.copy(center);
    ctx.camera.position.set(center.x + dist * 0.62, center.y + dist * 0.45, center.z + dist * 0.85);
    ctx.controls.update();
  };

  const lastRequested = useRef<ModelPresetId | undefined>(undefined);
  const handleApplyPreset = (preset: ModelPresetId, restoring=false) => {
    if (!restoring && preset!==requestedPreset) {
      lastRequested.current = preset;
      navigate({preset,category:presetCategory});
    }


    const nextParts=createPresetModel(preset,textures);
    setActivePreset(preset);
    setImportedModelName(null);
    setParts(nextParts);
    setBakedAtlas(null);
    if (threeRef.current) {
      threeRef.current.bakedAtlas = null;
    }
    if (nextParts.length > 0) setSelectedPartId(nextParts[0].id);
    pendingFrameRef.current = true;
    setViewMode('lowpoly');
  };

  // Restore through the same loader as a click, including shared recipe validation.
  useEffect(()=>{
    if (presetCategory==='character' || lastRequested.current===requestedPreset) return;
    lastRequested.current = requestedPreset;
    const target = requestedPreset ?? 'signal';
    if (target!==activePreset && (requestedPreset || activePreset!=='custom_imported')) {
      handleApplyPreset(target,true);
    }
  },[requestedPreset,presetCategory]);

  const handleFitScaleToCrop = () => {
    if (!activePart || !activeCropTexture) return;
    const cropPxW = activeCrop.w * activeCropTexture.width;
    const cropPxH = activeCrop.h * activeCropTexture.height;
    if (cropPxH <= 0) return;
    const aspect = cropPxW / cropPxH;
    const curH = activePart.scale[1];
    updateActivePart({
      scale: [Number((curH * aspect).toFixed(2)), curH, activePart.scale[2]],
    });
  };

  const handleExportGlb = async () => {
    const ctx = threeRef.current;
    if (!ctx) return;
    // Normal maps are generated here only: nothing is baked while editing.
    const normalTextures = applyExportNormalMaps(ctx.modelGroup, normalRelief);
    try {
      await exportLowPolyGroupToGlb(ctx.modelGroup, 'psx-asset-creator-lowpoly.glb');
    } finally {
      clearExportNormalMaps(ctx.modelGroup);
      normalTextures.forEach((t) => t.dispose());
    }
  };

  const handleExportObj = () => {
    const ctx = threeRef.current;
    if (!ctx) return;
    exportLowPolyGroupToObj(ctx.modelGroup, 'psx-asset-creator-lowpoly.obj');
  };

  const handleExportImpostorGlb = async () => {
    let atlas = bakedAtlas;
    if (!atlas && threeRef.current) {
      runOctahedralBake();
      atlas = threeRef.current.bakedAtlas;
    }
    if (atlas) {
      await exportImpostorQuadToGlb(atlas, 'psx-asset-creator-octahedral-impostor.glb');
    }
  };

  const RAIL_MIN = 200;
  const RAIL_MAX = 560;

  const clampRailWidth = (value: number) => Math.min(RAIL_MAX, Math.max(RAIL_MIN, value));

  const handleRailResizeStart = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    railResizeRef.current = { startX: e.clientX, startWidth: railWidth };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* pointer already released — the resize still works via pointermove */
    }
  };

  const handleRailResizeMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = railResizeRef.current;
    if (!drag) return;
    setRailWidth(clampRailWidth(drag.startWidth + (e.clientX - drag.startX)));
  };

  const handleRailResizeEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    railResizeRef.current = null;
  };

  const [recipeText,setRecipeText]=useState('');
  const [recipeAtlas,setRecipeAtlas]=useState('');
  const [recipeStatus,setRecipeStatus]=useState('');
  function importRecipe(){
    try{
      const result=parseRecipe(recipeText,recipeAtlas||null);
      setParts(result.parts);
      setSelectedPartId(result.parts[0].id);
      setSelectedFace('front');
      setActivePreset('custom_imported');
      setImportedModelName(result.name);
      setViewMode('lowpoly');
      setBakedAtlas(null);
      if(threeRef.current)threeRef.current.bakedAtlas=null;
      pendingFrameRef.current=true;
      navigate({preset:null},true);
      setRecipeStatus(result.name+' · '+result.parts.length+(result.parts.length===1?' part':' parts')+(result.mapped&&!recipeAtlas?' · No atlas selected. Using colors for UV faces.':''));
    }catch(e){setRecipeStatus(e instanceof Error?e.message:'Invalid JSON')}
  }
  const presetNavigation = (
    <div className="grid grid-cols-4 gap-1 p-0.5 bg-[#0A0A0A] border border-white/28">
              {categories.map(({ id, label }) => (
                <button key={id} type="button" onClick={() => setPresetCategory(id)}
                  aria-pressed={presetCategory === id}
                  className={`min-w-0 py-1 text-[10px] tracking-normal font-medium cursor-pointer ${
                    presetCategory === id ? 'bg-[#161616] text-white' : 'text-[#8A8A85] hover:text-white'
                  }`}>
                  {label}
                </button>
              ))}
            </div>
  );
  const characterMode = presetCategory === 'character';
  return (
    <>
    {characterMode && <CharacterStudio textures={displayTextures} navigation={presetNavigation} weapons={WEAPON_PRESETS}/>}
    <div style={{display: characterMode ? 'none' : 'flex'}} className="flex-1 min-h-0 relative overflow-hidden">
      {/* LEFT RAIL: Presets, Mesh Parts, Drag & Drop Texture Library */}
      <aside
        className="relative shrink-0 bg-[#0F0F0F] border-r border-white/28 flex flex-col h-full select-none"
        style={{ width: railWidth }}
      >
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize left panel"
          aria-valuenow={railWidth}
          aria-valuemin={RAIL_MIN}
          aria-valuemax={RAIL_MAX}
          tabIndex={0}
          title="Drag to resize"
          onPointerDown={handleRailResizeStart}
          onPointerMove={handleRailResizeMove}
          onPointerUp={handleRailResizeEnd}
          onPointerCancel={handleRailResizeEnd}
          onDoubleClick={() => setRailWidth(DEFAULT_RAIL_WIDTH)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowLeft') {
              e.preventDefault();
              setRailWidth((w) => clampRailWidth(w - 16));
            } else if (e.key === 'ArrowRight') {
              e.preventDefault();
              setRailWidth((w) => clampRailWidth(w + 16));
            } else if (e.key === 'Home') {
              e.preventDefault();
              setRailWidth(DEFAULT_RAIL_WIDTH);
            }
          }}
          className="group absolute top-0 right-0 z-30 h-full w-[7px] translate-x-1/2 cursor-col-resize touch-none focus:outline-none"
        >
          <span className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-transparent transition-colors group-hover:bg-[#F2F2F0]/70 group-focus-visible:bg-[#F2F2F0]" />
        </div>
        <div className="flex-1 overflow-y-auto studio-scroll p-3 space-y-4">
          {/* Upload 3D Model into Editor */}
          <div className="space-y-2 pb-3 border-b border-white/28">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#F2F2F0] block">
                Import 3D model
              </span>
              <span className="text-[10px] text-[#8A8A85]">
                GLB · OBJ · STL · FBX
              </span>
            </div>

            <button
              type="button"
              disabled={isLoadingModel}
              onClick={() => modelFileInputRef.current?.click()}
              className="w-full py-2 px-2.5 rounded-none border border-[#F2F2F0]/45 bg-[#F2F2F0]/12 hover:bg-[#F2F2F0]/20 text-xs font-semibold text-[#FFFFFF] flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60 transition-colors"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>{isLoadingModel ? 'Loading model…' : 'Upload 3D model (.GLB, .OBJ…)'}</span>
            </button>
            <input
              ref={modelFileInputRef}
              type="file"
              accept=".glb,.gltf,.obj,.stl,.ply,.fbx"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) {
                  handleUploadFiles(e.target.files, true);
                  e.target.value = '';
                }
              }}
            />

            {activePreset === 'custom_imported' && importedModelName && (
              <div className="rounded-none border border-[#F2F2F0]/35 bg-[#0A0A0A] px-2.5 py-2 space-y-0.5">
                <p className="text-[11px] font-semibold text-[#FFFFFF] truncate">
                  {importedModelName}
                </p>
                <p className="text-[10px] text-[#8A8A85] leading-snug">
                  Select a part in the viewport or the list below to edit it or change its texture.
                </p>
              </div>
            )}
          </div>

          <details className="border border-white/30 p-2 text-xs">
            <summary className="cursor-pointer">Import model recipe · JSON</summary>
            <div className="grid gap-2 mt-3">
              <a className="underline" href="/model-guide.zip" download>Download guide and examples</a>
              <input type="file" accept=".json" aria-label="Recipe file" onChange={async e=>{
                const file=e.target.files?.[0];
                if(!file)return;
                if(file.size>524288){setRecipeStatus('512 KiB limit');return}
                setRecipeText(await file.text());setRecipeStatus('');
              }}/>
              <textarea value={recipeText} aria-label="Recipe JSON" placeholder="Paste model JSON here" rows={6} className="w-full bg-black p-2 font-mono" onChange={e=>setRecipeText(e.target.value)}/>
              <select className="bg-black p-2 w-full" aria-label="Recipe atlas" value={recipeAtlas} onChange={e=>setRecipeAtlas(e.target.value)}>
                <option value="">Use colors without an atlas</option>
                {textures.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
              <p>Upload an atlas under Photos & Textures. Applying a recipe replaces the current model.</p>
              <button className="bg-white text-black p-2" onClick={importRecipe}>Apply recipe</button>
              <output aria-live="polite">{recipeStatus}</output>
            </div>
          </details>
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#F2F2F0] block">
                3D presets
              </span>
              <span className="text-[10px] text-[#8A8A85]">
                JSON + UV
              </span>
            </div>

            {presetNavigation}

            <div className="grid grid-cols-2 gap-1.5">
              {presetLists[presetCategory].map((pr) => {
                const isActive = activePreset === pr.id;
                return (
                  <button
                    key={pr.id}
                    type="button"
                    onClick={() => handleApplyPreset(pr.id)}
                    className={`py-1.5 px-2 rounded-none border text-[11px] font-medium cursor-pointer whitespace-nowrap transition-colors ${
                      isActive
                        ? 'bg-[#161616] border-[#F2F2F0] text-white'
                        : 'border-white/28 bg-[#0F0F0F] hover:bg-[#161616] hover:border-[#F2F2F0]/60 text-[#C9C9C4] hover:text-white'
                    }`}
                  >
                    {pr.label}
                  </button>
                );
              })}
            </div>

          </div>

          {/* Mesh Parts List + Add Primitives */}
          <div className="space-y-2 pt-3 border-t border-white/28">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#F2F2F0] flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-[#F2F2F0]" />
                <span>Parts ({parts.length})</span>
              </span>
              <span className="text-[11px] font-mono-nums text-[#8A8A85]">
                {totalTriangles} tri
              </span>
            </div>

            <div className="space-y-1.5 max-h-44 overflow-y-auto studio-scroll pr-0.5">
              {parts.map((part) => {
                const isSel = activePart?.id === part.id;
                return (
                  <div
                    key={part.id}
                    onClick={() => {
                      setSelectedPartId(part.id);
                      setViewMode('lowpoly');
                    }}
                    className={`group rounded-none border px-2.5 py-2 flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                      isSel
                        ? 'bg-[#161616] border-[#F2F2F0] text-white'
                        : 'bg-[#0F0F0F] border-white/28 text-[#8A8A85] hover:text-white'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-medium truncate">{part.name}</p>
                      <p className="text-[10px] font-mono-nums text-[#8A8A85]">
                        {SHAPE_LABELS[part.shape]} · {getPartTriangleCount(part)} tri
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        title="Duplicate part"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDuplicatePart(part);
                        }}
                        className="p-1 rounded-none hover:bg-white/10 text-[#8A8A85] hover:text-white cursor-pointer"
                      >
                        <Copy className="w-3 h-3" />
                      </button>
                      {parts.length > 1 && (
                        <button
                          type="button"
                          title="Delete part"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeletePart(part.id);
                          }}
                          className="p-1 rounded-none hover:bg-white/30 text-[#8A8A85] hover:text-white cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="grid grid-cols-3 gap-1 pt-1">
              {(
                [
                  { shape: 'box', label: 'Block' },
                  { shape: 'gable', label: 'House' },
                  { shape: 'wedge', label: 'Ramp' },
                  { shape: 'spire', label: 'Spire' },
                  { shape: 'cylinder', label: 'Column' },
                  { shape: 'plane', label: 'Plane' },
                ] as Array<{ shape: PrimitiveShape; label: string }>
              ).map((item) => (
                <button
                  key={item.shape}
                  type="button"
                  onClick={() => handleAddPrimitive(item.shape)}
                  className="py-1.5 px-1.5 rounded-none border border-white/28 bg-[#0A0A0A] hover:bg-[#161616] hover:border-[#F2F2F0]/50 text-[11px] text-[#C9C9C4] hover:text-white flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-2.5 h-2.5 text-[#F2F2F0]" />
                  <span>{item.label}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Textures & Photos Library (Drag from computer!) */}
          <div className="space-y-2 pt-3 border-t border-white/28">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#F2F2F0]">Photos & Textures</span>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="text-[11px] font-medium text-[#F2F2F0] hover:text-[#FFFFFF] cursor-pointer flex items-center gap-1"
              >
                <Upload className="w-3 h-3" />
                <span>Upload</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={(e) => {
                  if (e.target.files?.length) {
                    handleUploadFiles(e.target.files, true);
                    e.target.value = '';
                  }
                }}
              />
            </div>

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setRailDropActive(true);
              }}
              onDragLeave={() => setRailDropActive(false)}
              onDrop={(e) => {
                e.preventDefault();
                setRailDropActive(false);
                if (e.dataTransfer.files.length > 0) {
                  handleUploadFiles(e.dataTransfer.files, true);
                }
              }}
              className={`rounded-none border border-dashed p-2.5 text-center transition-colors ${
                railDropActive
                  ? 'border-[#F2F2F0] bg-[#F2F2F0]/10'
                  : 'border-white/28 bg-[#0A0A0A]'
              }`}
            >
              <p className="text-[11px] text-[#8A8A85] leading-snug">
                Drop PNG or JPG textures, photos or 3D models (.GLB, .OBJ, .FBX, .STL, .PLY) here.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              {displayTextures.map((tex) => {
                const isSelected = activeCropTexture?.id === tex.id;
                return (
                  <button
                    key={tex.id}
                    type="button"
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData('text/texture-id', tex.id);
                    }}
                    onClick={() => {
                      setActiveTextureId(tex.id);
                      if (activePart) {
                        updateActiveFaceCrop({ textureId: tex.id });
                      }
                    }}
                    className={`rounded-none border p-1.5 text-left transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[#161616] border-[#F2F2F0]'
                        : 'bg-[#0F0F0F] border-white/28 hover:border-white/45'
                    }`}
                  >
                    <div className="h-16 rounded-none overflow-hidden checkerboard-bg border border-white/28">
                      <img
                        src={tex.dataUrl}
                        alt={tex.name}
                        className="w-full h-full object-cover pointer-events-none"
                        referrerPolicy="no-referrer"
                      />
                    </div>
                    <p className="text-[10px] text-[#C9C9C4] truncate mt-1">{tex.name}</p>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </aside>

      {/* CENTER: 3D Low-Poly & Octahedral Impostor Viewport */}
      <main
        ref={containerRef}
        onDragOver={(e) => {
          e.preventDefault();
          setViewportDropActive(true);
        }}
        onDragLeave={() => setViewportDropActive(false)}
        onDrop={(e) => {
          e.preventDefault();
          setViewportDropActive(false);
          const droppedTexId = e.dataTransfer.getData('text/texture-id');
          if (droppedTexId) {
            setActiveTextureId(droppedTexId);
            updateActiveFaceCrop({ textureId: droppedTexId, x: 0, y: 0, w: 1, h: 1 });
            return;
          }
          if (e.dataTransfer.files.length > 0) {
            handleUploadFiles(e.dataTransfer.files, true);
          }
        }}
        className="flex-1 min-w-0 relative bg-[#0A0A0A] overflow-hidden select-none"
      >
        <div ref={canvasMountRef} className="w-full h-full cursor-grab active:cursor-grabbing" />

        {/* View Mode Switcher (Top-Left) */}
        <div className="absolute top-3.5 left-4 z-20 flex items-center gap-1 p-1 rounded-none bg-[#0F0F0F]/95 border border-white/28 shadow-none">
          <button
            type="button"
            onClick={() => handleSwitchViewMode('lowpoly')}
            className={`px-3 py-1.5 rounded-none text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              viewMode === 'lowpoly' ? 'bg-[#F2F2F0] text-[#0A0A0A]' : 'text-[#C9C9C4] hover:text-white'
            }`}
          >
            <Box className="w-3.5 h-3.5" />
            <span>Low-poly mesh ({totalTriangles} tri)</span>
          </button>
          <button
            type="button"
            onClick={() => handleSwitchViewMode('impostor')}
            className={`px-3 py-1.5 rounded-none text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              viewMode === 'impostor' ? 'bg-[#F2F2F0] text-[#0A0A0A]' : 'text-[#C9C9C4] hover:text-white'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Octahedral Impostor (2 tri)</span>
          </button>
          <button
            type="button"
            onClick={() => handleSwitchViewMode('atlas')}
            className={`px-3 py-1.5 rounded-none text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              viewMode === 'atlas' ? 'bg-[#F2F2F0] text-[#0A0A0A]' : 'text-[#C9C9C4] hover:text-white'
            }`}
          >
            <Grid className="w-3.5 h-3.5" />
            <span>Atlas {octaSettings.gridSize}×{octaSettings.gridSize}</span>
          </button>
        </div>

        {/* Atlas Inspection Overlay */}
        {viewMode === 'atlas' && bakedAtlas && (
          <div className="absolute inset-0 z-10 bg-[#0A0A0A]/95 flex flex-col items-center justify-center p-6 pt-16 pb-20">
            <div className="max-w-2xl w-full space-y-3">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-white">
                    Octahedral atlas ({bakedAtlas.gridSize}×{bakedAtlas.gridSize} views ·{' '}
                    {bakedAtlas.projection === 'hemi' ? 'Hemisphere' : '360° sphere'})
                  </h3>
                  <p className="text-xs text-[#8A8A85]">
                    Each cell captures the model from a different angle for the two-triangle quad.
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setAtlasViewTab('albedo')}
                    className={`px-2.5 py-1 rounded-none text-xs font-medium cursor-pointer ${
                      atlasViewTab === 'albedo'
                        ? 'bg-[#F2F2F0] text-[#0A0A0A]'
                        : 'bg-[#0F0F0F] text-[#C9C9C4]'
                    }`}
                  >
                    Albedo + Alpha
                  </button>
                  <button
                    type="button"
                    onClick={() => setAtlasViewTab('normal')}
                    className={`px-2.5 py-1 rounded-none text-xs font-medium cursor-pointer ${
                      atlasViewTab === 'normal'
                        ? 'bg-[#F2F2F0] text-[#0A0A0A]'
                        : 'bg-[#0F0F0F] text-[#C9C9C4]'
                    }`}
                  >
                    Normal Map
                  </button>
                </div>
              </div>

              <div className="flex justify-center">
                <div className="relative w-[min(460px,72vh)] aspect-square checkerboard-bg rounded-none border border-white/28 overflow-hidden">
                  <img
                    src={atlasViewTab === 'albedo' ? bakedAtlas.albedoDataUrl : bakedAtlas.normalDataUrl}
                    alt="Octahedral atlas"
                    className="w-full h-full object-contain"
                    referrerPolicy="no-referrer"
                  />
                  {/* Subtle grid overlay */}
                  <div
                    style={{
                      gridTemplateColumns: `repeat(${bakedAtlas.gridSize}, minmax(0, 1fr))`,
                      gridTemplateRows: `repeat(${bakedAtlas.gridSize}, minmax(0, 1fr))`,
                    }}
                    className="pointer-events-none absolute inset-0 grid"
                  >
                    {Array.from({ length: bakedAtlas.gridSize * bakedAtlas.gridSize }).map((_, idx) => (
                      <div key={idx} className="border border-white/28" />
                    ))}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => exportCanvasPng(bakedAtlas.albedoCanvas, 'octahedral-albedo.png')}
                  className="px-3 py-1.5 rounded-none bg-[#F2F2F0] hover:bg-[#FFFFFF] text-[#0A0A0A] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download albedo .PNG</span>
                </button>
                <button
                  type="button"
                  onClick={() => exportCanvasPng(bakedAtlas.normalCanvas, 'octahedral-normal.png')}
                  className="px-3 py-1.5 rounded-none bg-[#0F0F0F] hover:bg-[#161616] border border-white/28 text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-[#F2F2F0]" />
                  <span>Download normal map .PNG</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Drag & Drop Target Feedback */}
        {viewportDropActive && (
          <div className="pointer-events-none absolute inset-4 z-30 rounded-none border-2 border-dashed border-[#F2F2F0] bg-[#0A0A0A]/75 flex items-center justify-center">
            <p className="text-sm font-semibold text-[#F2F2F0] text-center px-6">
              Drop textures onto the part ({activePart?.shape === 'custom_mesh' ? 'Surface / UV' : FACE_LABELS[safeFace]}) or drop a 3D model (.GLB, .OBJ, .STL, .FBX, .PLY)
            </p>
          </div>
        )}

        {uploadErr && (
          <div className="absolute top-16 left-1/2 -translate-x-1/2 z-30 rounded-none bg-[#0F0F0F] border border-white/30 px-4 py-2 text-xs text-white flex items-center gap-3">
            <span>{uploadErr}</span>
            <button
              type="button"
              onClick={() => setUploadErr(null)}
              className="text-white/70 hover:text-white cursor-pointer"
            >
              Close
            </button>
          </div>
        )}

        {bakeStatus && (
          <div className="absolute top-4 right-4 z-30 rounded-none bg-[#0F0F0F] border border-[#F2F2F0]/50 px-3 py-1.5 text-xs text-[#FFFFFF]">
            {bakeStatus}
          </div>
        )}

        {/* Bottom Viewport Bar */}
        <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-20 rounded-none bg-[#0F0F0F]/95 border border-white/28 px-3.5 py-2 shadow-none flex items-center gap-2.5 whitespace-nowrap">
          <span className="text-[11px] font-mono-nums text-[#C9C9C4]">
            {viewMode === 'impostor'
              ? `Render · 2 triangles (from ${totalTriangles} tri)`
              : `Mesh · ${totalTriangles} triangles`}
          </span>
          <span className="text-white/15">·</span>
          <button
            type="button"
            onClick={() => runOctahedralBake()}
            className="px-2.5 py-1 rounded-none bg-[#161616] hover:bg-[#161616] border border-white/28 text-xs text-white flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="w-3 h-3 text-[#F2F2F0]" />
            <span>Refresh impostor</span>
          </button>
          <button
            type="button"
            onClick={() => setWireframe((w) => !w)}
            className={`px-2.5 py-1 rounded-none border text-xs cursor-pointer ${
              wireframe
                ? 'bg-[#F2F2F0]/20 border-[#F2F2F0] text-[#FFFFFF]'
                : 'bg-[#161616] border-white/28 text-[#C9C9C4] hover:text-white'
            }`}
          >
            Wireframe
          </button>
          <button
            type="button"
            title="Reset camera"
            onClick={() => {
              const ctx = threeRef.current;
              if (!ctx) return;
              ctx.camera.position.set(2.4, 1.85, 3.6);
              ctx.controls.target.set(0, 0.9, 0);
              ctx.controls.update();
            }}
            className="p-1.5 rounded-none bg-[#161616] hover:bg-[#161616] border border-white/28 text-[#C9C9C4] hover:text-white cursor-pointer"
          >
            <Camera className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Camadas de meio-tom nas laterais do viewport (mistura iluminar) */}
        <PosterOverlays />
      </main>

      {/* RIGHT INSPECTOR: Photo Face Cropper, Transform, Session Texture Shaders, Octahedral Impostor & Export */}
      <aside className="w-[368px] shrink-0 bg-[#0F0F0F] border-l border-white/28 flex flex-col h-full select-none">
        <div className="px-4 py-3 border-b border-white/28 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <input
              type="text"
              value={activePart?.name ?? ''}
              onChange={(e) => updateActivePart({ name: e.target.value })}
              aria-label="3D part name"
              className="bg-transparent text-sm font-semibold text-white focus:outline-none focus:ring-1 focus:ring-[#F2F2F0] rounded-none px-1.5 py-0.5 -ml-1.5 flex-1 min-w-0"
            />
            <span className="text-[11px] font-mono-nums text-[#8A8A85] shrink-0">
              {activePart ? SHAPE_LABELS[activePart.shape] : ''}
            </span>
          </div>

          <div className="grid grid-cols-5 gap-1 p-1 bg-[#0A0A0A] rounded-none border border-white/28">
            <button
              type="button"
              onClick={() => setInspectorTab('crop')}
              className={`py-1.5 px-1.5 rounded-none text-[11px] font-medium flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap ${
                inspectorTab === 'crop' ? 'bg-[#161616] text-white' : 'text-[#8A8A85] hover:text-white'
              }`}
            >
              <Crop className="w-3 h-3" />
              <span>Crop</span>
            </button>
            <button
              type="button"
              onClick={() => setInspectorTab('transform')}
              className={`py-1.5 px-1.5 rounded-none text-[11px] font-medium flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap ${
                inspectorTab === 'transform'
                  ? 'bg-[#161616] text-white'
                  : 'text-[#8A8A85] hover:text-white'
              }`}
            >
              <Move className="w-3 h-3" />
              <span>3D part</span>
            </button>
            <button
              type="button"
              onClick={() => setInspectorTab('shaders')}
              className={`py-1.5 px-1.5 rounded-none text-[11px] font-medium flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap ${
                inspectorTab === 'shaders'
                  ? 'bg-[#161616] text-white'
                  : 'text-[#8A8A85] hover:text-white'
              }`}
            >
              <Sparkles className={`w-3 h-3 ${sessionPostEnabled && hasAnyActiveShader(sessionShaders) ? 'text-[#F2F2F0]' : ''}`} />
              <span>Shaders</span>
            </button>
            <button
              type="button"
              onClick={() => setInspectorTab('light')}
              className={`py-1.5 px-1.5 rounded-none text-[11px] font-medium flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap ${
                inspectorTab === 'light'
                  ? 'bg-[#161616] text-white'
                  : 'text-[#8A8A85] hover:text-white'
              }`}
            >
              <Sun className="w-3 h-3" />
              <span>Lighting</span>
            </button>
            <button
              type="button"
              onClick={() => setInspectorTab('impostor')}
              className={`py-1.5 px-1.5 rounded-none text-[11px] font-medium flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap ${
                inspectorTab === 'impostor'
                  ? 'bg-[#161616] text-white'
                  : 'text-[#8A8A85] hover:text-white'
              }`}
            >
              <Sliders className="w-3 h-3" />
              <span>Impostor</span>
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto studio-scroll p-4 space-y-5">
          {inspectorTab === 'crop' && activePart && (
            <>
              {/* Target Face Selector */}
              <div className="space-y-2">
                <span className="text-xs font-medium text-[#F2F2F0] block">
                  Face to map
                </span>
                <div className="grid grid-cols-3 gap-1.5">
                  {availableFaces.map((f) => {
                    const hasTex = Boolean(activePart.faces[f].textureId);
                    return (
                      <button
                        key={f}
                        type="button"
                        onClick={() => setSelectedFace(f)}
                        className={`py-1.5 px-2 rounded-none border text-[11px] font-medium transition-colors cursor-pointer flex items-center justify-center gap-1 whitespace-nowrap ${
                          safeFace === f
                            ? 'bg-[#161616] border-[#F2F2F0] text-white'
                            : 'bg-[#0F0F0F] border-white/28 text-[#8A8A85] hover:text-white'
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-none ${
                            hasTex ? 'bg-white/30' : 'bg-white/20'
                          }`}
                        />
                        <span>
                          {activePart.shape === 'custom_mesh' && f === 'front'
                            ? 'Surface / UV'
                            : FACE_LABELS[f]}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Source Texture selector for this face */}
              <div className="space-y-1.5">
                <span className="text-xs text-[#C9C9C4] block">Face photo / texture</span>
                <select
                  value={activeCrop.textureId ?? ''}
                  onChange={(e) => {
                    const val = e.target.value || null;
                    updateActiveFaceCrop({ textureId: val });
                    if (val) setActiveTextureId(val);
                  }}
                  className="w-full rounded-none bg-[#0A0A0A] border border-white/28 px-2.5 py-2 text-xs text-white focus:outline-none focus:border-[#F2F2F0]"
                >
                  <option value="">Solid color only</option>
                  {textures.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.width}×{t.height})
                    </option>
                  ))}
                </select>
              </div>

              {/* Interactive Photo Cropper Pad */}
              <PhotoCropPad
                texture={activeCrop.textureId ? activeCropTexture : null}
                crop={activeCrop}
                onChangeCrop={(patch) => updateActiveFaceCrop(patch)}
                onDropFiles={(files) => handleUploadFiles(files, true)}
              />

              {/* Quick UV & Architectural Mapping Actions */}
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={handleFitScaleToCrop}
                  className="col-span-2 py-1.5 px-2.5 rounded-none border border-[#F2F2F0]/40 bg-[#F2F2F0]/10 hover:bg-[#F2F2F0]/20 text-[11px] font-medium text-[#FFFFFF] cursor-pointer"
                >
                  Match part width to crop ratio
                </button>
                <button
                  type="button"
                  onClick={() =>
                    updateActiveFaceCrop({
                      rotation: ((activeCrop.rotation + 90) % 360) as 0 | 90 | 180 | 270,
                    })
                  }
                  className="py-1.5 px-2 rounded-none border border-white/28 bg-[#0F0F0F] hover:bg-[#161616] text-[11px] text-[#C9C9C4] flex items-center justify-center gap-1 cursor-pointer"
                >
                  <RotateCw className="w-3 h-3" />
                  <span>Rotate 90°</span>
                </button>
                <button
                  type="button"
                  onClick={() => updateActiveFaceCrop({ flipX: !activeCrop.flipX })}
                  className="py-1.5 px-2 rounded-none border border-white/28 bg-[#0F0F0F] hover:bg-[#161616] text-[11px] text-[#C9C9C4] flex items-center justify-center gap-1 cursor-pointer"
                >
                  <FlipHorizontal className="w-3 h-3" />
                  <span>Flip X</span>
                </button>
                {activePart.shape !== 'custom_mesh' ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        const front = activePart.faces.front;
                        updateActivePart({
                          faces: {
                            ...activePart.faces,
                            back: { ...front, flipX: !front.flipX },
                          },
                        });
                      }}
                      className="py-1.5 px-2 rounded-none border border-white/28 bg-[#0F0F0F] hover:bg-[#161616] text-[11px] text-[#C9C9C4] cursor-pointer"
                    >
                      Front → Back
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const cur = activePart.faces[safeFace];
                        updateActivePart({
                          faces: {
                            ...activePart.faces,
                            front: { ...cur },
                            back: { ...cur, flipX: true },
                            right: { ...cur },
                            left: { ...cur },
                          },
                        });
                      }}
                      className="py-1.5 px-2 rounded-none border border-white/28 bg-[#0F0F0F] hover:bg-[#161616] text-[11px] text-[#C9C9C4] cursor-pointer"
                    >
                      Apply to all four sides
                    </button>
                  </>
                ) : (
                  parts.length > 1 && (
                    <button
                      type="button"
                      onClick={() => {
                        const cur = activePart.faces.front;
                        setParts((prev) =>
                          prev.map((p) => ({
                            ...p,
                            faces: {
                              ...p.faces,
                              front: { ...cur },
                            },
                          }))
                        );
                      }}
                      className="col-span-2 py-1.5 px-2 rounded-none border border-white/28 bg-[#0F0F0F] hover:bg-[#161616] text-[11px] text-[#C9C9C4] cursor-pointer"
                    >
                      Apply this texture to every part
                    </button>
                  )
                )}
                <button
                  type="button"
                  onClick={() => updateActiveFaceCrop({ x: 0, y: 0, w: 1, h: 1, rotation: 0, flipX: false })}
                  className="py-1.5 px-2 rounded-none border border-white/28 bg-[#0F0F0F] hover:bg-[#161616] text-[11px] text-[#C9C9C4] cursor-pointer"
                >
                  Full image
                </button>
                <button
                  type="button"
                  onClick={() => updateActiveFaceCrop({ textureId: null })}
                  className="py-1.5 px-2 rounded-none border border-white/28 bg-[#0F0F0F] hover:bg-white/30 text-[11px] text-[#C9C9C4] hover:text-white cursor-pointer"
                >
                  Remove image
                </button>
              </div>

              {!activeCrop.textureId && (
                <div className="flex items-center justify-between pt-2 border-t border-white/28">
                  <span className="text-xs text-[#C9C9C4]">Solid face color</span>
                  <input
                    type="color"
                    value={activeCrop.tint}
                    onChange={(e) => updateActiveFaceCrop({ tint: e.target.value })}
                    className="w-8 h-7 rounded-none bg-transparent border border-white/28 cursor-pointer"
                  />
                </div>
              )}
            </>
          )}

          {inspectorTab === 'transform' && activePart && (
            <>
              <div className="space-y-2">
                <span className="text-xs font-medium text-[#F2F2F0] block">Part shape</span>
                {activePart.shape === 'custom_mesh' ? (
                  <div className="rounded-none border border-white/28 bg-[#0A0A0A] px-2.5 py-2 text-[11px] text-[#C9C9C4]">
                    Imported 3D mesh · {getPartTriangleCount(activePart)} triangles
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-1.5">
                    {PRIMITIVE_SHAPES.map((sh) => (
                      <button
                        key={sh}
                        type="button"
                        onClick={() => updateActivePart({ shape: sh })}
                        className={`py-1.5 px-2 rounded-none border text-[11px] font-medium cursor-pointer ${
                          activePart.shape === sh
                            ? 'bg-[#161616] border-[#F2F2F0] text-white'
                            : 'bg-[#0F0F0F] border-white/28 text-[#8A8A85] hover:text-white'
                        }`}
                      >
                        {SHAPE_LABELS[sh]}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-3 pt-3 border-t border-white/28">
                <span className="text-xs font-medium text-[#F2F2F0] block">Position</span>
                <NumberInputRow
                  label="X position"
                  value={activePart.position[0]}
                  min={-3}
                  max={3}
                  step={0.02}
                  onChange={(v) =>
                    updateActivePart({ position: [v, activePart.position[1], activePart.position[2]] })
                  }
                />
                <NumberInputRow
                  label="Y position (height)"
                  value={activePart.position[1]}
                  min={-1}
                  max={4}
                  step={0.02}
                  onChange={(v) =>
                    updateActivePart({ position: [activePart.position[0], v, activePart.position[2]] })
                  }
                />
                <NumberInputRow
                  label="Z position"
                  value={activePart.position[2]}
                  min={-3}
                  max={3}
                  step={0.02}
                  onChange={(v) =>
                    updateActivePart({ position: [activePart.position[0], activePart.position[1], v] })
                  }
                />
              </div>

              <div className="space-y-3 pt-3 border-t border-white/28">
                <span className="text-xs font-medium text-[#F2F2F0] block">Dimensions (scale)</span>
                <NumberInputRow
                  label="Width (X)"
                  value={activePart.scale[0]}
                  min={0.15}
                  max={3.5}
                  step={0.02}
                  onChange={(v) =>
                    updateActivePart({ scale: [v, activePart.scale[1], activePart.scale[2]] })
                  }
                />
                <NumberInputRow
                  label="Height (Y)"
                  value={activePart.scale[1]}
                  min={0.15}
                  max={3.5}
                  step={0.02}
                  onChange={(v) =>
                    updateActivePart({ scale: [activePart.scale[0], v, activePart.scale[2]] })
                  }
                />
                <NumberInputRow
                  label="Depth (Z)"
                  value={activePart.scale[2]}
                  min={0.05}
                  max={3.5}
                  step={0.02}
                  onChange={(v) =>
                    updateActivePart({ scale: [activePart.scale[0], activePart.scale[1], v] })
                  }
                />
              </div>

              <div className="space-y-3 pt-3 border-t border-white/28">
                <span className="text-xs font-medium text-[#F2F2F0] block">Rotation</span>
                <NumberInputRow
                  label="Y rotation (yaw)"
                  value={activePart.rotation[1]}
                  min={-180}
                  max={180}
                  step={1}
                  unit="°"
                  onChange={(v) =>
                    updateActivePart({ rotation: [activePart.rotation[0], v, activePart.rotation[2]] })
                  }
                />
                <NumberInputRow
                  label="X tilt"
                  value={activePart.rotation[0]}
                  min={-180}
                  max={180}
                  step={1}
                  unit="°"
                  onChange={(v) =>
                    updateActivePart({ rotation: [v, activePart.rotation[1], activePart.rotation[2]] })
                  }
                />
              </div>

              <label className="flex items-center justify-between pt-3 border-t border-white/28 cursor-pointer">
                <span className="text-xs text-[#C9C9C4]">Alpha cutout (transparent PNG)</span>
                <input
                  type="checkbox"
                  checked={activePart.alphaCutout}
                  onChange={(e) => updateActivePart({ alphaCutout: e.target.checked })}
                  className="w-4 h-4 accent-[#F2F2F0] cursor-pointer"
                />
              </label>
            </>
          )}

          {inspectorTab === 'shaders' && (
            <Editor3DShaderPanel
              enabled={sessionPostEnabled}
              shaders={sessionShaders}
              textureCount={textures.length}
              savedNotice={savedPresetNotice}
              onToggleEnabled={(v) => setSessionPostEnabled(v)}
              onChangeShaders={(next) => setSessionShaders(next)}
              onSaveSessionPreset={() => {
                saveSessionShaderPreset(sessionPostEnabled, sessionShaders);
                setSavedPresetNotice(true);
                setTimeout(() => setSavedPresetNotice(false), 1800);
              }}
              onResetSessionPreset={() => {
                const def = createDefaultShaders();
                setSessionPostEnabled(false);
                setSessionShaders(def);
                saveSessionShaderPreset(false, def);
              }}
            />
          )}

          {inspectorTab === 'light' && (
            <>
              <div className="space-y-3">
                <span className="text-xs font-semibold text-[#F2F2F0] block">Preview lighting</span>
                <NumberInputRow
                  label="Key light intensity"
                  value={lightSettings.keyIntensity}
                  min={0}
                  max={6}
                  step={0.05}
                  onChange={(v) => setLightSettings((s) => ({ ...s, keyIntensity: v }))}
                />
                <NumberInputRow
                  label="Light azimuth"
                  value={lightSettings.keyAzimuth}
                  min={-180}
                  max={180}
                  step={2}
                  unit="°"
                  onChange={(v) => setLightSettings((s) => ({ ...s, keyAzimuth: v }))}
                />
                <NumberInputRow
                  label="Light elevation"
                  value={lightSettings.keyElevation}
                  min={-10}
                  max={89}
                  step={2}
                  unit="°"
                  onChange={(v) => setLightSettings((s) => ({ ...s, keyElevation: v }))}
                />
                <NumberInputRow
                  label="Fill light"
                  value={lightSettings.fillIntensity}
                  min={0}
                  max={4}
                  step={0.05}
                  onChange={(v) => setLightSettings((s) => ({ ...s, fillIntensity: v }))}
                />
                <NumberInputRow
                  label="Ambient light"
                  value={lightSettings.ambientIntensity}
                  min={0}
                  max={3}
                  step={0.05}
                  onChange={(v) => setLightSettings((s) => ({ ...s, ambientIntensity: v }))}
                />
                <NumberInputRow
                  label="Environment light"
                  value={lightSettings.envIntensity}
                  min={0}
                  max={2}
                  step={0.05}
                  onChange={(v) => setLightSettings((s) => ({ ...s, envIntensity: v }))}
                />
                <NumberInputRow
                  label="Exposure"
                  value={lightSettings.exposure}
                  min={0.4}
                  max={2.5}
                  step={0.05}
                  onChange={(v) => setLightSettings((s) => ({ ...s, exposure: v }))}
                />
                <button
                  type="button"
                  onClick={() => setLightSettings(DEFAULT_LIGHTS)}
                  className="w-full py-1.5 px-2 rounded-none border border-white/28 bg-[#0F0F0F] hover:bg-[#161616] text-[11px] text-[#C9C9C4] hover:text-white flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>Reset lighting</span>
                </button>
              </div>

              <div className="space-y-3 pt-4 border-t border-white/28">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <span className="text-xs font-semibold text-[#F2F2F0] block">
                      Real-time normal map
                    </span>
                    <p className="text-[11px] text-[#8A8A85] leading-snug">
                      The shader previews relief from texture brightness. Normal maps are generated when you export a GLB.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={normalRelief.enabled}
                    aria-label="Enable real-time normal mapping"
                    onClick={() => setNormalRelief((s) => ({ ...s, enabled: !s.enabled }))}
                    className={`w-9 h-5 rounded-none transition-colors p-0.5 cursor-pointer shrink-0 ${
                      normalRelief.enabled ? 'bg-[#F2F2F0]' : 'bg-[#161616]'
                    }`}
                  >
                    <span
                      className={`block w-4 h-4 rounded-none bg-white transition-transform ${
                        normalRelief.enabled ? 'translate-x-4' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                <NumberInputRow
                  label="Default depth"
                  value={normalRelief.defaultDepth}
                  min={0}
                  max={1}
                  step={0.02}
                  onChange={(v) => setNormalRelief((s) => ({ ...s, defaultDepth: v }))}
                />

                <div className="space-y-2.5 pt-1">
                  <span className="text-xs text-[#C9C9C4] block">Depth by texture material</span>
                  {reliefTextureOptions.length === 0 && (
                    <p className="text-[11px] text-[#8A8A85]">No textures applied.</p>
                  )}
                  {reliefTextureOptions.map((tex) => (
                    <div key={tex.id} className="space-y-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-[#C9C9C4] truncate pr-2">{tex.name}</span>
                        <span className="font-mono-nums text-[#F2F2F0] shrink-0">
                          {resolveReliefDepth(normalRelief, tex.id).toFixed(2)}
                        </span>
                      </div>
                      <input
                        type="range"
                        className="studio-slider"
                        min={0}
                        max={1}
                        step={0.02}
                        value={resolveReliefDepth(normalRelief, tex.id)}
                        onChange={(e) =>
                          setNormalRelief((s) => ({
                            ...s,
                            depthById: { ...s.depthById, [tex.id]: parseFloat(e.target.value) },
                          }))
                        }
                      />
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}

          {inspectorTab === 'impostor' && (
            <>
              <div className="space-y-3">
                <span className="text-xs font-semibold text-[#F2F2F0] block">
                  Octahedral impostor settings
                </span>

                <div className="space-y-1.5">
                  <span className="text-xs text-[#C9C9C4] block">Octahedral projection</span>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setOctaSettings((s) => ({ ...s, projection: 'hemi' }))}
                      className={`py-2 px-2 rounded-none border text-[11px] font-medium cursor-pointer ${
                        octaSettings.projection === 'hemi'
                          ? 'bg-[#161616] border-[#F2F2F0] text-white'
                          : 'bg-[#0F0F0F] border-white/28 text-[#8A8A85]'
                      }`}
                    >
                      Hemisphere (buildings)
                    </button>
                    <button
                      type="button"
                      onClick={() => setOctaSettings((s) => ({ ...s, projection: 'full' }))}
                      className={`py-2 px-2 rounded-none border text-[11px] font-medium cursor-pointer ${
                        octaSettings.projection === 'full'
                          ? 'bg-[#161616] border-[#F2F2F0] text-white'
                          : 'bg-[#0F0F0F] border-white/28 text-[#8A8A85]'
                      }`}
                    >
                      Full 360° sphere
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div className="space-y-1.5">
                    <span className="text-xs text-[#C9C9C4] block">View grid</span>
                    <select
                      value={octaSettings.gridSize}
                      onChange={(e) =>
                        setOctaSettings((s) => ({
                          ...s,
                          gridSize: Number(e.target.value) as OctahedralGridSize,
                        }))
                      }
                      className="w-full rounded-none bg-[#0A0A0A] border border-white/28 px-2 py-1.5 text-xs text-white"
                    >
                      <option value={4}>4×4 (16 views)</option>
                      <option value={6}>6×6 (36 views)</option>
                      <option value={8}>8×8 (64 views)</option>
                      <option value={12}>12×12 (144 views)</option>
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <span className="text-xs text-[#C9C9C4] block">Cell resolution</span>
                    <select
                      value={octaSettings.tileSize}
                      onChange={(e) =>
                        setOctaSettings((s) => ({
                          ...s,
                          tileSize: Number(e.target.value) as OctahedralTileSize,
                        }))
                      }
                      className="w-full rounded-none bg-[#0A0A0A] border border-white/28 px-2 py-1.5 text-xs text-white"
                    >
                      <option value={64}>64px</option>
                      <option value={128}>128px</option>
                      <option value={256}>256px</option>
                    </select>
                  </div>
                </div>

                <label className="flex items-center justify-between pt-1 cursor-pointer">
                  <span className="text-xs text-[#C9C9C4]">Blend between angles</span>
                  <input
                    type="checkbox"
                    checked={octaSettings.smoothBlend}
                    onChange={(e) =>
                      setOctaSettings((s) => ({ ...s, smoothBlend: e.target.checked }))
                    }
                    className="w-4 h-4 accent-[#F2F2F0] cursor-pointer"
                  />
                </label>

                <label className="flex items-center justify-between pt-1 cursor-pointer">
                  <span className="text-xs text-[#C9C9C4]">Normal atlas lighting</span>
                  <input
                    type="checkbox"
                    checked={octaSettings.useNormalLighting}
                    onChange={(e) =>
                      setOctaSettings((s) => ({ ...s, useNormalLighting: e.target.checked }))
                    }
                    className="w-4 h-4 accent-[#F2F2F0] cursor-pointer"
                  />
                </label>

                <NumberInputRow
                  label="Impostor alpha cutoff"
                  value={octaSettings.alphaTest}
                  min={0.05}
                  max={0.85}
                  step={0.05}
                  onChange={(v) => setOctaSettings((s) => ({ ...s, alphaTest: v }))}
                />

                <button
                  type="button"
                  onClick={() => {
                    runOctahedralBake();
                    setViewMode('impostor');
                  }}
                  className="w-full py-2 px-3 rounded-none bg-[#F2F2F0] hover:bg-[#FFFFFF] text-[#0A0A0A] text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Generate and preview octahedral impostor</span>
                </button>
              </div>

              {/* Export Section */}
              <div className="space-y-2 pt-4 border-t border-white/28">
                <span className="text-xs font-semibold text-[#F2F2F0] block">
                  Export from 3D Editor
                </span>
                <div className="grid grid-cols-1 gap-1.5">
                  <button
                    type="button"
                    onClick={handleExportGlb}
                    className="py-2 px-3 rounded-none border border-white/28 bg-[#0F0F0F] hover:bg-[#161616] text-xs text-white flex items-center justify-between cursor-pointer"
                  >
                    <span>Textured low-poly model (.GLB)</span>
                    <Download className="w-3.5 h-3.5 text-[#F2F2F0]" />
                  </button>
                  <button
                    type="button"
                    onClick={handleExportObj}
                    className="py-2 px-3 rounded-none border border-white/28 bg-[#0F0F0F] hover:bg-[#161616] text-xs text-white flex items-center justify-between cursor-pointer"
                  >
                    <span>Low-poly mesh (.OBJ)</span>
                    <Download className="w-3.5 h-3.5 text-[#F2F2F0]" />
                  </button>
                  <button
                    type="button"
                    onClick={handleExportImpostorGlb}
                    className="py-2 px-3 rounded-none border border-white/28 bg-[#0F0F0F] hover:bg-[#161616] text-xs text-white flex items-center justify-between cursor-pointer"
                  >
                    <span>Two-triangle impostor (.GLB + atlas)</span>
                    <Download className="w-3.5 h-3.5 text-[#F2F2F0]" />
                  </button>
                  {bakedAtlas && (
                    <button
                      type="button"
                      onClick={() =>
                        exportCanvasPng(bakedAtlas.albedoCanvas, 'octahedral-impostor-atlas.png')
                      }
                      className="py-2 px-3 rounded-none border border-white/28 bg-[#0F0F0F] hover:bg-[#161616] text-xs text-white flex items-center justify-between cursor-pointer"
                    >
                      <span>Octahedral albedo atlas (.PNG)</span>
                      <Download className="w-3.5 h-3.5 text-[#F2F2F0]" />
                    </button>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </aside>

    </div>
    </>
  );
};

