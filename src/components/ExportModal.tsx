import React, { useEffect, useRef, useState } from 'react';
import {
  Box,
  Download,
  Film,
  Image as ImageIcon,
  Loader2,
  X,
} from 'lucide-react';
import { SpinViewportHandle } from './SpinViewport';
import { ASPECT_RATIOS, BACKGROUND_PRESETS, ProjectSettings, Slide } from '../types/studio';
import { ExportFormat, ExportProgress, ExportResult, runSpinExport } from '../utils/exporter';
import {
  Export3DFormat,
  Export3DResult,
  Export3DTextureMode,
  run3DExport,
} from '../utils/export3d';

interface ExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  viewportRef: React.RefObject<SpinViewportHandle | null>;
  slides: Slide[];
  activeSlideIndex: number;
  project: ProjectSettings;
}

type ExportCategory = 'media' | '3d';

const FORMAT_3D_CARDS: Array<{
  id: Export3DFormat;
  label: string;
  tag: string;
  desc: string;
}> = [
  { id: 'glb', label: 'GLB (binary)', tag: 'PBR + Spin', desc: 'Texture and animation in one file' },
  { id: 'gltf', label: 'GLTF (JSON)', tag: 'Web / Engine', desc: 'Open format for Three.js, Godot and Blender' },
  { id: 'obj', label: 'OBJ + MTL', tag: 'Universal', desc: 'Wavefront mesh with MTL file and PNG texture' },
  { id: 'stl', label: 'STL (mesh)', tag: '3D printing', desc: 'Solid geometry for Cura, Prusa and CAD' },
  { id: 'usdz', label: 'USDZ (AR)', tag: 'Apple iOS', desc: 'Native augmented reality (Quick Look)' },
  { id: 'ply', label: 'PLY (colors)', tag: 'Vertices', desc: 'Dense mesh with baked vertex colors' },
];

export const ExportModal: React.FC<ExportModalProps> = ({
  isOpen,
  onClose,
  viewportRef,
  slides,
  activeSlideIndex,
  project,
}) => {
  const [category, setCategory] = useState<ExportCategory>('media');

  // Video / GIF state
  const [format, setFormat] = useState<ExportFormat>('gif');
  const [fps, setFps] = useState<number>(24);
  const [maxDimension, setMaxDimension] = useState<number>(720);
  const [scope, setScope] = useState<'all' | 'current'>('all');

  // 3D Model state
  const [format3D, setFormat3D] = useState<Export3DFormat>('glb');
  const [scope3D, setScope3D] = useState<'current' | 'all'>('current');
  const [textureMode, setTextureMode] = useState<Export3DTextureMode>('baked');
  const [scaleFactor, setScaleFactor] = useState<number>(1);
  const [includeAnimation, setIncludeAnimation] = useState<boolean>(true);
  const [stlBinary, setStlBinary] = useState<boolean>(true);

  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState<ExportProgress | null>(null);
  const [result, setResult] = useState<ExportResult | null>(null);
  const [result3D, setResult3D] = useState<Export3DResult | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      if (result?.url) URL.revokeObjectURL(result.url);
    };
  }, [result]);

  useEffect(() => {
    return () => {
      if (result3D?.url) URL.revokeObjectURL(result3D.url);
      result3D?.companions?.forEach((c) => URL.revokeObjectURL(c.url));
    };
  }, [result3D]);

  if (!isOpen) return null;

  const activeSlide = slides[Math.min(activeSlideIndex, Math.max(0, slides.length - 1))];
  const totalSec =
    scope === 'current' && activeSlide
      ? activeSlide.motion.duration
      : slides.reduce((acc, s) => acc + s.motion.duration, 0);
  const estimatedFrames = Math.max(2, Math.round(totalSec * fps));

  const bgInfo = BACKGROUND_PRESETS.find((b) => b.id === project.background);
  const isTransparentWarning = category === 'media' && format === 'mp4' && project.background === 'transparent';

  const supportsAnim3D = format3D === 'glb' || format3D === 'gltf' || format3D === 'usdz';
  const supportsTexture3D = format3D !== 'stl';

  const handleStartMediaExport = async () => {
    const vp = viewportRef.current;
    if (!vp) return;

    if (result?.url) {
      URL.revokeObjectURL(result.url);
      setResult(null);
    }
    setErrorMsg(null);
    setExporting(true);
    setProgress({ phase: 'Preparing render', currentFrame: 0, totalFrames: estimatedFrames, percent: 0 });

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const res = await runSpinExport(
        vp,
        slides,
        activeSlideIndex,
        project,
        { format, fps, maxDimension, scope },
        (p) => setProgress(p),
        controller.signal
      );
      setResult(res);
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') {
        setErrorMsg(err instanceof Error ? err.message : 'Could not export file.');
      }
    } finally {
      setExporting(false);
      abortRef.current = null;
    }
  };

  const handleStart3DExport = async () => {
    if (result3D?.url) {
      URL.revokeObjectURL(result3D.url);
      result3D.companions?.forEach((c) => URL.revokeObjectURL(c.url));
      setResult3D(null);
    }
    setErrorMsg(null);
    setExporting(true);
    setProgress({
      phase: `Building mesh ${format3D.toUpperCase()}`,
      currentFrame: 1,
      totalFrames: 1,
      percent: 65,
    });

    try {
      await new Promise((r) => setTimeout(r, 20));
      const res = await run3DExport(slides, activeSlideIndex, {
        format: format3D,
        scope: scope3D,
        textureMode,
        includeAnimation: supportsAnim3D && includeAnimation,
        scaleFactor,
        stlBinary,
      });
      setResult3D(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not generate 3D model.');
    } finally {
      setExporting(false);
      setProgress(null);
    }
  };

  const handleCancel = () => {
    abortRef.current?.abort();
  };

  const handleClose = () => {
    if (exporting) handleCancel();
    onClose();
  };

  const formatBytesLabel = (bytes: number) => {
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
    return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
      <div className="w-full max-w-xl rounded-none bg-[#0F0F0F] border border-white/28 shadow-none overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="px-5 py-4 border-b border-white/28 flex items-center justify-between gap-4 shrink-0">
          <div>
            <h2 className="text-base font-semibold text-white">Export project</h2>
            <p className="text-xs text-[#8A8A85] mt-0.5 font-mono-nums">
              {category === 'media'
                ? `${ASPECT_RATIOS[project.aspectRatio].label} · Background · ${bgInfo?.label ?? 'Custom'}`
                : `${scope3D === 'current' ? `Slide · ${activeSlide?.title ?? ''}` : `${slides.length} slides in scene`} · 3D mesh`}
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close export window"
            className="p-1.5 rounded-none hover:bg-white/10 text-[#8A8A85] hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Category Switcher (Vídeo / GIF vs Modelo 3D) */}
        <div className="px-5 pt-4 shrink-0">
          <div className="grid grid-cols-2 gap-1 p-1 rounded-none bg-[#0A0A0A] border border-white/28">
            <button
              type="button"
              disabled={exporting}
              onClick={() => {
                setCategory('media');
                setErrorMsg(null);
              }}
              className={`py-2 px-3 rounded-none text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap ${
                category === 'media'
                  ? 'bg-[#161616] text-white'
                  : 'text-[#8A8A85] hover:text-white'
              }`}
            >
              <Film className="w-3.5 h-3.5 text-[#F2F2F0]" />
              <span>Video / animated GIF</span>
            </button>
            <button
              type="button"
              disabled={exporting}
              onClick={() => {
                setCategory('3d');
                setErrorMsg(null);
              }}
              className={`py-2 px-3 rounded-none text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap ${
                category === '3d'
                  ? 'bg-[#161616] text-white'
                  : 'text-[#8A8A85] hover:text-white'
              }`}
            >
              <Box className="w-3.5 h-3.5 text-[#F2F2F0]" />
              <span>3D model (GLB · OBJ · STL · USDZ)</span>
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="p-5 space-y-5 overflow-y-auto studio-scroll">
          {category === 'media' ? (
            <>
              {/* Video / GIF Format selector */}
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={exporting}
                  onClick={() => {
                    setFormat('gif');
                    if (fps > 30) setFps(24);
                  }}
                  className={`p-3 rounded-none border text-left transition-colors cursor-pointer ${
                    format === 'gif'
                      ? 'bg-[#161616] border-[#F2F2F0] text-white'
                      : 'bg-[#0F0F0F] border-white/28 text-[#8A8A85] hover:text-white'
                  }`}
                >
                  <div className="flex items-center gap-2 text-xs font-semibold">
                    <ImageIcon className="w-4 h-4 text-[#F2F2F0]" />
                    <span>Animated GIF</span>
                  </div>
                  <p className="text-[11px] text-[#8A8A85] mt-1">
                    Supports transparency or chroma key
                  </p>
                </button>

                <button
                  type="button"
                  disabled={exporting}
                  onClick={() => {
                    setFormat('mp4');
                    if (fps < 30) setFps(30);
                  }}
                  className={`p-3 rounded-none border text-left transition-colors cursor-pointer ${
                    format === 'mp4'
                      ? 'bg-[#161616] border-[#F2F2F0] text-white'
                      : 'bg-[#0F0F0F] border-white/28 text-[#8A8A85] hover:text-white'
                  }`}
                >
                  <div className="flex items-center gap-2 text-xs font-semibold">
                    <Film className="w-4 h-4 text-[#F2F2F0]" />
                    <span>MP4 video (H.264)</span>
                  </div>
                  <p className="text-[11px] text-[#8A8A85] mt-1">
                    High-quality 60 fps video for chroma key editing
                  </p>
                </button>
              </div>

              {isTransparentWarning && (
                <div className="rounded-none border border-[#F2F2F0] bg-[#F2F2F0] px-3.5 py-2.5 text-xs text-[#F2F2F0]">
                  This MP4 export has no alpha channel. To remove the background in a video editor, choose{' '}
                  <strong>Green screen</strong> or <strong>Blue screen</strong>, or export as <strong>GIF</strong>.
                </div>
              )}

              {/* Resolution, FPS, Scope */}
              <div className="grid grid-cols-3 gap-3">
                <div className="space-y-1.5">
                  <span className="text-xs text-[#C9C9C4] block">Resolution</span>
                  <select
                    disabled={exporting}
                    value={maxDimension}
                    onChange={(e) => setMaxDimension(Number(e.target.value))}
                    className="w-full rounded-none bg-[#0A0A0A] border border-white/28 px-2.5 py-2 text-xs text-white focus:outline-none focus:border-[#F2F2F0]"
                  >
                    <option value={480}>480px (fast)</option>
                    <option value={720}>720px (HD)</option>
                    <option value={1080}>1080px (Full HD)</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <span className="text-xs text-[#C9C9C4] block">Frame rate (FPS)</span>
                  <select
                    disabled={exporting}
                    value={fps}
                    onChange={(e) => setFps(Number(e.target.value))}
                    className="w-full rounded-none bg-[#0A0A0A] border border-white/28 px-2.5 py-2 text-xs text-white focus:outline-none focus:border-[#F2F2F0]"
                  >
                    <option value={15}>15 fps</option>
                    <option value={24}>24 fps</option>
                    <option value={30}>30 fps</option>
                    {format === 'mp4' && <option value={60}>60 fps</option>}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <span className="text-xs text-[#C9C9C4] block">Scope</span>
                  <select
                    disabled={exporting}
                    value={scope}
                    onChange={(e) => setScope(e.target.value as 'all' | 'current')}
                    className="w-full rounded-none bg-[#0A0A0A] border border-white/28 px-2.5 py-2 text-xs text-white focus:outline-none focus:border-[#F2F2F0]"
                  >
                    <option value="all">Project ({slides.length} slides)</option>
                    <option value="current">Current slide</option>
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-between text-xs text-[#8A8A85] font-mono-nums border-t border-white/28 pt-3">
                <span>Total duration {totalSec.toFixed(1)}s</span>
                <span>{estimatedFrames} frames</span>
              </div>
            </>
          ) : (
            <>
              {/* 6 3D Export Modes Grid */}
              <div className="space-y-2">
                <span className="text-xs font-medium text-[#F2F2F0] block">3D model format</span>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {FORMAT_3D_CARDS.map((card) => {
                    const active = format3D === card.id;
                    return (
                      <button
                        key={card.id}
                        type="button"
                        disabled={exporting}
                        onClick={() => {
                          setFormat3D(card.id);
                          if (card.id === 'stl' && scaleFactor === 1) {
                            setScaleFactor(100);
                          } else if (card.id !== 'stl' && scaleFactor === 100) {
                            setScaleFactor(1);
                          }
                        }}
                        className={`p-2.5 rounded-none border text-left transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#161616] border-[#F2F2F0] text-white'
                            : 'bg-[#0F0F0F] border-white/28 text-[#8A8A85] hover:text-white'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-xs font-semibold text-white">{card.label}</span>
                          <span className="text-[10px] font-mono-nums text-[#F2F2F0]">{card.tag}</span>
                        </div>
                        <p className="text-[11px] text-[#8A8A85] mt-1 leading-snug">{card.desc}</p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 3D Export Parameters */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <div className="space-y-1.5">
                  <span className="text-xs text-[#C9C9C4] block">3D scope</span>
                  <select
                    disabled={exporting}
                    value={scope3D}
                    onChange={(e) => setScope3D(e.target.value as 'current' | 'all')}
                    className="w-full rounded-none bg-[#0A0A0A] border border-white/28 px-2.5 py-2 text-xs text-white focus:outline-none focus:border-[#F2F2F0]"
                  >
                    <option value="current">Current slide</option>
                    <option value="all">All ({slides.length} in scene)</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <span className="text-xs text-[#C9C9C4] block">Physical scale</span>
                  <select
                    disabled={exporting}
                    value={scaleFactor}
                    onChange={(e) => setScaleFactor(Number(e.target.value))}
                    className="w-full rounded-none bg-[#0A0A0A] border border-white/28 px-2.5 py-2 text-xs text-white focus:outline-none focus:border-[#F2F2F0]"
                  >
                    <option value={1}>1× (default / m)</option>
                    <option value={10}>10× (centimeters)</option>
                    <option value={100}>100× (millimeters / print)</option>
                  </select>
                </div>

                {supportsTexture3D ? (
                  <div className="space-y-1.5 col-span-2 sm:col-span-1">
                    <span className="text-xs text-[#C9C9C4] block">Texture & shaders</span>
                    <select
                      disabled={exporting}
                      value={textureMode}
                      onChange={(e) => setTextureMode(e.target.value as Export3DTextureMode)}
                      className="w-full rounded-none bg-[#0A0A0A] border border-white/28 px-2.5 py-2 text-xs text-white focus:outline-none focus:border-[#F2F2F0]"
                    >
                      <option value="baked">Bake shaders</option>
                      <option value="clean">Original texture + PBR</option>
                    </select>
                  </div>
                ) : (
                  <div className="space-y-1.5 col-span-2 sm:col-span-1">
                    <span className="text-xs text-[#C9C9C4] block">STL encoding</span>
                    <select
                      disabled={exporting}
                      value={stlBinary ? 'bin' : 'ascii'}
                      onChange={(e) => setStlBinary(e.target.value === 'bin')}
                      className="w-full rounded-none bg-[#0A0A0A] border border-white/28 px-2.5 py-2 text-xs text-white focus:outline-none focus:border-[#F2F2F0]"
                    >
                      <option value="bin">Binary (compact)</option>
                      <option value="ascii">ASCII (text)</option>
                    </select>
                  </div>
                )}
              </div>

              {supportsAnim3D && (
                <label className="flex items-center justify-between rounded-none bg-[#0A0A0A] border border-white/28 px-3.5 py-2.5 cursor-pointer">
                  <div>
                    <span className="text-xs font-medium text-white block">
                      Include spin animation (keyframes)
                    </span>
                    <span className="text-[11px] text-[#8A8A85]">
                      Records the rotation, tilt and float settings from the Motion tab
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={includeAnimation}
                    onChange={(e) => setIncludeAnimation(e.target.checked)}
                    className="w-4 h-4 accent-[#F2F2F0] cursor-pointer"
                  />
                </label>
              )}

              {format3D === 'stl' &&
                activeSlide &&
                (activeSlide.depth.mode === 'alpha_cards' || activeSlide.depth.mode === 'crossed_planes') && (
                  <div className="rounded-none border border-[#F2F2F0] bg-[#F2F2F0] px-3.5 py-2.5 text-xs text-[#F2F2F0]">
                    For solid STL prints, use <strong>3D cutout</strong>,{' '}
                    <strong>Sculpted relief</strong> or <strong>Card / slab</strong>.
                  </div>
                )}
            </>
          )}

          {/* Progress bar */}
          {exporting && progress && (
            <div className="space-y-2 rounded-none bg-[#0A0A0A] border border-white/28 p-3.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-white flex items-center gap-2">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#F2F2F0]" />
                  {progress.phase}
                </span>
                <span className="font-mono-nums text-[#F2F2F0]">{progress.percent}%</span>
              </div>
              <div className="w-full h-1.5 bg-white/10 rounded-none overflow-hidden">
                <div
                  className="h-full bg-[#F2F2F0] transition-all duration-150"
                  style={{ width: `${progress.percent}%` }}
                />
              </div>
              {category === 'media' && (
                <p className="text-[11px] font-mono-nums text-[#8A8A85]">
                  Frame {progress.currentFrame} of {progress.totalFrames}
                </p>
              )}
            </div>
          )}

          {errorMsg && (
            <div className="rounded-none border border-white/30 bg-white/30 px-3.5 py-2.5 text-xs text-white">
              {errorMsg}
            </div>
          )}

          {/* Exported Media Preview & Download */}
          {category === 'media' && result && !exporting && (
            <div className="rounded-none border border-white/28 bg-[#0A0A0A] p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-white">
                  File ready ({formatBytesLabel(result.blob.size)})
                </span>
                <a
                  href={result.url}
                  download={result.filename}
                  className="px-3.5 py-1.5 rounded-none bg-[#F2F2F0] hover:bg-[#FFFFFF] text-[#0A0A0A] text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download {result.filename.split('.').pop()?.toUpperCase()}</span>
                </a>
              </div>
              {result.note && <p className="text-[11px] text-[#8A8A85]">{result.note}</p>}
              <div className="max-h-48 overflow-hidden rounded-none border border-white/28 checkerboard-bg flex items-center justify-center">
                {result.mimeType === 'image/gif' ? (
                  <img
                    src={result.url}
                    alt="Exported GIF preview"
                    className="max-h-48 object-contain"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <video
                    src={result.url}
                    controls
                    loop
                    autoPlay
                    muted
                    className="max-h-48 object-contain"
                  />
                )}
              </div>
            </div>
          )}

          {/* Exported 3D Result & Download */}
          {category === '3d' && result3D && !exporting && (
            <div className="rounded-none border border-white/28 bg-[#0A0A0A] p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div>
                  <span className="text-xs font-medium text-white block">
                    3D model ready ({formatBytesLabel(result3D.blob.size)})
                  </span>
                  <span className="text-[11px] font-mono-nums text-[#8A8A85]">
                    {result3D.vertexCount.toLocaleString('en-US')} vertices ·{' '}
                    {result3D.triangleCount.toLocaleString('en-US')} triangles
                  </span>
                </div>
                <a
                  href={result3D.url}
                  download={result3D.filename}
                  className="px-3.5 py-1.5 rounded-none bg-[#F2F2F0] hover:bg-[#FFFFFF] text-[#0A0A0A] text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download .{result3D.filename.split('.').pop()?.toUpperCase()}</span>
                </a>
              </div>

              {result3D.companions && result3D.companions.length > 0 && (
                <div className="flex items-center gap-2 flex-wrap pt-1">
                  {result3D.companions.map((comp) => (
                    <a
                      key={comp.filename}
                      href={comp.url}
                      download={comp.filename}
                      className="px-3 py-1.5 rounded-none border border-white/28 bg-[#0F0F0F] hover:bg-[#161616] text-xs text-[#F2F2F0] flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <Download className="w-3 h-3 text-[#F2F2F0]" />
                      <span>{comp.label}</span>
                    </a>
                  ))}
                </div>
              )}

              {result3D.note && <p className="text-[11px] text-[#8A8A85]">{result3D.note}</p>}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-white/28 bg-[#0F0F0F] flex items-center justify-end gap-2.5 shrink-0">
          {exporting ? (
            <button
              type="button"
              onClick={handleCancel}
              className="px-4 py-2 rounded-none border border-white/28 text-xs font-medium text-white hover:bg-white/8 cursor-pointer"
            >
              Cancel export
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={handleClose}
                className="px-4 py-2 rounded-none border border-white/28 text-xs font-medium text-[#C9C9C4] hover:text-white hover:bg-white/6 cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                onClick={category === 'media' ? handleStartMediaExport : handleStart3DExport}
                className="px-4 py-2 rounded-none bg-[#F2F2F0] hover:bg-[#FFFFFF] text-[#0A0A0A] text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                {category === 'media'
                  ? `Render and export ${format.toUpperCase()}`
                  : `Generate model ${format3D.toUpperCase()}`}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
