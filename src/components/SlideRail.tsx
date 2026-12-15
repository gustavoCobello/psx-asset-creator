import React, { useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Copy,
  ImagePlus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import {
  BACKGROUND_PRESETS,
  BackgroundPreset,
  ProjectSettings,
  Slide,
} from '../types/studio';

interface SlideRailProps {
  slides: Slide[];
  activeSlideIndex: number;
  project: ProjectSettings;
  onSelectSlide: (index: number) => void;
  onAddFiles: (files: FileList | File[]) => void;
  onReplaceSlideFile: (index: number, file: File) => void;
  onDuplicateSlide: (index: number) => void;
  onDeleteSlide: (index: number) => void;
  onMoveSlide: (from: number, to: number) => void;
  onUpdateProject: (patch: Partial<ProjectSettings>) => void;
}

function summarizeShaders(slide: Slide): string {
  const active: string[] = [];
  if (slide.shaders.pixelate.enabled) active.push('Pixel');
  if (slide.shaders.metallic.enabled) active.push('Metallic');
  if (slide.shaders.posterize.enabled) active.push('Poster');
  if (slide.shaders.dither.enabled) active.push('Dither');
  return active.length > 0 ? active.join(' + ') : 'No shader';
}

export const SlideRail: React.FC<SlideRailProps> = ({
  slides,
  activeSlideIndex,
  project,
  onSelectSlide,
  onAddFiles,
  onReplaceSlideFile,
  onDuplicateSlide,
  onDeleteSlide,
  onMoveSlide,
  onUpdateProject,
}) => {
  const addInputRef = useRef<HTMLInputElement | null>(null);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const [replaceTargetIdx, setReplaceTargetIdx] = useState<number | null>(null);
  const [isDraggingOver, setIsDraggingOver] = useState(false);

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onAddFiles(e.dataTransfer.files);
    }
  };

  return (
    <aside
      onDragOver={(e) => {
        e.preventDefault();
        setIsDraggingOver(true);
      }}
      onDragLeave={() => setIsDraggingOver(false)}
      onDrop={handleDrop}
      className="w-[280px] shrink-0 bg-[#0F0F0F] border-r border-white/28 flex flex-col h-full select-none"
    >
      {/* Upload CTA */}
      <div className="p-4 border-b border-white/28">
        <button
          type="button"
          onClick={() => addInputRef.current?.click()}
          className={`w-full py-2.5 px-4 rounded-none border text-sm font-medium flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap ${
            isDraggingOver
              ? 'border-[#F2F2F0] bg-[#F2F2F0]/15 text-[#FFFFFF]'
              : 'border-white/28 bg-[#161616] hover:bg-[#161616] text-[#F2F2F0]'
          }`}
        >
          <ImagePlus className="w-4 h-4 text-[#F2F2F0] shrink-0" />
          <span>Add photo / PNG / GIF</span>
        </button>
        <p className="mt-2 text-[11px] text-[#8A8A85] text-center">
          Drop multiple files or click above
        </p>
        <input
          ref={addInputRef}
          type="file"
          multiple
          accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml,.png,.jpg,.jpeg,.webp,.gif,.svg"
          className="hidden"
          onChange={(e) => {
            if (e.target.files && e.target.files.length > 0) {
              onAddFiles(e.target.files);
              e.target.value = '';
            }
          }}
        />
        <input
          ref={replaceInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml,.png,.jpg,.jpeg,.webp,.gif,.svg"
          className="hidden"
          onChange={(e) => {
            if (e.target.files && e.target.files[0] && replaceTargetIdx !== null) {
              onReplaceSlideFile(replaceTargetIdx, e.target.files[0]);
              e.target.value = '';
              setReplaceTargetIdx(null);
            }
          }}
        />
      </div>

      {/* Slides list */}
      <div className="flex-1 overflow-y-auto studio-scroll p-3 space-y-2">
        <div className="px-1 pb-1 flex items-center justify-between text-xs text-[#8A8A85]">
          <span className="font-medium text-[#C9C9C4]">Project slides</span>
          <span className="font-mono-nums">{slides.length} {slides.length === 1 ? 'slide' : 'slides'}</span>
        </div>

        {slides.map((slide, idx) => {
          const isActive = idx === activeSlideIndex;
          return (
            <div
              key={slide.id}
              onClick={() => onSelectSlide(idx)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectSlide(idx);
                }
              }}
              className={`group rounded-none p-2.5 border transition-colors cursor-pointer ${
                isActive
                  ? 'bg-[#161616] border-[#F2F2F0]/60'
                  : 'bg-[#0F0F0F] border-white/28 hover:border-white/28 hover:bg-[#161616]'
              }`}
            >
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-none checkerboard-bg border border-white/28 overflow-hidden shrink-0 flex items-center justify-center">
                  <img
                    src={slide.media.thumbnailUrl}
                    alt={slide.title}
                    className="w-full h-full object-contain"
                    referrerPolicy="no-referrer"
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-semibold text-[#F2F2F0] truncate">
                      {String(idx + 1).padStart(2, '0')}. {slide.title}
                    </span>
                  </div>
                  <div className="mt-1 flex items-center gap-1.5 text-[11px] text-[#8A8A85] truncate font-mono-nums">
                    <span>{slide.media.kind.toUpperCase()}</span>
                    <span aria-hidden="true">·</span>
                    <span>{slide.motion.duration.toFixed(1)}s</span>
                    <span aria-hidden="true">·</span>
                    <span className="truncate text-[#C9C9C4]">{summarizeShaders(slide)}</span>
                  </div>
                </div>
              </div>

              {/* Action bar */}
              <div
                className={`mt-2 pt-2 border-t border-white/28 flex items-center justify-between gap-1 ${
                  isActive ? 'opacity-100' : 'opacity-75 group-hover:opacity-100'
                }`}
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    title="Move up"
                    disabled={idx === 0}
                    onClick={() => onMoveSlide(idx, idx - 1)}
                    className="p-1.5 rounded-none hover:bg-white/8 text-[#8A8A85] hover:text-white disabled:opacity-30 disabled:pointer-events-none cursor-pointer"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    title="Move down"
                    disabled={idx === slides.length - 1}
                    onClick={() => onMoveSlide(idx, idx + 1)}
                    className="p-1.5 rounded-none hover:bg-white/8 text-[#8A8A85] hover:text-white disabled:opacity-30 disabled:pointer-events-none cursor-pointer"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    title="Replace media"
                    onClick={() => {
                      setReplaceTargetIdx(idx);
                      replaceInputRef.current?.click();
                    }}
                    className="p-1.5 rounded-none hover:bg-white/8 text-[#8A8A85] hover:text-white cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    title="Duplicate slide"
                    onClick={() => onDuplicateSlide(idx)}
                    className="p-1.5 rounded-none hover:bg-white/8 text-[#8A8A85] hover:text-white cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    title="Delete slide"
                    disabled={slides.length <= 1}
                    onClick={() => onDeleteSlide(idx)}
                    className="p-1.5 rounded-none hover:bg-white/30 text-[#8A8A85] hover:text-white disabled:opacity-30 disabled:pointer-events-none cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Chroma & Background Selector */}
      <div className="p-4 border-t border-white/28 bg-[#0F0F0F] space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-[#C9C9C4]">Background & chroma key</span>
          {project.background === 'custom' && (
            <input
              type="color"
              value={project.customBgColor}
              onChange={(e) => onUpdateProject({ customBgColor: e.target.value })}
              aria-label="Custom background color"
              className="w-6 h-5 rounded-none border border-white/45 bg-transparent cursor-pointer"
            />
          )}
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {BACKGROUND_PRESETS.map((bg) => {
            const active = project.background === bg.id;
            return (
              <button
                key={bg.id}
                type="button"
                onClick={() => onUpdateProject({ background: bg.id as BackgroundPreset })}
                className={`px-2 py-2 rounded-none border text-left text-[10px] font-medium flex items-center gap-2 transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#161616] border-[#F2F2F0] text-white'
                    : 'bg-[#0F0F0F] border-white/28 text-[#C9C9C4] hover:text-white hover:border-white/28'
                }`}
              >
                <span
                  className={`w-3 h-3 rounded-none shrink-0 border border-white/45 ${
                    bg.id === 'transparent' ? 'checkerboard-bg' : ''
                  }`}
                  style={
                    bg.id === 'transparent'
                      ? undefined
                      : { backgroundColor: bg.id === 'custom' ? project.customBgColor : bg.swatch }
                  }
                />
                <span className="leading-tight">{bg.label}</span>
              </button>
            );
          })}
        </div>
      </div>
    </aside>
  );
};
