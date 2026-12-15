import React from 'react';
import { ArrowDown, ArrowUp, BookmarkCheck, RotateCcw } from 'lucide-react';
import {
  createDefaultShaders,
  DitherColorDepth,
  DitherPattern,
  MetallicTintPreset,
  PixelateStyle,
  PosterizePaletteMode,
  ShaderModuleKey,
  SlideShaderStack,
} from '../types/studio';

interface Editor3DShaderPanelProps {
  enabled: boolean;
  shaders: SlideShaderStack;
  textureCount: number;
  savedNotice: boolean;
  onToggleEnabled: (v: boolean) => void;
  onChangeShaders: (next: SlideShaderStack) => void;
  onSaveSessionPreset: () => void;
  onResetSessionPreset: () => void;
}

const SHADER_LABELS: Record<ShaderModuleKey, string> = {
  pixelate: 'Procedural pixelation',
  metallic: 'Metallic shader',
  posterize: 'Posterization (cel)',
  dither: 'Dithering / halftone',
};

const ToggleSwitch: React.FC<{
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
}> = ({ checked, onChange, label }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    onClick={() => onChange(!checked)}
    className={`w-9 h-5 rounded-none transition-colors p-0.5 cursor-pointer shrink-0 ${
      checked ? 'bg-[#F2F2F0]' : 'bg-[#161616]'
    }`}
  >
    <span
      className={`block w-4 h-4 rounded-none bg-white transition-transform ${
        checked ? 'translate-x-4' : 'translate-x-0'
      }`}
    />
  </button>
);

const SliderRow: React.FC<{
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  decimals?: number;
  unit?: string;
  onChange: (v: number) => void;
}> = ({ label, value, min, max, step, decimals = 2, unit = '', onChange }) => (
  <div className="space-y-1">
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

export const Editor3DShaderPanel: React.FC<Editor3DShaderPanelProps> = ({
  enabled,
  shaders,
  textureCount,
  savedNotice,
  onToggleEnabled,
  onChangeShaders,
  onSaveSessionPreset,
  onResetSessionPreset,
}) => {
  const updateShaders = (patch: Partial<SlideShaderStack>) => {
    onChangeShaders({ ...shaders, ...patch });
  };

  const moveStage = (idx: number, dir: -1 | 1) => {
    const nextIdx = idx + dir;
    if (nextIdx < 0 || nextIdx >= shaders.order.length) return;
    const nextOrder = [...shaders.order];
    const [item] = nextOrder.splice(idx, 1);
    nextOrder.splice(nextIdx, 0, item);
    updateShaders({ order: nextOrder });
  };

  const applyQuickPreset = (
    preset:
      | 'pixel_led'
      | 'voronoi_metal'
      | 'chrome'
      | 'gold'
      | 'poster'
      | 'dither1bit'
      | 'none'
  ) => {
    if (preset === 'none') {
      onToggleEnabled(false);
      onChangeShaders(createDefaultShaders());
      return;
    }

    onToggleEnabled(true);
    if (preset === 'pixel_led') {
      onChangeShaders(
        createDefaultShaders({
          order: ['pixelate', 'posterize', 'dither', 'metallic'],
          pixelate: {
            enabled: true,
            resolution: 96,
            style: 'clean',
            gridStrength: 0.16,
            jitter: 0.05,
            intensity: 1,
            outlineStrength: 0.35,
          },
          posterize: { enabled: true, levels: 8, edgeSoftness: 0.05, saturation: 1.15 },
        })
      );
    } else if (preset === 'voronoi_metal') {
      onChangeShaders(
        createDefaultShaders({
          order: ['pixelate', 'metallic', 'posterize', 'dither'],
          pixelate: {
            enabled: true,
            resolution: 80,
            style: 'voronoi',
            gridStrength: 0.52,
            jitter: 0.14,
            intensity: 1,
          },
          metallic: {
            enabled: true,
            tintPreset: 'iridescent',
            intensity: 0.72,
            metalness: 0.88,
            roughness: 0.22,
          },
        })
      );
    } else if (preset === 'chrome') {
      onChangeShaders(
        createDefaultShaders({
          metallic: {
            enabled: true,
            tintPreset: 'chrome',
            intensity: 0.9,
            metalness: 0.94,
            roughness: 0.16,
            envIntensity: 1.5,
          },
        })
      );
    } else if (preset === 'gold') {
      onChangeShaders(
        createDefaultShaders({
          metallic: {
            enabled: true,
            tintPreset: 'gold',
            intensity: 0.92,
            metalness: 0.95,
            roughness: 0.2,
            envIntensity: 1.55,
          },
        })
      );
    } else if (preset === 'poster') {
      onChangeShaders(
        createDefaultShaders({
          order: ['posterize', 'dither', 'pixelate', 'metallic'],
          posterize: {
            enabled: true,
            levels: 4,
            edgeSoftness: 0.06,
            saturation: 1.3,
            paletteMode: 'tricolor',
            shadowColor: '#0f172a',
            midColor: '#f59e0b',
            highlightColor: '#fef3c7',
          },
        })
      );
    } else {
      onChangeShaders(
        createDefaultShaders({
          order: ['pixelate', 'dither', 'posterize', 'metallic'],
          pixelate: {
            enabled: true,
            resolution: 112,
            style: 'clean',
            gridStrength: 0,
            jitter: 0,
            intensity: 1,
          },
          dither: {
            enabled: true,
            pattern: 'bayer4',
            pixelScale: 2,
            colorDepth: '1bit',
            intensity: 0.95,
            darkColor: '#090d14',
            lightColor: '#f8fafc',
          },
        })
      );
    }
  };

  return (
    <div className="space-y-4">
      {/* Session Master Card */}
      <div className="rounded-none border border-white/28 bg-[#0F0F0F] p-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-xs font-semibold text-white">Session preset</p>
            <p className="text-[11px] text-[#8A8A85]">
              {enabled
                ? `Live preview on ${textureCount} textures`
                : 'Off (original textures)'}
            </p>
          </div>
          <ToggleSwitch
            checked={enabled}
            label="Enable session effects on all textures"
            onChange={onToggleEnabled}
          />
        </div>

        <div className="grid grid-cols-2 gap-1.5 pt-1">
          <button
            type="button"
            onClick={onSaveSessionPreset}
            className="py-1.5 px-2 rounded-none border border-[#F2F2F0]/40 bg-[#F2F2F0]/10 hover:bg-[#F2F2F0]/20 text-[11px] font-medium text-[#FFFFFF] flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <BookmarkCheck className="w-3.5 h-3.5" />
            <span>{savedNotice ? 'Preset saved!' : 'Save for session'}</span>
          </button>
          <button
            type="button"
            onClick={onResetSessionPreset}
            className="py-1.5 px-2 rounded-none border border-white/28 bg-[#0F0F0F] hover:bg-[#161616] text-[11px] font-medium text-[#C9C9C4] hover:text-white flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset</span>
          </button>
        </div>
      </div>

      {/* Quick Shader Presets */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-[#F2F2F0]">Quick presets</span>
          <button
            type="button"
            onClick={() => applyQuickPreset('none')}
            className="text-[11px] text-[#8A8A85] hover:text-[#F2F2F0] cursor-pointer"
          >
            Disable all
          </button>
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          {(
            [
              { id: 'pixel_led', label: 'Pixel Art' },
              { id: 'voronoi_metal', label: 'Voronoi Metal' },
              { id: 'chrome', label: 'Chrome' },
              { id: 'gold', label: 'Gold' },
              { id: 'poster', label: 'Poster Pop' },
              { id: 'dither1bit', label: '1-Bit Dither' },
            ] as const
          ).map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => applyQuickPreset(p.id)}
              className="py-1.5 px-2 rounded-none border border-white/28 bg-[#0F0F0F] hover:bg-[#161616] hover:border-[#F2F2F0]/50 text-[11px] text-[#C9C9C4] cursor-pointer whitespace-nowrap"
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      {/* Ordered Shader Stages */}
      <div className="space-y-3">
        {shaders.order.map((moduleKey, orderIdx) => {
          const maxOrderIdx = shaders.order.length - 1;

          if (moduleKey === 'pixelate') {
            const px = shaders.pixelate;
            return (
              <div
                key="pixelate"
                className={`rounded-none border p-3.5 space-y-3 transition-colors ${
                  px.enabled ? 'bg-[#161616] border-[#F2F2F0]/40' : 'bg-[#0F0F0F] border-white/28'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-mono-nums text-[#8A8A85]">{orderIdx + 1}.</span>
                    <span className="text-xs font-semibold text-white">{SHADER_LABELS.pixelate}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      title="Move effect up"
                      disabled={orderIdx === 0}
                      onClick={() => moveStage(orderIdx, -1)}
                      className="p-1 rounded-none hover:bg-white/10 text-[#8A8A85] hover:text-white disabled:opacity-25 cursor-pointer"
                    >
                      <ArrowUp className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      title="Move effect down"
                      disabled={orderIdx === maxOrderIdx}
                      onClick={() => moveStage(orderIdx, 1)}
                      className="p-1 rounded-none hover:bg-white/10 text-[#8A8A85] hover:text-white disabled:opacity-25 cursor-pointer"
                    >
                      <ArrowDown className="w-3 h-3" />
                    </button>
                    <ToggleSwitch
                      checked={px.enabled}
                      label="Enable pixelation"
                      onChange={(v) => {
                        if (v && !enabled) onToggleEnabled(true);
                        updateShaders({ pixelate: { ...px, enabled: v } });
                      }}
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
                            onClick={() => updateShaders({ pixelate: { ...px, style: ps.id } })}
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
                      max={256}
                      step={4}
                      decimals={0}
                      unit="px"
                      onChange={(v) => updateShaders({ pixelate: { ...px, resolution: v } })}
                    />

                    {px.style !== 'voronoi' && (
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs text-[#C9C9C4]">Alpha outline (PNG)</span>
                          <div className="flex items-center gap-2">
                            <input
                              type="color"
                              value={px.outlineColor}
                              onChange={(e) =>
                                updateShaders({
                                  pixelate: { ...px, outlineColor: e.target.value },
                                })
                              }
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
                      onChange={(v) => updateShaders({ pixelate: { ...px, gridStrength: v } })}
                    />
                    <SliderRow
                      label="Tone variation per cell"
                      value={px.jitter}
                      min={0}
                      max={0.5}
                      step={0.02}
                      onChange={(v) => updateShaders({ pixelate: { ...px, jitter: v } })}
                    />
                    <SliderRow
                      label="Style strength"
                      value={px.intensity}
                      min={0}
                      max={1}
                      step={0.02}
                      onChange={(v) => updateShaders({ pixelate: { ...px, intensity: v } })}
                    />
                  </div>
                )}
              </div>
            );
          }

          if (moduleKey === 'metallic') {
            const m = shaders.metallic;
            return (
              <div
                key="metallic"
                className={`rounded-none border p-3.5 space-y-3 transition-colors ${
                  m.enabled ? 'bg-[#161616] border-[#F2F2F0]/40' : 'bg-[#0F0F0F] border-white/28'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-mono-nums text-[#8A8A85]">{orderIdx + 1}.</span>
                    <span className="text-xs font-semibold text-white">{SHADER_LABELS.metallic}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      title="Move effect up"
                      disabled={orderIdx === 0}
                      onClick={() => moveStage(orderIdx, -1)}
                      className="p-1 rounded-none hover:bg-white/10 text-[#8A8A85] hover:text-white disabled:opacity-25 cursor-pointer"
                    >
                      <ArrowUp className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      title="Move effect down"
                      disabled={orderIdx === maxOrderIdx}
                      onClick={() => moveStage(orderIdx, 1)}
                      className="p-1 rounded-none hover:bg-white/10 text-[#8A8A85] hover:text-white disabled:opacity-25 cursor-pointer"
                    >
                      <ArrowDown className="w-3 h-3" />
                    </button>
                    <ToggleSwitch
                      checked={m.enabled}
                      label="Enable metallic shader"
                      onChange={(v) => {
                        if (v && !enabled) onToggleEnabled(true);
                        updateShaders({ metallic: { ...m, enabled: v } });
                      }}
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
                              updateShaders({ metallic: { ...m, customTint: e.target.value } })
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
                              updateShaders({ metallic: { ...m, tintPreset: tp.id } })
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
                      onChange={(v) => updateShaders({ metallic: { ...m, intensity: v } })}
                    />
                    <SliderRow
                      label="Metalness"
                      value={m.metalness}
                      min={0}
                      max={1}
                      step={0.02}
                      onChange={(v) => updateShaders({ metallic: { ...m, metalness: v } })}
                    />
                    <SliderRow
                      label="Roughness"
                      value={m.roughness}
                      min={0.04}
                      max={1}
                      step={0.02}
                      onChange={(v) => updateShaders({ metallic: { ...m, roughness: v } })}
                    />
                    <SliderRow
                      label="Environment reflection"
                      value={m.envIntensity}
                      min={0.2}
                      max={2.4}
                      step={0.05}
                      onChange={(v) => updateShaders({ metallic: { ...m, envIntensity: v } })}
                    />
                    <SliderRow
                      label="Fresnel glow"
                      value={m.fresnel}
                      min={0}
                      max={1.5}
                      step={0.05}
                      onChange={(v) => updateShaders({ metallic: { ...m, fresnel: v } })}
                    />
                    <SliderRow
                      label="Light angle"
                      value={m.lightAngle}
                      min={0}
                      max={360}
                      step={5}
                      decimals={0}
                      unit="°"
                      onChange={(v) => updateShaders({ metallic: { ...m, lightAngle: v } })}
                    />
                  </div>
                )}
              </div>
            );
          }

          if (moduleKey === 'posterize') {
            const p = shaders.posterize;
            return (
              <div
                key="posterize"
                className={`rounded-none border p-3.5 space-y-3 transition-colors ${
                  p.enabled ? 'bg-[#161616] border-[#F2F2F0]/40' : 'bg-[#0F0F0F] border-white/28'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-mono-nums text-[#8A8A85]">{orderIdx + 1}.</span>
                    <span className="text-xs font-semibold text-white">{SHADER_LABELS.posterize}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      title="Move effect up"
                      disabled={orderIdx === 0}
                      onClick={() => moveStage(orderIdx, -1)}
                      className="p-1 rounded-none hover:bg-white/10 text-[#8A8A85] hover:text-white disabled:opacity-25 cursor-pointer"
                    >
                      <ArrowUp className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      title="Move effect down"
                      disabled={orderIdx === maxOrderIdx}
                      onClick={() => moveStage(orderIdx, 1)}
                      className="p-1 rounded-none hover:bg-white/10 text-[#8A8A85] hover:text-white disabled:opacity-25 cursor-pointer"
                    >
                      <ArrowDown className="w-3 h-3" />
                    </button>
                    <ToggleSwitch
                      checked={p.enabled}
                      label="Enable posterization"
                      onChange={(v) => {
                        if (v && !enabled) onToggleEnabled(true);
                        updateShaders({ posterize: { ...p, enabled: v } });
                      }}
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
                      onChange={(v) => updateShaders({ posterize: { ...p, levels: v } })}
                    />
                    <SliderRow
                      label="Edge softness"
                      value={p.edgeSoftness}
                      min={0}
                      max={0.48}
                      step={0.02}
                      onChange={(v) => updateShaders({ posterize: { ...p, edgeSoftness: v } })}
                    />
                    <SliderRow
                      label="Saturation"
                      value={p.saturation}
                      min={0}
                      max={2}
                      step={0.05}
                      onChange={(v) => updateShaders({ posterize: { ...p, saturation: v } })}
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
                              updateShaders({ posterize: { ...p, paletteMode: pm.id } })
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
          const d = shaders.dither;
          return (
            <div
              key="dither"
              className={`rounded-none border p-3.5 space-y-3 transition-colors ${
                d.enabled ? 'bg-[#161616] border-[#F2F2F0]/40' : 'bg-[#0F0F0F] border-white/28'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-mono-nums text-[#8A8A85]">{orderIdx + 1}.</span>
                  <span className="text-xs font-semibold text-white">{SHADER_LABELS.dither}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    title="Move effect up"
                    disabled={orderIdx === 0}
                    onClick={() => moveStage(orderIdx, -1)}
                    className="p-1 rounded-none hover:bg-white/10 text-[#8A8A85] hover:text-white disabled:opacity-25 cursor-pointer"
                  >
                    <ArrowUp className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    title="Move effect down"
                    disabled={orderIdx === maxOrderIdx}
                    onClick={() => moveStage(orderIdx, 1)}
                    className="p-1 rounded-none hover:bg-white/10 text-[#8A8A85] hover:text-white disabled:opacity-25 cursor-pointer"
                  >
                    <ArrowDown className="w-3 h-3" />
                  </button>
                  <ToggleSwitch
                    checked={d.enabled}
                    label="Enable dithering"
                    onChange={(v) => {
                      if (v && !enabled) onToggleEnabled(true);
                      updateShaders({ dither: { ...d, enabled: v } });
                    }}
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
                          onClick={() => updateShaders({ dither: { ...d, pattern: dp.id } })}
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
                          onClick={() => updateShaders({ dither: { ...d, colorDepth: cd.id } })}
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
                            updateShaders({ dither: { ...d, darkColor: e.target.value } })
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
                            updateShaders({ dither: { ...d, lightColor: e.target.value } })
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
                    onChange={(v) => updateShaders({ dither: { ...d, pixelScale: v } })}
                  />
                  <SliderRow
                    label="Blend strength"
                    value={d.intensity}
                    min={0}
                    max={1}
                    step={0.02}
                    onChange={(v) => updateShaders({ dither: { ...d, intensity: v } })}
                  />
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
