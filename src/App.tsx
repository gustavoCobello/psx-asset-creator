import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Eye,
  EyeOff,
  Pause,
  Play,
  Repeat,
  Repeat1,
} from 'lucide-react';
import { VfxMode } from './components/VfxMode';
import { navigate, useRoute } from './utils/navigation';
import { Editor3DMode } from './components/Editor3DMode';
import { ExportModal } from './components/ExportModal';
import { SlideInspector } from './components/SlideInspector';
import { SlideRail } from './components/SlideRail';
import { SpinViewport, SpinViewportHandle } from './components/SpinViewport';
import {
  ASPECT_RATIOS,
  AspectRatioPreset,
  createDefaultDepth,
  createDefaultMotion,
  createDefaultShaders,
  ProjectSettings,
  Slide,
  SlideShaderStack,
} from './types/studio';
import { detectAlphaPivot } from './utils/depthGeometry';
import { createStarterMediaList, loadMediaFile } from './utils/mediaLoader';
import { getTotalProjectDuration } from './utils/motionEngine';

function createInitialSlides(): Slide[] {
  const [vinyl, solar, card] = createStarterMediaList();
  return [
    {
      id: 'slide_1',
      title: vinyl.name,
      media: vinyl,
      depth: createDefaultDepth({
        mode: 'extrude',
        thickness: 0.3,
        bevel: 0.055,
        reliefStrength: 0.1,
        edgeMode: 'metallic',
      }),
      motion: createDefaultMotion({
        type: 'turntable',
        duration: 3.5,
        rotations: 1,
        tiltX: 12,
      }),
      shaders: createDefaultShaders({
        metallic: {
          enabled: true,
          tintPreset: 'chrome',
          intensity: 0.9,
          metalness: 0.94,
          roughness: 0.14,
          fresnel: 0.85,
          envIntensity: 1.5,
        },
      }),
      transition: 'cut',
    },
    {
      id: 'slide_2',
      title: solar.name,
      media: solar,
      depth: createDefaultDepth({
        mode: 'extrude',
        thickness: 0.34,
        bevel: 0.04,
        reliefStrength: 0.08,
        edgeMode: 'solid',
        edgeColor: '#1e1b4b',
      }),
      motion: createDefaultMotion({
        type: 'coin_float',
        duration: 3.5,
        rotations: 1,
        tiltX: 6,
        floatAmplitude: 0.12,
      }),
      shaders: createDefaultShaders({
        order: ['posterize', 'dither', 'metallic'],
        posterize: {
          enabled: true,
          levels: 5,
          edgeSoftness: 0.08,
          saturation: 1.25,
          paletteMode: 'original',
        },
        dither: {
          enabled: true,
          pattern: 'bayer4',
          pixelScale: 2.5,
          colorDepth: '2bit',
          intensity: 0.85,
        },
      }),
      transition: 'scale_pop',
    },
    {
      id: 'slide_3',
      title: card.name,
      media: card,
      depth: createDefaultDepth({
        mode: 'card',
        thickness: 0.24,
        bevel: 0.045,
        reliefStrength: 0.18,
        edgeMode: 'metallic',
        backMode: 'mirror',
      }),
      motion: createDefaultMotion({
        type: 'orbit_tilt',
        duration: 3.5,
        rotations: 1,
        tiltX: 8,
        tiltZ: -6,
      }),
      shaders: createDefaultShaders({
        metallic: {
          enabled: true,
          tintPreset: 'iridescent',
          intensity: 0.88,
          metalness: 0.9,
          roughness: 0.18,
          fresnel: 1.0,
          envIntensity: 1.45,
        },
      }),
      transition: 'spin_whip',
    },
  ];
}

export default function App() {
  const [slides, setSlides] = useState<Slide[]>(() => createInitialSlides());
  const [activeSlideIndex, setActiveSlideIndex] = useState(0);
  const [project, setProject] = useState<ProjectSettings>({
    background: 'studio_dark',
    customBgColor: '#1A1E29',
    aspectRatio: '1:1',
    loopAll: true,
  });

  const [isPlaying, setIsPlaying] = useState(true);
  const [loopSingleSlide, setLoopSingleSlide] = useState(false);
  const [currentTimeSec, setCurrentTimeSec] = useState(0);
  const [zenMode, setZenMode] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const route = useRoute();
  const mode = route.get('mode');
  const appMode = mode === 'editor3d' || mode === 'vfx' ? mode : 'spin';
  const setAppMode = (mode: string) => {
    if (mode !== appMode) navigate({mode, slide:mode==='spin' ? slides[activeSlideIndex]?.id : null});
  };
  const slideId = appMode==='spin' ? route.get('slide') : null;

  const viewportRef = useRef<SpinViewportHandle | null>(null);
  const userInteractedRef = useRef(false);
  const safeActiveIdx = Math.min(activeSlideIndex, Math.max(0, slides.length - 1));
  const activeSlide = slides[safeActiveIdx];
  const totalDuration = useMemo(() => getTotalProjectDuration(slides), [slides]);

  const slideOffsets = useMemo(() => {
    let acc = 0;
    return slides.map((s) => {
      const start = acc;
      acc += Math.max(0.2, s.motion.duration);
      return { start, end: acc, duration: Math.max(0.2, s.motion.duration) };
    });
  }, [slides]);

  useEffect(()=>{
    const index = slides.findIndex(s=>s.id===slideId);
    if (index<0 || index===activeSlideIndex) return;
    setActiveSlideIndex(index);
    setCurrentTimeSec(loopSingleSlide ? 0 : slideOffsets[index].start);
  },[slideId,slideOffsets]);

  const handleSelectSlide = (index: number) => {
    navigate({slide:slides[index]?.id});
    userInteractedRef.current = true;
    setActiveSlideIndex(index);
    const offset = slideOffsets[index]?.start ?? 0;
    setCurrentTimeSec(loopSingleSlide ? 0 : offset);
  };

  const handleAddFiles = async (fileList: FileList | File[]) => {
    userInteractedRef.current = true;
    setUploadError(null);
    const files = Array.from(fileList);
    const added: Slide[] = [];

    for (const file of files) {
      try {
        const media = await loadMediaFile(file);
        added.push({
          id: `slide_${Math.random().toString(36).slice(2, 9)}_${Date.now().toString(36)}`,
          title: media.name,
          media,
          depth: createDefaultDepth({
            mode: media.hasAlpha ? 'extrude' : 'card',
            thickness: 0.28,
            bevel: 0.045,
          }),
          motion: createDefaultMotion(),
          shaders: createDefaultShaders(),
          transition: 'cut',
        });
      } catch (err) {
        setUploadError(err instanceof Error ? err.message : 'Could not load file.');
      }
    }

    if (added.length > 0) {
      const prevLen = slides.length;
      setSlides((prev) => [...prev, ...added]);
      setActiveSlideIndex(prevLen);
      if (!loopSingleSlide) {
        setCurrentTimeSec(totalDuration);
      } else {
        setCurrentTimeSec(0);
      }
    }
  };

  const handleReplaceSlideFile = async (index: number, file: File) => {
    setUploadError(null);
    try {
      const media = await loadMediaFile(file);
      setSlides((prev) =>
        prev.map((s, i) =>
          i === index
            ? {
                ...s,
                title: media.name,
                media,
                depth: {
                  ...s.depth,
                  mode: media.hasAlpha ? 'extrude' : 'card',
                },
              }
            : s
        )
      );
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Could not replace media.');
    }
  };

  const handleDuplicateSlide = (index: number) => {
    const src = slides[index];
    if (!src) return;
    const copy: Slide = {
      ...src,
      id: `slide_${Math.random().toString(36).slice(2, 9)}_${Date.now().toString(36)}`,
      title: `${src.title} (Copy)`,
      depth: { ...src.depth },
      motion: { ...src.motion },
      shaders: {
        order: [...src.shaders.order],
        pixelate: { ...src.shaders.pixelate },
        metallic: { ...src.shaders.metallic },
        posterize: { ...src.shaders.posterize },
        dither: { ...src.shaders.dither },
      },
    };
    const next = [...slides];
    next.splice(index + 1, 0, copy);
    setSlides(next);
    setActiveSlideIndex(index + 1);
  };

  const handleDeleteSlide = (index: number) => {
    if (slides.length <= 1) return;
    setSlides((prev) => prev.filter((_, i) => i !== index));
    if (activeSlideIndex >= index && activeSlideIndex > 0) {
      setActiveSlideIndex(activeSlideIndex - 1);
    }
  };

  const handleMoveSlide = (from: number, to: number) => {
    if (to < 0 || to >= slides.length) return;
    const next = [...slides];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    setSlides(next);
    if (activeSlideIndex === from) setActiveSlideIndex(to);
  };

  const handleUpdateActiveSlide = (patch: Partial<Slide>) => {
    userInteractedRef.current = true;
    setSlides((prev) =>
      prev.map((s, idx) => (idx === safeActiveIdx ? { ...s, ...patch } : s))
    );
  };

  const handleApplyShadersToAll = (shaders: SlideShaderStack) => {
    setSlides((prev) =>
      prev.map((s) => ({
        ...s,
        shaders: {
          order: [...shaders.order],
          pixelate: { ...shaders.pixelate },
          metallic: { ...shaders.metallic },
          posterize: { ...shaders.posterize },
          dither: { ...shaders.dither },
        },
      }))
    );
  };

  const displayTime = loopSingleSlide
    ? currentTimeSec % Math.max(0.2, activeSlide.motion.duration)
    : currentTimeSec % Math.max(0.2, totalDuration);

  const displayTotal = loopSingleSlide ? activeSlide.motion.duration : totalDuration;

  return (
    <div className="tech-app h-screen w-screen p-2 flex flex-col bg-[#0A0A0A] text-[#F2F2F0] overflow-hidden">
      <div className="flex-1 min-h-0 flex flex-col border border-white/45 overflow-hidden">
      {/* ================= CABEÇALHO — MOLDURA TÉCNICA ================= */}
      <header className="h-12 shrink-0 flex items-stretch border-b border-white/45">
        <div className="studio-topbar flex flex-1 min-w-0 items-center justify-between gap-4 px-4">
          <div className="flex items-center gap-4 min-w-0">
            <a href="https://github.com/gustavoCobello" target="_blank" rel="noopener noreferrer"
               title="PSX ASSET CREATOR · Created by Gustavo Cobello · GitHub"
               className="studio-brand flex flex-col justify-center leading-none shrink-0 whitespace-nowrap group">
              <span className="font-display text-[16px] font-bold tracking-[0.12em] text-[#F2F2F0]">PSX ASSET CREATOR</span>
              <span className="mt-1 text-[10px] font-mono-nums tracking-[0.06em] text-[#C9C9C4] group-hover:underline">Created by @gustavoCobello ↗</span>
            </a>
            <span className="hidden 2xl:inline tech-label whitespace-nowrap">
              // SPIN 3D · LOW-POLY · SHADERS
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="flex items-stretch border border-white/45">
              <button
                type="button"
                onClick={() => setAppMode('spin')}
                className={`h-8 px-3 text-[10px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  appMode === 'spin'
                    ? 'bg-[#F2F2F0] text-[#0A0A0A]'
                    : 'text-[#8A8A85] hover:text-[#F2F2F0]'
                }`}
              >
                Spin Studio
              </button>
              <button
                type="button"
                onClick={() => setAppMode('editor3d')}
                className={`h-8 px-3 border-l border-white/45 text-[10px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  appMode === 'editor3d'
                    ? 'bg-[#F2F2F0] text-[#0A0A0A]'
                    : 'text-[#8A8A85] hover:text-[#F2F2F0]'
                }`}
              >
                3D Editor
              </button>
              <button
                type="button"
                onClick={() => setAppMode('vfx')}
                aria-current={appMode === 'vfx' ? 'page' : undefined}
                className={`h-8 px-3 border-l border-white/45 text-[10px] font-semibold cursor-pointer whitespace-nowrap ${
                  appMode === 'vfx' ? 'bg-[#F2F2F0] text-[#0A0A0A]' : 'text-[#8A8A85] hover:text-white'
                }`}
              >
                VFX
              </button>
            </div>

            {appMode === 'spin' && (
              <button
                type="button"
                onClick={() => setExportOpen(true)}
                className="h-8 px-4 border border-[#F2F2F0] bg-[#F2F2F0] text-[#0A0A0A] text-[10px] font-semibold transition-colors hover:bg-transparent hover:text-[#F2F2F0] cursor-pointer whitespace-nowrap shrink-0"
              >
                Export
              </button>
            )}
          </div>
        </div>

        <div className="hidden xl:flex items-stretch border-l border-white/45 shrink-0">
          {appMode === 'spin' ? (
            <nav className="flex items-stretch" aria-label="Project aspect ratio">
              {(Object.keys(ASPECT_RATIOS) as AspectRatioPreset[]).map((ratioKey) => {
                const active = project.aspectRatio === ratioKey;
                return (
                  <button
                    key={ratioKey}
                    type="button"
                    onClick={() => setProject((p) => ({ ...p, aspectRatio: ratioKey }))}
                    className={`flex items-center px-4 border-l border-white/28 first:border-l-0 text-[10px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-[#F2F2F0] text-[#0A0A0A]'
                        : 'text-[#8A8A85] hover:text-[#F2F2F0]'
                    }`}
                  >
                    {ASPECT_RATIOS[ratioKey].label}
                  </button>
                );
              })}
            </nav>
          ) : (
            <span className="flex items-center px-4 tech-label whitespace-nowrap">{appMode === 'vfx' ? '09 // SPRITES' : '08 // IMPOSTOR'}</span>
          )}
        </div>
      </header>

      {appMode === 'vfx' ? <VfxMode /> : appMode === 'editor3d' ? (
        <Editor3DMode />
      ) : (
      <div className="flex-1 min-h-0 flex relative">
        {!zenMode && (
          <SlideRail
            slides={slides}
            activeSlideIndex={safeActiveIdx}
            project={project}
            onSelectSlide={handleSelectSlide}
            onAddFiles={handleAddFiles}
            onReplaceSlideFile={handleReplaceSlideFile}
            onDuplicateSlide={handleDuplicateSlide}
            onDeleteSlide={handleDeleteSlide}
            onMoveSlide={handleMoveSlide}
            onUpdateProject={(patch) => setProject((p) => ({ ...p, ...patch }))}
          />
        )}

        {/* ================= VIEWPORT ================= */}
        <main className="flex-1 min-w-0 relative bg-[#0A0A0A]">
          {/* cantoneiras de enquadramento */}
          <div aria-hidden="true" className="pointer-events-none absolute inset-3 z-10">
            <span className="absolute left-0 top-0 h-3 w-3 border-l border-t border-white/28" />
            <span className="absolute right-0 top-0 h-3 w-3 border-r border-t border-white/28" />
            <span className="absolute left-0 bottom-0 h-3 w-3 border-l border-b border-white/28" />
            <span className="absolute right-0 bottom-0 h-3 w-3 border-r border-b border-white/28" />
          </div>

          <SpinViewport
            ref={viewportRef}
            slides={slides}
            activeSlideIndex={safeActiveIdx}
            project={project}
            isPlaying={isPlaying}
            loopSingleSlide={loopSingleSlide}
            currentTimeSec={currentTimeSec}
            onTimeUpdate={(t, slideIdx) => {
              setCurrentTimeSec(t);
              if (!loopSingleSlide && slideIdx !== safeActiveIdx) {
                navigate({slide:slides[slideIdx]?.id},true);
                setActiveSlideIndex(slideIdx);
              }
            }}
          />

          {/* Camadas de meio-tom nas laterais do viewport (mistura iluminar) */}

          {uploadError && (
            <div className="absolute top-4 left-1/2 -translate-x-1/2 z-20 bg-[#0A0A0A] border border-white/45 px-4 py-2 text-[10px] uppercase tracking-[0.12em] text-white flex items-center gap-3">
              <span className="tech-label tech-label--strong">// ERRO</span>
              <span>{uploadError}</span>
              <button
                type="button"
                onClick={() => setUploadError(null)}
                className="text-white/70 hover:text-white cursor-pointer border-l border-white/28 pl-3"
              >
                Close
              </button>
            </div>
          )}

          {/* ================= TRANSPORTE / LINHA DO TEMPO ================= */}
          <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-20 w-[min(880px,94%)] border border-white/45 bg-[#0A0A0A]/95 flex items-stretch">
            <div className="flex items-center gap-2 px-2.5 py-2 border-r border-white/28 shrink-0">
              <span className="tech-label hidden sm:inline">// PLAY</span>
              <button
                type="button"
                onClick={() => setIsPlaying((p) => !p)}
                aria-label={isPlaying ? 'Pause playback' : 'Start playback'}
                className="w-7 h-7 bg-[#F2F2F0] text-[#0A0A0A] flex items-center justify-center shrink-0 cursor-pointer"
              >
                {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 ml-0.5" />}
              </button>
              <button
                type="button"
                onClick={() => {
                  setLoopSingleSlide((v) => !v);
                  setCurrentTimeSec(0);
                }}
                title={loopSingleSlide ? 'Looping current slide' : 'Looping entire project'}
                className={`h-7 px-2 border text-[9px] font-semibold flex items-center gap-1.5 shrink-0 cursor-pointer whitespace-nowrap ${
                  loopSingleSlide
                    ? 'border-[#F2F2F0] bg-[#F2F2F0] text-[#0A0A0A]'
                    : 'border-white/28 text-[#8A8A85] hover:text-white'
                }`}
              >
                {loopSingleSlide ? <Repeat1 className="w-3 h-3" /> : <Repeat className="w-3 h-3" />}
                <span>{loopSingleSlide ? 'Slide' : 'Project'}</span>
              </button>
            </div>

            <div className="flex-1 min-w-0 flex flex-col gap-1.5 px-3 py-2">
              <input
                type="range"
                aria-label="Spin timeline"
                className="studio-slider"
                min={0}
                max={Math.max(0.2, displayTotal)}
                step={0.02}
                value={displayTime}
                onChange={(e) => {
                  const val = parseFloat(e.target.value);
                  setIsPlaying(false);
                  setCurrentTimeSec(val);
                  if (!loopSingleSlide) {
                    const idx = slideOffsets.findIndex((o) => val >= o.start && val <= o.end);
                    if (idx >= 0) {
                      setActiveSlideIndex(idx);
                      navigate({slide:slides[idx].id},true);
                    }
                  }
                }}
              />
              {!loopSingleSlide && slides.length > 1 && (
                <div className="flex items-center gap-1 h-1.5 w-full">
                  {slideOffsets.map((seg, i) => (
                    <button
                      key={slides[i].id}
                      type="button"
                      title={`Go to ${slides[i].title}`}
                      onClick={() => handleSelectSlide(i)}
                      style={{ flexGrow: seg.duration }}
                      className={`h-full transition-colors cursor-pointer ${
                        i === safeActiveIdx ? 'bg-[#F2F2F0]' : 'bg-white/15 hover:bg-white/30'
                      }`}
                    />
                  ))}
                </div>
              )}
            </div>

            <div className="flex items-center px-3 border-l border-white/28 shrink-0">
              <span className="text-[10px] font-mono-nums text-[#C9C9C4] whitespace-nowrap">
                {displayTime.toFixed(1)}s / {displayTotal.toFixed(1)}s
              </span>
            </div>

            <button
              type="button"
              title="Reset camera angle"
              onClick={() => viewportRef.current?.resetCamera()}
              className="w-9 border-l border-white/28 text-[#C9C9C4] hover:text-white shrink-0 cursor-pointer flex items-center justify-center"
            >
              <Camera className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              title={zenMode ? 'Show side panels' : 'Hide side panels'}
              onClick={() => setZenMode((z) => !z)}
              className="w-9 border-l border-white/28 text-[#C9C9C4] hover:text-white shrink-0 cursor-pointer flex items-center justify-center"
            >
              {zenMode ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            </button>
          </div>
        </main>

        {!zenMode && activeSlide && (
          <SlideInspector
            slide={activeSlide}
            slideIndex={safeActiveIdx}
            totalSlides={slides.length}
            onUpdateSlide={handleUpdateActiveSlide}
            onApplyShadersToAll={handleApplyShadersToAll}
          />
        )}

      </div>
      )}

      {/* ================= RODAPÉ ================= */}
      {appMode !== 'vfx' && <footer className="h-8 shrink-0 flex items-stretch border-t border-white/45 text-[9px] uppercase tracking-[0.18em] font-mono-nums">
        <div className="hidden sm:flex items-center px-4 border-r border-white/45 text-[#8A8A85] whitespace-nowrap">
          // PSX ASSET CREATOR · {appMode === 'spin' ? 'SPIN 3D' : 'LOW-POLY'}
        </div>
        <div className="flex flex-1 items-center justify-center gap-6 md:gap-10 text-[#8A8A85] overflow-hidden">
          <span className="whitespace-nowrap">{String(slides.length).padStart(2, '0')} SLIDES</span>
          <span className="text-[#F2F2F0]">∞</span>
          <span className="whitespace-nowrap">{displayTotal.toFixed(1)}S TOTAL</span>
        </div>
        <div className="hidden sm:flex items-center px-4 border-l border-white/45 text-[#8A8A85] whitespace-nowrap">
          GIF · MP4 · GLB
        </div>
      </footer>}
      </div>

      <ExportModal
        isOpen={exportOpen}
        onClose={() => setExportOpen(false)}
        viewportRef={viewportRef}
        slides={slides}
        activeSlideIndex={safeActiveIdx}
        project={project}
      />
    </div>
  );
}

