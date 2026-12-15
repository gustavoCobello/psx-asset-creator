import React, { useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Box,
  CopyCheck,
  Crosshair,
  RotateCw,
  Sparkles,
} from 'lucide-react';
import {
  BackMode,
  createDefaultDepth,
  createDefaultMotion,
  createDefaultShaders,
  DepthMode,
  DepthSettings,
  DitherColorDepth,
  DitherPattern,
  EasingType,
  EdgeMode,
  MetallicTintPreset,
  MOTION_PRESETS,
  PixelateStyle,
  PosterizePaletteMode,
  ShaderModuleKey,
  Slide,
  SlideMotionSettings,
  SlideShaderStack,
  TransitionType,
} from '../types/studio';
import { detectAlphaPivot } from '../utils/depthGeometry';

interface SlideInspectorProps {
  slide: Slide;
  slideIndex: number;
  totalSlides: number;
  onUpdateSlide: (patch: Partial<Slide>) => void;
  onApplyShadersToAll: (shaders: SlideShaderStack) => void;
}

type InspectorTab = 'depth' | 'motion' | 'shaders';

interface SliderRowProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit?: string;
  decimals?: number;
  onChange: (val: number) => void;
}

const SliderRow: React.FC<SliderRowProps> = ({
  label,
  value,
  min,
  max,
  step,
  unit = '',
  decimals = 2,
  onChange,
}) => (
  <div className="space-y-1.5">
    <div className="flex items-center justify-between text-xs">
      <span className="text-[#C9C9C4]">{label}</span>
      <span className="font-mono-nums text-[#F2F2F0]">
        {value.toFixed(decimals)}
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

interface ToggleSwitchProps {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
}

const ToggleSwitch: React.FC<ToggleSwitchProps> = ({ checked, onChange, label }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    onClick={() => onChange(!checked)}
    className={`w-9 h-5 rounded-none transition-colors p-0.5 cursor-pointer shrink-0 ${
      checked ? 'bg-[#F2F2F0]' : 'bg-white/15'
    }`}
  >
    <span
      className={`block w-4 h-4 rounded-none bg-[#0A0A0A] transition-transform ${
        checked ? 'translate-x-4' : 'translate-x-0'
      }`}
    />
  </button>
);

const SHADER_LABELS: Record<ShaderModuleKey, string> = {
  pixelate: 'Procedural pixelation',
  metallic: 'PBR metal',
  posterize: 'Posterization',
  dither: 'Dithering',
};

export const SlideInspector: React.FC<SlideInspectorProps> = ({
  slide,
  slideIndex,
  totalSlides,
  onUpdateSlide,
  onApplyShadersToAll,
}) => {
  const [tab, setTab] = useState<InspectorTab>('shaders');
  const [copiedNotice, setCopiedNotice] = useState(false);
  const pivotPadRef = useRef<HTMLDivElement | null>(null);
  const draggingPivotRef = useRef(false);

  const updateDepth = (patch: Partial<DepthSettings>) => {
    onUpdateSlide({ depth: { ...slide.depth, ...patch } });
  };

  const applyPivotFromPointer = (clientX: number, clientY: number) => {
    const el = pivotPadRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const nx = Math.max(0.05, Math.min(0.95, (clientX - rect.left) / Math.max(1, rect.width)));
    const ny = Math.max(0.05, Math.min(0.95, (clientY - rect.top) / Math.max(1, rect.height)));
    updateDepth({
      pivotX: Number((nx - 0.5).toFixed(3)),
      pivotY: Number((0.5 - ny).toFixed(3)),
    });
  };

  const updateMotion = (patch: Partial<SlideMotionSettings>) => {
    onUpdateSlide({ motion: { ...slide.motion, ...patch } });
  };

  const updateShaders = (patch: Partial<SlideShaderStack>) => {
    onUpdateSlide({ shaders: { ...slide.shaders, ...patch } });
  };

  const moveShaderStage = (idx: number, delta: number) => {
    const next = [...slide.shaders.order];
    const target = idx + delta;
    if (target < 0 || target >= next.length) return;
    [next[idx], next[target]] = [next[target], next[idx]];
    updateShaders({ order: next });
  };

  const applyShaderPreset = (
    preset: 'none' | 'chrome' | 'gold' | 'poster' | 'dither1bit' | 'pixel_led' | 'voronoi_metal'
  ) => {
    if (preset === 'none') {
      updateShaders(createDefaultShaders());
    } else if (preset === 'chrome') {
      updateShaders(
        createDefaultShaders({
          metallic: { enabled: true, tintPreset: 'chrome', metalness: 0.95, roughness: 0.14, intensity: 0.92 },
        })
      );
    } else if (preset === 'gold') {
      updateShaders(
        createDefaultShaders({
          metallic: { enabled: true, tintPreset: 'gold', metalness: 0.94, roughness: 0.2, intensity: 0.9 },
        })
      );
    } else if (preset === 'poster') {
      updateShaders(
        createDefaultShaders({
          posterize: { enabled: true, levels: 4, edgeSoftness: 0.08, saturation: 1.35, paletteMode: 'original' },
        })
      );
    } else if (preset === 'dither1bit') {
      updateShaders(
        createDefaultShaders({
          dither: { enabled: true, pattern: 'bayer4', colorDepth: '1bit', pixelScale: 3, intensity: 1.0 },
        })
      );
    } else if (preset === 'pixel_led') {
      updateShaders(
        createDefaultShaders({
          pixelate: {
            enabled: true,
            resolution: 48,
            style: 'clean',
            gridStrength: 0.15,
            jitter: 0.06,
            animSpeed: 0.4,
            intensity: 1.0,
            outlineStrength: 0.85,
            outlineColor: '#090b10',
          },
        })
      );
    } else if (preset === 'voronoi_metal') {
      updateShaders(
        createDefaultShaders({
          order: ['pixelate', 'metallic', 'posterize', 'dither'],
          pixelate: {
            enabled: true,
            resolution: 28,
            style: 'voronoi',
            gridStrength: 0.45,
            jitter: 0.12,
            animSpeed: 1.0,
            intensity: 1.0,
            outlineStrength: 0.0,
            outlineColor: '#090b10',
          },
          metallic: { enabled: true, tintPreset: 'iridescent', metalness: 0.9, roughness: 0.2, intensity: 0.85 },
        })
      );
    }
  };

  return (
    <aside className="w-[348px] shrink-0 bg-[#0F0F0F] border-l border-white/28 flex flex-col h-full select-none">
      {/* Slide header */}
      <div className="px-4 py-3.5 border-b border-white/28 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <input
            type="text"
            value={slide.title}
            onChange={(e) => onUpdateSlide({ title: e.target.value })}
            aria-label="Slide name"
            className="bg-transparent text-sm font-semibold text-[#F2F2F0] focus:outline-none focus:ring-1 focus:ring-[#F2F2F0] rounded-none px-1.5 py-0.5 -ml-1.5 flex-1 min-w-0"
          />
          <span className="text-xs font-mono-nums text-[#8A8A85] shrink-0">
            Slide {slideIndex + 1}/{totalSlides}
          </span>
        </div>

        {/* Segmented tabs */}
        <div className="grid grid-cols-3 gap-1 p-1 bg-[#0A0A0A] rounded-none border border-white/28">
          <button
            type="button"
            onClick={() => setTab('depth')}
            className={`py-1.5 px-2 rounded-none text-xs font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              tab === 'depth'
                ? 'bg-[#161616] text-white'
                : 'text-[#8A8A85] hover:text-white'
            }`}
          >
            <Box className="w-3.5 h-3.5" />
            <span>Depth</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('motion')}
            className={`py-1.5 px-2 rounded-none text-xs font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              tab === 'motion'
                ? 'bg-[#161616] text-white'
                : 'text-[#8A8A85] hover:text-white'
            }`}
          >
            <RotateCw className="w-3.5 h-3.5" />
            <span>Motion</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('shaders')}
            className={`py-1.5 px-2 rounded-none text-xs font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              tab === 'shaders'
                ? 'bg-[#161616] text-white'
                : 'text-[#8A8A85] hover:text-white'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Shaders</span>
          </button>
        </div>
      </div>

      {/* Scrollable Inspector Body */}
      <div className="flex-1 overflow-y-auto studio-scroll p-4 space-y-6">
        {tab === 'depth' && (
          <>
            {/* 3D Mode */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[#F2F2F0]">3D geometry</span>
                <button
                  type="button"
                  onClick={() => updateDepth(createDefaultDepth())}
                  className="text-[11px] text-[#8A8A85] hover:text-[#F2F2F0] cursor-pointer"
                >
                  Reset
                </button>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    { id: 'extrude', label: '3D cutout' },
                    { id: 'relief', label: 'Sculpted relief' },
                    { id: 'card', label: 'Card / slab' },
                    { id: 'alpha_cards', label: 'Alpha Cards' },
                    { id: 'crossed_planes', label: 'Crossed planes (tree)' },
                  ] as Array<{ id: DepthMode; label: string }>
                ).map((m, idx) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      if (m.id === 'crossed_planes') {
                        const nextCross = Math.max(4, slide.depth.crossPlanes || 4);
                        if (
                          slide.depth.mode !== 'crossed_planes' &&
                          Math.abs(slide.depth.pivotX) < 0.001 &&
                          Math.abs(slide.depth.pivotY) < 0.001
                        ) {
                          const detected = detectAlphaPivot(
                            slide.media.frames[0].canvas,
                            slide.depth.alphaThreshold,
                            'trunk'
                          );
                          updateDepth({ mode: m.id, crossPlanes: nextCross, ...detected });
                        } else {
                          updateDepth({ mode: m.id, crossPlanes: nextCross });
                        }
                      } else {
                        updateDepth({ mode: m.id });
                      }
                    }}
                    className={`py-2 px-2.5 rounded-none border text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      idx === 4 ? 'col-span-2' : ''
                    } ${
                      slide.depth.mode === m.id
                        ? 'bg-[#161616] border-[#F2F2F0] text-white'
                        : 'bg-[#0F0F0F] border-white/28 text-[#8A8A85] hover:text-white'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-4 pt-2 border-t border-white/28">
              {slide.depth.mode === 'alpha_cards' ? (
                <>
                  <SliderRow
                    label="Alpha card count"
                    value={slide.depth.cardCount}
                    min={1}
                    max={12}
                    step={1}
                    decimals={0}
                    onChange={(v) => updateDepth({ cardCount: v })}
                  />
                  {slide.depth.cardCount > 1 && (
                    <SliderRow
                      label="Layer spacing"
                      value={slide.depth.thickness}
                      min={0.04}
                      max={1.4}
                      step={0.02}
                      onChange={(v) => updateDepth({ thickness: v })}
                    />
                  )}
                  <SliderRow
                    label="Card curvature"
                    value={slide.depth.reliefStrength}
                    min={-0.32}
                    max={0.32}
                    step={0.01}
                    onChange={(v) => updateDepth({ reliefStrength: v })}
                  />
                  <SliderRow
                    label="Alpha cutoff (PNG)"
                    value={slide.depth.alphaThreshold}
                    min={0.05}
                    max={0.9}
                    step={0.01}
                    onChange={(v) => updateDepth({ alphaThreshold: v })}
                  />
                </>
              ) : slide.depth.mode === 'crossed_planes' ? (
                <>
                  <SliderRow
                    label="Crossed planes (Y axis)"
                    value={Math.max(3, slide.depth.crossPlanes)}
                    min={3}
                    max={12}
                    step={1}
                    decimals={0}
                    unit=" planes"
                    onChange={(v) => updateDepth({ crossPlanes: v })}
                  />
                  <div className="flex items-center justify-between py-1">
                    <span className="text-xs text-[#C9C9C4]">Horizontal canopy (tree)</span>
                    <ToggleSwitch
                      checked={slide.depth.crossCanopy}
                      label="Add a horizontal canopy plane"
                      onChange={(v) => updateDepth({ crossCanopy: v })}
                    />
                  </div>
                  <SliderRow
                    label="Organic curvature"
                    value={slide.depth.reliefStrength}
                    min={-0.32}
                    max={0.32}
                    step={0.01}
                    onChange={(v) => updateDepth({ reliefStrength: v })}
                  />
                  <SliderRow
                    label="Alpha cutoff (PNG)"
                    value={slide.depth.alphaThreshold}
                    min={0.05}
                    max={0.9}
                    step={0.01}
                    onChange={(v) => updateDepth({ alphaThreshold: v })}
                  />
                </>
              ) : (
                <>
                  <SliderRow
                    label="Thickness (depth)"
                    value={slide.depth.thickness}
                    min={0.04}
                    max={1.4}
                    step={0.02}
                    onChange={(v) => updateDepth({ thickness: v })}
                  />
                  <SliderRow
                    label="Edge bevel"
                    value={slide.depth.bevel}
                    min={0}
                    max={0.14}
                    step={0.005}
                    decimals={3}
                    onChange={(v) => updateDepth({ bevel: v })}
                  />
                  <SliderRow
                    label="Luminance relief"
                    value={slide.depth.reliefStrength}
                    min={-0.32}
                    max={0.32}
                    step={0.01}
                    onChange={(v) => updateDepth({ reliefStrength: v })}
                  />
                  {slide.depth.mode !== 'card' && (
                    <SliderRow
                      label="Alpha cutoff (PNG)"
                      value={slide.depth.alphaThreshold}
                      min={0.05}
                      max={0.9}
                      step={0.01}
                      onChange={(v) => updateDepth({ alphaThreshold: v })}
                    />
                  )}
                </>
              )}
              <SliderRow
                label="Scene scale"
                value={slide.depth.scale}
                min={0.5}
                max={1.5}
                step={0.02}
                unit="x"
                onChange={(v) => updateDepth({ scale: v })}
              />
            </div>

            {/* Center / 3D Pivot Axis Editor */}
            <div className="space-y-3 pt-4 border-t border-white/28">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[#F2F2F0] flex items-center gap-1.5">
                  <Crosshair className="w-3.5 h-3.5 text-[#F2F2F0]" />
                  <span>Center and axis (3D pivot)</span>
                </span>
                <button
                  type="button"
                  onClick={() => updateDepth({ pivotX: 0, pivotY: 0 })}
                  className="text-[11px] text-[#8A8A85] hover:text-[#F2F2F0] cursor-pointer"
                >
                  Reset
                </button>
              </div>

              {/* Interactive Thumbnail Crosshair Pad */}
              <div className="flex justify-center bg-[#0A0A0A] rounded-none border border-white/28 p-2.5">
                <div
                  ref={pivotPadRef}
                  onPointerDown={(e) => {
                    draggingPivotRef.current = true;
                    e.currentTarget.setPointerCapture(e.pointerId);
                    applyPivotFromPointer(e.clientX, e.clientY);
                  }}
                  onPointerMove={(e) => {
                    if (draggingPivotRef.current) {
                      applyPivotFromPointer(e.clientX, e.clientY);
                    }
                  }}
                  onPointerUp={(e) => {
                    draggingPivotRef.current = false;
                    e.currentTarget.releasePointerCapture(e.pointerId);
                  }}
                  onPointerCancel={() => {
                    draggingPivotRef.current = false;
                  }}
                  style={{
                    aspectRatio: `${slide.media.width} / ${slide.media.height}`,
                  }}
                  className="relative max-h-36 max-w-full h-36 checkerboard-bg rounded-none border border-white/28 overflow-hidden cursor-crosshair touch-none select-none"
                >
                  <img
                    src={slide.media.thumbnailUrl}
                    alt="Pivot position"
                    className="w-full h-full object-fill pointer-events-none"
                    referrerPolicy="no-referrer"
                  />
                  {/* Vertical spin/intersection axis line */}
                  <div
                    style={{ left: `${(0.5 + slide.depth.pivotX) * 100}%` }}
                    className="pointer-events-none absolute top-0 bottom-0 w-px bg-[#F2F2F0]/85 shadow-[0_0_4px_rgba(0,0,0,0.9)]"
                  />
                  {/* Horizontal center line */}
                  <div
                    style={{ top: `${(0.5 - slide.depth.pivotY) * 100}%` }}
                    className="pointer-events-none absolute left-0 right-0 h-px bg-[#F2F2F0]/65 shadow-[0_0_4px_rgba(0,0,0,0.9)]"
                  />
                  {/* Center dot */}
                  <div
                    style={{
                      left: `${(0.5 + slide.depth.pivotX) * 100}%`,
                      top: `${(0.5 - slide.depth.pivotY) * 100}%`,
                    }}
                    className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 w-3 h-3 rounded-none border-2 border-[#F2F2F0] bg-[#0A0A0A]/80"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    updateDepth(
                      detectAlphaPivot(
                        slide.media.frames[0].canvas,
                        slide.depth.alphaThreshold,
                        'trunk'
                      )
                    )
                  }
                  className="py-1.5 px-2 rounded-none border border-white/28 bg-[#0F0F0F] hover:bg-[#161616] hover:border-[#F2F2F0]/50 text-[11px] text-[#C9C9C4] cursor-pointer whitespace-nowrap"
                >
                  Align trunk / base
                </button>
                <button
                  type="button"
                  onClick={() =>
                    updateDepth(
                      detectAlphaPivot(
                        slide.media.frames[0].canvas,
                        slide.depth.alphaThreshold,
                        'mass'
                      )
                    )
                  }
                  className="py-1.5 px-2 rounded-none border border-white/28 bg-[#0F0F0F] hover:bg-[#161616] hover:border-[#F2F2F0]/50 text-[11px] text-[#C9C9C4] cursor-pointer whitespace-nowrap"
                >
                  Visual center (mass)
                </button>
              </div>

              <SliderRow
                label="Horizontal center (X)"
                value={slide.depth.pivotX}
                min={-0.45}
                max={0.45}
                step={0.005}
                decimals={3}
                onChange={(v) => updateDepth({ pivotX: v })}
              />
              <SliderRow
                label="Vertical center (Y)"
                value={slide.depth.pivotY}
                min={-0.45}
                max={0.45}
                step={0.005}
                decimals={3}
                onChange={(v) => updateDepth({ pivotY: v })}
              />
            </div>

            {/* Edge & Backside */}
            <div className="space-y-3 pt-4 border-t border-white/28">
              <span className="text-xs font-medium text-[#F2F2F0] block">Sides & back</span>
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs text-[#8A8A85]">
                  <span>Side finish</span>
                  {slide.depth.edgeMode === 'solid' && (
                    <input
                      type="color"
                      value={slide.depth.edgeColor}
                      onChange={(e) => updateDepth({ edgeColor: e.target.value })}
                      className="w-6 h-5 rounded-none border border-white/45 bg-transparent cursor-pointer"
                    />
                  )}
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: 'mirror', label: 'Mirror image' },
                      { id: 'metallic', label: 'Metal edge' },
                      { id: 'solid', label: 'Solid color' },
                    ] as Array<{ id: EdgeMode; label: string }>
                  ).map((em) => (
                    <button
                      key={em.id}
                      type="button"
                      onClick={() => updateDepth({ edgeMode: em.id })}
                      className={`py-1.5 px-2 rounded-none border text-[11px] cursor-pointer whitespace-nowrap ${
                        slide.depth.edgeMode === em.id
                          ? 'bg-[#161616] border-[#F2F2F0] text-white'
                          : 'bg-[#0F0F0F] border-white/28 text-[#8A8A85] hover:text-white'
                      }`}
                    >
                      {em.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs text-[#8A8A85]">
                  <span>Back face</span>
                  {slide.depth.backMode === 'solid' && (
                    <input
                      type="color"
                      value={slide.depth.backColor}
                      onChange={(e) => updateDepth({ backColor: e.target.value })}
                      className="w-6 h-5 rounded-none border border-white/45 bg-transparent cursor-pointer"
                    />
                  )}
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: 'mirror', label: 'Aligned' },
                      { id: 'same', label: 'Flipped' },
                      { id: 'solid', label: 'Solid color' },
                    ] as Array<{ id: BackMode; label: string }>
                  ).map((bm) => (
                    <button
                      key={bm.id}
                      type="button"
                      onClick={() => updateDepth({ backMode: bm.id })}
                      className={`py-1.5 px-2 rounded-none border text-[11px] cursor-pointer whitespace-nowrap ${
                        slide.depth.backMode === bm.id
                          ? 'bg-[#161616] border-[#F2F2F0] text-white'
                          : 'bg-[#0F0F0F] border-white/28 text-[#8A8A85] hover:text-white'
                      }`}
                    >
                      {bm.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Image adjustments */}
            <div className="space-y-3 pt-4 border-t border-white/28">
              <span className="text-xs font-medium text-[#F2F2F0] block">Media settings</span>
              <SliderRow
                label="Brightness"
                value={slide.depth.brightness}
                min={0.5}
                max={1.6}
                step={0.02}
                onChange={(v) => updateDepth({ brightness: v })}
              />
              <SliderRow
                label="Contrast"
                value={slide.depth.contrast}
                min={0.5}
                max={1.8}
                step={0.02}
                onChange={(v) => updateDepth({ contrast: v })}
              />
              <SliderRow
                label="Saturation"
                value={slide.depth.saturation}
                min={0}
                max={2.0}
                step={0.02}
                onChange={(v) => updateDepth({ saturation: v })}
              />
            </div>
          </>
        )}

        {tab === 'motion' && (
          <>
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[#F2F2F0]">Motion type</span>
                <button
                  type="button"
                  onClick={() => updateMotion(createDefaultMotion())}
                  className="text-[11px] text-[#8A8A85] hover:text-[#F2F2F0] cursor-pointer"
                >
                  Reset
                </button>
              </div>
              <div className="grid grid-cols-1 gap-1.5">
                {MOTION_PRESETS.map((mp) => {
                  const active = slide.motion.type === mp.id;
                  return (
                    <button
                      key={mp.id}
                      type="button"
                      onClick={() => updateMotion({ type: mp.id })}
                      className={`px-3 py-2 rounded-none border text-left transition-colors cursor-pointer flex items-center justify-between ${
                        active
                          ? 'bg-[#161616] border-[#F2F2F0] text-white'
                          : 'bg-[#0F0F0F] border-white/28 text-[#C9C9C4] hover:text-white hover:border-white/28'
                      }`}
                    >
                      <span className="text-xs font-medium">{mp.label}</span>
                      <span className="text-[11px] text-[#8A8A85]">{mp.desc}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-4 pt-3 border-t border-white/28">
              <SliderRow
                label="Slide duration"
                value={slide.motion.duration}
                min={1.0}
                max={10.0}
                step={0.1}
                decimals={1}
                unit="s"
                onChange={(v) => updateMotion({ duration: v })}
              />
              <SliderRow
                label="Turns per slide"
                value={slide.motion.rotations}
                min={0.5}
                max={4}
                step={0.5}
                decimals={1}
                unit="x"
                onChange={(v) => updateMotion({ rotations: v })}
              />

              <div className="space-y-1.5">
                <span className="text-xs text-[#C9C9C4] block">Spin direction</span>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => updateMotion({ direction: 1 })}
                    className={`py-1.5 rounded-none border text-xs cursor-pointer ${
                      slide.motion.direction === 1
                        ? 'bg-[#161616] border-[#F2F2F0] text-white'
                        : 'bg-[#0F0F0F] border-white/28 text-[#8A8A85]'
                    }`}
                  >
                    Clockwise
                  </button>
                  <button
                    type="button"
                    onClick={() => updateMotion({ direction: -1 })}
                    className={`py-1.5 rounded-none border text-xs cursor-pointer ${
                      slide.motion.direction === -1
                        ? 'bg-[#161616] border-[#F2F2F0] text-white'
                        : 'bg-[#0F0F0F] border-white/28 text-[#8A8A85]'
                    }`}
                  >
                    Counterclockwise
                  </button>
                </div>
              </div>

              <SliderRow
                label="X-axis tilt"
                value={slide.motion.tiltX}
                min={-45}
                max={45}
                step={1}
                decimals={0}
                unit="°"
                onChange={(v) => updateMotion({ tiltX: v })}
              />
              <SliderRow
                label="Z-axis tilt"
                value={slide.motion.tiltZ}
                min={-45}
                max={45}
                step={1}
                decimals={0}
                unit="°"
                onChange={(v) => updateMotion({ tiltZ: v })}
              />
              <SliderRow
                label="Vertical float"
                value={slide.motion.floatAmplitude}
                min={0}
                max={0.35}
                step={0.01}
                onChange={(v) => updateMotion({ floatAmplitude: v })}
              />
            </div>

            <div className="space-y-3 pt-3 border-t border-white/28">
              <div className="space-y-1.5">
                <span className="text-xs text-[#C9C9C4] block">Easing curve</span>
                <div className="grid grid-cols-4 gap-1">
                  {(
                    [
                      { id: 'linear', label: 'Linear' },
                      { id: 'smooth', label: 'Smooth' },
                      { id: 'elastic', label: 'Elastic' },
                      { id: 'pulse', label: 'Pulse' },
                    ] as Array<{ id: EasingType; label: string }>
                  ).map((ea) => (
                    <button
                      key={ea.id}
                      type="button"
                      onClick={() => updateMotion({ easing: ea.id })}
                      className={`py-1.5 rounded-none border text-[11px] cursor-pointer ${
                        slide.motion.easing === ea.id
                          ? 'bg-[#161616] border-[#F2F2F0] text-white'
                          : 'bg-[#0F0F0F] border-white/28 text-[#8A8A85]'
                      }`}
                    >
                      {ea.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <span className="text-xs text-[#C9C9C4] block">Slide transition</span>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: 'cut', label: 'Hard cut' },
                      { id: 'spin_whip', label: 'Whip spin' },
                      { id: 'scale_pop', label: 'Scale Pop' },
                    ] as Array<{ id: TransitionType; label: string }>
                  ).map((tr) => (
                    <button
                      key={tr.id}
                      type="button"
                      onClick={() => onUpdateSlide({ transition: tr.id })}
                      className={`py-1.5 rounded-none border text-[11px] cursor-pointer ${
                        slide.transition === tr.id
                          ? 'bg-[#161616] border-[#F2F2F0] text-white'
                          : 'bg-[#0F0F0F] border-white/28 text-[#8A8A85]'
                      }`}
                    >
                      {tr.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </>
        )}

        {tab === 'shaders' && (
          <>
            {/* Quick Shader Presets */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[#F2F2F0]">Slide presets</span>
                <button
                  type="button"
                  onClick={() => applyShaderPreset('none')}
                  className="text-[11px] text-[#8A8A85] hover:text-[#F2F2F0] cursor-pointer"
                >
                  Disable all
                </button>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {[
                  { id: 'pixel_led', label: 'Pixel Art' },
                  { id: 'voronoi_metal', label: 'Voronoi Metal' },
                  { id: 'chrome', label: 'Chrome' },
                  { id: 'gold', label: 'Gold' },
                  { id: 'poster', label: 'Poster Pop' },
                  { id: 'dither1bit', label: '1-Bit Dither' },
                ].map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() =>
                      applyShaderPreset(
                        p.id as
                          | 'chrome'
                          | 'gold'
                          | 'poster'
                          | 'dither1bit'
                          | 'pixel_led'
                          | 'voronoi_metal'
                      )
                    }
                    className="py-1.5 px-2 rounded-none border border-white/28 bg-[#0F0F0F] hover:bg-[#161616] hover:border-white/45 text-[11px] text-[#C9C9C4] cursor-pointer whitespace-nowrap"
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Shader Stack Order + Modules */}
            <div className="space-y-4">
              {slide.shaders.order.map((moduleKey, orderIdx) => {
                const maxOrderIdx = slide.shaders.order.length - 1;

                if (moduleKey === 'pixelate') {
                  const px = slide.shaders.pixelate;
                  return (
                    <div
                      key="pixelate"
                      className={`rounded-none border p-3.5 space-y-3.5 transition-colors ${
                        px.enabled
                          ? 'bg-[#161616] border-[#F2F2F0]/40'
                          : 'bg-[#0F0F0F] border-white/28'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] font-mono-nums text-[#8A8A85]">
                            {orderIdx + 1}.
                          </span>
                          <span className="text-xs font-semibold text-white">
                            {SHADER_LABELS.pixelate}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            title="Move effect up"
                            disabled={orderIdx === 0}
                            onClick={() => moveShaderStage(orderIdx, -1)}
                            className="p-1 rounded-none hover:bg-white/10 text-[#8A8A85] hover:text-white disabled:opacity-25 cursor-pointer"
                          >
                            <ArrowUp className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            title="Move effect down"
                            disabled={orderIdx === maxOrderIdx}
                            onClick={() => moveShaderStage(orderIdx, 1)}
                            className="p-1 rounded-none hover:bg-white/10 text-[#8A8A85] hover:text-white disabled:opacity-25 cursor-pointer"
                          >
                            <ArrowDown className="w-3 h-3" />
                          </button>
                          <ToggleSwitch
                            checked={px.enabled}
                            label="Enable procedural pixelation"
                            onChange={(v) =>
                              updateShaders({ pixelate: { ...px, enabled: v } })
                            }
                          />
                        </div>
                      </div>

                      {px.enabled && (
                        <div className="space-y-3 pt-2 border-t border-white/28">
                          <div className="space-y-1.5">
                            <span className="text-xs text-[#C9C9C4] block">Procedural style</span>
                            <div className="grid grid-cols-2 gap-1">
                              {(
                                [
                                  { id: 'clean', label: 'Solid blocks' },
                                  { id: 'beveled', label: 'Beveled 3D LED' },
                                  { id: 'voronoi', label: 'Voronoi crystal' },
                                  { id: 'crt', label: 'CRT Subpixel' },
                                ] as Array<{ id: PixelateStyle; label: string }>
                              ).map((ps) => (
                                <button
                                  key={ps.id}
                                  type="button"
                                  onClick={() =>
                                    updateShaders({ pixelate: { ...px, style: ps.id } })
                                  }
                                  className={`py-1.5 px-2 rounded-none border text-[11px] cursor-pointer whitespace-nowrap ${
                                    px.style === ps.id
                                      ? 'bg-[#161616] border-[#F2F2F0] text-white'
                                      : 'bg-[#0F0F0F] border-white/28 text-[#8A8A85]'
                                  }`}
                                >
                                  {ps.label}
                                </button>
                              ))}
                            </div>
                          </div>

                          <SliderRow
                            label="Pixel art resolution"
                            value={px.resolution}
                            min={16}
                            max={160}
                            step={2}
                            decimals={0}
                            unit="px"
                            onChange={(v) =>
                              updateShaders({ pixelate: { ...px, resolution: v } })
                            }
                          />
                          {px.style !== 'voronoi' && (
                            <div className="space-y-1.5">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs text-[#C9C9C4]">Silhouette outline</span>
                                <div className="flex items-center gap-2">
                                  <input
                                    type="color"
                                    value={px.outlineColor}
                                    onChange={(e) =>
                                      updateShaders({
                                        pixelate: { ...px, outlineColor: e.target.value },
                                      })
                                    }
                                    aria-label="Pixel art outline color"
                                    className="w-6 h-5 rounded-none border border-white/45 bg-transparent cursor-pointer"
                                  />
                                  <span className="text-xs font-mono-nums text-[#F2F2F0]">
                                    {px.outlineStrength.toFixed(2)}
                                  </span>
                                </div>
                              </div>
                              <input
                                type="range"
                                className="studio-slider"
                                min={0}
                                max={1}
                                step={0.05}
                                value={px.outlineStrength}
                                onChange={(e) =>
                                  updateShaders({
                                    pixelate: { ...px, outlineStrength: parseFloat(e.target.value) },
                                  })
                                }
                              />
                            </div>
                          )}
                          <SliderRow
                            label="Grid / procedural border"
                            value={px.gridStrength}
                            min={0}
                            max={1}
                            step={0.02}
                            onChange={(v) =>
                              updateShaders({ pixelate: { ...px, gridStrength: v } })
                            }
                          />
                          <SliderRow
                            label="Tone variation per cell"
                            value={px.jitter}
                            min={0}
                            max={0.5}
                            step={0.02}
                            onChange={(v) =>
                              updateShaders({ pixelate: { ...px, jitter: v } })
                            }
                          />
                          <SliderRow
                            label="Procedural animation"
                            value={px.animSpeed}
                            min={0}
                            max={3}
                            step={0.1}
                            decimals={1}
                            unit="x"
                            onChange={(v) =>
                              updateShaders({ pixelate: { ...px, animSpeed: v } })
                            }
                          />
                          <SliderRow
                            label="Style strength"
                            value={px.intensity}
                            min={0}
                            max={1}
                            step={0.02}
                            onChange={(v) =>
                              updateShaders({ pixelate: { ...px, intensity: v } })
                            }
                          />
                        </div>
                      )}
                    </div>
                  );
                }

                if (moduleKey === 'metallic') {
                  const m = slide.shaders.metallic;
                  return (
                    <div
                      key="metallic"
                      className={`rounded-none border p-3.5 space-y-3.5 transition-colors ${
                        m.enabled
                          ? 'bg-[#161616] border-[#F2F2F0]/40'
                          : 'bg-[#0F0F0F] border-white/28'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] font-mono-nums text-[#8A8A85]">
                            {orderIdx + 1}.
                          </span>
                          <span className="text-xs font-semibold text-white">
                            {SHADER_LABELS.metallic}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            title="Move effect up"
                            disabled={orderIdx === 0}
                            onClick={() => moveShaderStage(orderIdx, -1)}
                            className="p-1 rounded-none hover:bg-white/10 text-[#8A8A85] hover:text-white disabled:opacity-25 cursor-pointer"
                          >
                            <ArrowUp className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            title="Move effect down"
                            disabled={orderIdx === maxOrderIdx}
                            onClick={() => moveShaderStage(orderIdx, 1)}
                            className="p-1 rounded-none hover:bg-white/10 text-[#8A8A85] hover:text-white disabled:opacity-25 cursor-pointer"
                          >
                            <ArrowDown className="w-3 h-3" />
                          </button>
                          <ToggleSwitch
                            checked={m.enabled}
                            label="Enable metallic shader"
                            onChange={(v) =>
                              updateShaders({ metallic: { ...m, enabled: v } })
                            }
                          />
                        </div>
                      </div>

                      {m.enabled && (
                        <div className="space-y-3 pt-2 border-t border-white/28">
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between text-xs text-[#C9C9C4]">
                              <span>Metal finish</span>
                              {m.tintPreset === 'custom' && (
                                <input
                                  type="color"
                                  value={m.customTint}
                                  onChange={(e) =>
                                    updateShaders({
                                      metallic: { ...m, customTint: e.target.value },
                                    })
                                  }
                                  className="w-6 h-5 rounded-none border border-white/45 bg-transparent cursor-pointer"
                                />
                              )}
                            </div>
                            <div className="grid grid-cols-3 gap-1">
                              {(
                                [
                                  { id: 'chrome', label: 'Chrome' },
                                  { id: 'gold', label: 'Gold' },
                                  { id: 'copper', label: 'Copper' },
                                  { id: 'obsidian', label: 'Titanium' },
                                  { id: 'iridescent', label: 'Iridescent' },
                                  { id: 'custom', label: 'Custom' },
                                ] as Array<{ id: MetallicTintPreset; label: string }>
                              ).map((tp) => (
                                <button
                                  key={tp.id}
                                  type="button"
                                  onClick={() =>
                                    updateShaders({
                                      metallic: { ...m, tintPreset: tp.id },
                                    })
                                  }
                                  className={`py-1 px-1.5 rounded-none border text-[11px] cursor-pointer whitespace-nowrap ${
                                    m.tintPreset === tp.id
                                      ? 'bg-[#161616] border-[#F2F2F0] text-white'
                                      : 'bg-[#0F0F0F] border-white/28 text-[#8A8A85]'
                                  }`}
                                >
                                  {tp.label}
                                </button>
                              ))}
                            </div>
                          </div>

                          <SliderRow
                            label="Effect strength"
                            value={m.intensity}
                            min={0}
                            max={1}
                            step={0.02}
                            onChange={(v) =>
                              updateShaders({ metallic: { ...m, intensity: v } })
                            }
                          />
                          <SliderRow
                            label="Metalness"
                            value={m.metalness}
                            min={0}
                            max={1}
                            step={0.02}
                            onChange={(v) =>
                              updateShaders({ metallic: { ...m, metalness: v } })
                            }
                          />
                          <SliderRow
                            label="Roughness"
                            value={m.roughness}
                            min={0.04}
                            max={1}
                            step={0.02}
                            onChange={(v) =>
                              updateShaders({ metallic: { ...m, roughness: v } })
                            }
                          />
                          <SliderRow
                            label="Environment reflection"
                            value={m.envIntensity}
                            min={0.2}
                            max={2.4}
                            step={0.05}
                            onChange={(v) =>
                              updateShaders({ metallic: { ...m, envIntensity: v } })
                            }
                          />
                          <SliderRow
                            label="Fresnel rim light"
                            value={m.fresnel}
                            min={0}
                            max={1.5}
                            step={0.05}
                            onChange={(v) =>
                              updateShaders({ metallic: { ...m, fresnel: v } })
                            }
                          />
                          <SliderRow
                            label="Key light angle"
                            value={m.lightAngle}
                            min={0}
                            max={360}
                            step={5}
                            decimals={0}
                            unit="°"
                            onChange={(v) =>
                              updateShaders({ metallic: { ...m, lightAngle: v } })
                            }
                          />
                        </div>
                      )}
                    </div>
                  );
                }

                if (moduleKey === 'posterize') {
                  const p = slide.shaders.posterize;
                  return (
                    <div
                      key="posterize"
                      className={`rounded-none border p-3.5 space-y-3.5 transition-colors ${
                        p.enabled
                          ? 'bg-[#161616] border-[#F2F2F0]/40'
                          : 'bg-[#0F0F0F] border-white/28'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] font-mono-nums text-[#8A8A85]">
                            {orderIdx + 1}.
                          </span>
                          <span className="text-xs font-semibold text-white">
                            {SHADER_LABELS.posterize}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            title="Move effect up"
                            disabled={orderIdx === 0}
                            onClick={() => moveShaderStage(orderIdx, -1)}
                            className="p-1 rounded-none hover:bg-white/10 text-[#8A8A85] hover:text-white disabled:opacity-25 cursor-pointer"
                          >
                            <ArrowUp className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            title="Move effect down"
                            disabled={orderIdx === maxOrderIdx}
                            onClick={() => moveShaderStage(orderIdx, 1)}
                            className="p-1 rounded-none hover:bg-white/10 text-[#8A8A85] hover:text-white disabled:opacity-25 cursor-pointer"
                          >
                            <ArrowDown className="w-3 h-3" />
                          </button>
                          <ToggleSwitch
                            checked={p.enabled}
                            label="Enable posterization shader"
                            onChange={(v) =>
                              updateShaders({ posterize: { ...p, enabled: v } })
                            }
                          />
                        </div>
                      </div>

                      {p.enabled && (
                        <div className="space-y-3 pt-2 border-t border-white/28">
                          <SliderRow
                            label="Color levels (bands)"
                            value={p.levels}
                            min={2}
                            max={16}
                            step={1}
                            decimals={0}
                            onChange={(v) =>
                              updateShaders({ posterize: { ...p, levels: v } })
                            }
                          />
                          <SliderRow
                            label="Edge softness"
                            value={p.edgeSoftness}
                            min={0}
                            max={0.48}
                            step={0.02}
                            onChange={(v) =>
                              updateShaders({ posterize: { ...p, edgeSoftness: v } })
                            }
                          />
                          <SliderRow
                            label="Saturation"
                            value={p.saturation}
                            min={0}
                            max={2}
                            step={0.05}
                            onChange={(v) =>
                              updateShaders({ posterize: { ...p, saturation: v } })
                            }
                          />

                          <div className="space-y-1.5">
                            <span className="text-xs text-[#C9C9C4] block">Palette mode</span>
                            <div className="grid grid-cols-3 gap-1">
                              {(
                                [
                                  { id: 'original', label: 'Original' },
                                  { id: 'duotone', label: 'Duotone' },
                                  { id: 'tricolor', label: 'Tricolor' },
                                ] as Array<{ id: PosterizePaletteMode; label: string }>
                              ).map((pm) => (
                                <button
                                  key={pm.id}
                                  type="button"
                                  onClick={() =>
                                    updateShaders({
                                      posterize: { ...p, paletteMode: pm.id },
                                    })
                                  }
                                  className={`py-1 px-1.5 rounded-none border text-[11px] cursor-pointer ${
                                    p.paletteMode === pm.id
                                      ? 'bg-[#161616] border-[#F2F2F0] text-white'
                                      : 'bg-[#0F0F0F] border-white/28 text-[#8A8A85]'
                                  }`}
                                >
                                  {pm.label}
                                </button>
                              ))}
                            </div>
                          </div>

                          {p.paletteMode !== 'original' && (
                            <div className="flex items-center gap-3 pt-1">
                              <label className="flex items-center gap-1.5 text-[11px] text-[#C9C9C4]">
                                <span>Shadow</span>
                                <input
                                  type="color"
                                  value={p.shadowColor}
                                  onChange={(e) =>
                                    updateShaders({
                                      posterize: { ...p, shadowColor: e.target.value },
                                    })
                                  }
                                  className="w-6 h-5 rounded-none border border-white/45 bg-transparent cursor-pointer"
                                />
                              </label>
                              {p.paletteMode === 'tricolor' && (
                                <label className="flex items-center gap-1.5 text-[11px] text-[#C9C9C4]">
                                  <span>Midtone</span>
                                  <input
                                    type="color"
                                    value={p.midColor}
                                    onChange={(e) =>
                                      updateShaders({
                                        posterize: { ...p, midColor: e.target.value },
                                      })
                                    }
                                    className="w-6 h-5 rounded-none border border-white/45 bg-transparent cursor-pointer"
                                  />
                                </label>
                              )}
                              <label className="flex items-center gap-1.5 text-[11px] text-[#C9C9C4]">
                                <span>Lighting</span>
                                <input
                                  type="color"
                                  value={p.highlightColor}
                                  onChange={(e) =>
                                    updateShaders({
                                      posterize: { ...p, highlightColor: e.target.value },
                                    })
                                  }
                                  className="w-6 h-5 rounded-none border border-white/45 bg-transparent cursor-pointer"
                                />
                              </label>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                }

                // Dither module
                const d = slide.shaders.dither;
                return (
                  <div
                    key="dither"
                    className={`rounded-none border p-3.5 space-y-3.5 transition-colors ${
                      d.enabled
                        ? 'bg-[#161616] border-[#F2F2F0]/40'
                        : 'bg-[#0F0F0F] border-white/28'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-mono-nums text-[#8A8A85]">
                          {orderIdx + 1}.
                        </span>
                        <span className="text-xs font-semibold text-white">
                          {SHADER_LABELS.dither}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          title="Move effect up"
                          disabled={orderIdx === 0}
                          onClick={() => moveShaderStage(orderIdx, -1)}
                          className="p-1 rounded-none hover:bg-white/10 text-[#8A8A85] hover:text-white disabled:opacity-25 cursor-pointer"
                        >
                          <ArrowUp className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          title="Move effect down"
                          disabled={orderIdx === 2}
                          onClick={() => moveShaderStage(orderIdx, 1)}
                          className="p-1 rounded-none hover:bg-white/10 text-[#8A8A85] hover:text-white disabled:opacity-25 cursor-pointer"
                        >
                          <ArrowDown className="w-3 h-3" />
                        </button>
                        <ToggleSwitch
                          checked={d.enabled}
                          label="Enable dithering shader"
                          onChange={(v) =>
                            updateShaders({ dither: { ...d, enabled: v } })
                          }
                        />
                      </div>
                    </div>

                    {d.enabled && (
                      <div className="space-y-3 pt-2 border-t border-white/28">
                        <div className="space-y-1.5">
                          <span className="text-xs text-[#C9C9C4] block">Matrix / pattern</span>
                          <div className="grid grid-cols-3 gap-1">
                            {(
                              [
                                { id: 'bayer2', label: 'Bayer 2×2' },
                                { id: 'bayer4', label: 'Bayer 4×4' },
                                { id: 'bayer8', label: 'Bayer 8×8' },
                                { id: 'halftone', label: 'Halftone' },
                                { id: 'scanline', label: 'Scanline' },
                              ] as Array<{ id: DitherPattern; label: string }>
                            ).map((dp) => (
                              <button
                                key={dp.id}
                                type="button"
                                onClick={() =>
                                  updateShaders({ dither: { ...d, pattern: dp.id } })
                                }
                                className={`py-1 px-1.5 rounded-none border text-[11px] cursor-pointer whitespace-nowrap ${
                                  d.pattern === dp.id
                                    ? 'bg-[#161616] border-[#F2F2F0] text-white'
                                    : 'bg-[#0F0F0F] border-white/28 text-[#8A8A85]'
                                }`}
                              >
                                {dp.label}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="space-y-1.5">
                          <span className="text-xs text-[#C9C9C4] block">Color depth</span>
                          <div className="grid grid-cols-4 gap-1">
                            {(
                              [
                                { id: '1bit', label: '1-Bit' },
                                { id: '2bit', label: '2-Bit' },
                                { id: '4bit', label: '4-Bit' },
                                { id: 'rgb', label: 'RGB' },
                              ] as Array<{ id: DitherColorDepth; label: string }>
                            ).map((cd) => (
                              <button
                                key={cd.id}
                                type="button"
                                onClick={() =>
                                  updateShaders({ dither: { ...d, colorDepth: cd.id } })
                                }
                                className={`py-1 rounded-none border text-[11px] cursor-pointer ${
                                  d.colorDepth === cd.id
                                    ? 'bg-[#161616] border-[#F2F2F0] text-white'
                                    : 'bg-[#0F0F0F] border-white/28 text-[#8A8A85]'
                                }`}
                              >
                                {cd.label}
                              </button>
                            ))}
                          </div>
                        </div>

                        {d.colorDepth === '1bit' && (
                          <div className="flex items-center gap-4">
                            <label className="flex items-center gap-1.5 text-[11px] text-[#C9C9C4]">
                              <span>Dark</span>
                              <input
                                type="color"
                                value={d.darkColor}
                                onChange={(e) =>
                                  updateShaders({
                                    dither: { ...d, darkColor: e.target.value },
                                  })
                                }
                                className="w-6 h-5 rounded-none border border-white/45 bg-transparent cursor-pointer"
                              />
                            </label>
                            <label className="flex items-center gap-1.5 text-[11px] text-[#C9C9C4]">
                              <span>Light</span>
                              <input
                                type="color"
                                value={d.lightColor}
                                onChange={(e) =>
                                  updateShaders({
                                    dither: { ...d, lightColor: e.target.value },
                                  })
                                }
                                className="w-6 h-5 rounded-none border border-white/45 bg-transparent cursor-pointer"
                              />
                            </label>
                          </div>
                        )}

                        <SliderRow
                          label="Dot / pixel size"
                          value={d.pixelScale}
                          min={1}
                          max={10}
                          step={0.5}
                          decimals={1}
                          unit="px"
                          onChange={(v) =>
                            updateShaders({ dither: { ...d, pixelScale: v } })
                          }
                        />
                        <SliderRow
                          label="Blend strength"
                          value={d.intensity}
                          min={0}
                          max={1}
                          step={0.02}
                          onChange={(v) =>
                            updateShaders({ dither: { ...d, intensity: v } })
                          }
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {totalSlides > 1 && (
              <button
                type="button"
                onClick={() => {
                  onApplyShadersToAll(slide.shaders);
                  setCopiedNotice(true);
                  setTimeout(() => setCopiedNotice(false), 1800);
                }}
                className="w-full py-2 px-3 rounded-none border border-white/28 bg-[#161616] hover:bg-[#161616] text-xs font-medium text-[#C9C9C4] flex items-center justify-center gap-2 cursor-pointer"
              >
                <CopyCheck className="w-3.5 h-3.5 text-[#F2F2F0]" />
                <span>
                  {copiedNotice
                    ? 'Shaders applied to all slides!'
                    : 'Copy these shaders to all slides'}
                </span>
              </button>
            )}
          </>
        )}
      </div>
    </aside>
  );
};
