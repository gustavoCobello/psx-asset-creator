import React, { useRef, useState } from 'react';
import { Upload } from 'lucide-react';
import { FaceCropMapping, TextureAsset } from '../types/editor3d';

interface PhotoCropPadProps {
  texture: TextureAsset | null;
  crop: FaceCropMapping;
  onChangeCrop: (patch: Partial<FaceCropMapping>) => void;
  onDropFiles: (files: FileList) => void;
}

type DragMode = 'draw' | 'move' | 'nw' | 'ne' | 'sw' | 'se' | null;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export const PhotoCropPad: React.FC<PhotoCropPadProps> = ({
  texture,
  crop,
  onChangeCrop,
  onDropFiles,
}) => {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const dragStateRef = useRef<{
    mode: DragMode;
    startX: number;
    startY: number;
    orig: { x: number; y: number; w: number; h: number };
  }>({
    mode: null,
    startX: 0,
    startY: 0,
    orig: { x: crop.x, y: crop.y, w: crop.w, h: crop.h },
  });

  const getNormPoint = (clientX: number, clientY: number) => {
    const el = boxRef.current;
    if (!el) return { nx: 0.5, ny: 0.5 };
    const rect = el.getBoundingClientRect();
    return {
      nx: clamp((clientX - rect.left) / Math.max(1, rect.width), 0, 1),
      ny: clamp((clientY - rect.top) / Math.max(1, rect.height), 0, 1),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>, forceMode?: DragMode) => {
    if (!texture) return;
    e.stopPropagation();
    const { nx, ny } = getNormPoint(e.clientX, e.clientY);

    let mode: DragMode = forceMode ?? null;
    if (!mode) {
      const inside =
        nx >= crop.x &&
        nx <= crop.x + crop.w &&
        ny >= crop.y &&
        ny <= crop.y + crop.h;
      mode = inside ? 'move' : 'draw';
    }

    dragStateRef.current = {
      mode,
      startX: nx,
      startY: ny,
      orig: { x: crop.x, y: crop.y, w: crop.w, h: crop.h },
    };

    boxRef.current?.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = dragStateRef.current;
    if (!st.mode || !texture) return;

    const { nx, ny } = getNormPoint(e.clientX, e.clientY);
    const minSize = 0.04;

    if (st.mode === 'draw') {
      const x0 = Math.min(st.startX, nx);
      const y0 = Math.min(st.startY, ny);
      const w = Math.max(minSize, Math.abs(nx - st.startX));
      const h = Math.max(minSize, Math.abs(ny - st.startY));
      onChangeCrop({
        x: clamp(x0, 0, 1 - minSize),
        y: clamp(y0, 0, 1 - minSize),
        w: clamp(w, minSize, 1 - x0),
        h: clamp(h, minSize, 1 - y0),
      });
      return;
    }

    if (st.mode === 'move') {
      const dx = nx - st.startX;
      const dy = ny - st.startY;
      onChangeCrop({
        x: clamp(st.orig.x + dx, 0, 1 - st.orig.w),
        y: clamp(st.orig.y + dy, 0, 1 - st.orig.h),
      });
      return;
    }

    let x1 = st.orig.x;
    let y1 = st.orig.y;
    let x2 = st.orig.x + st.orig.w;
    let y2 = st.orig.y + st.orig.h;

    if (st.mode === 'nw' || st.mode === 'sw') x1 = clamp(nx, 0, x2 - minSize);
    if (st.mode === 'ne' || st.mode === 'se') x2 = clamp(nx, x1 + minSize, 1);
    if (st.mode === 'nw' || st.mode === 'ne') y1 = clamp(ny, 0, y2 - minSize);
    if (st.mode === 'sw' || st.mode === 'se') y2 = clamp(ny, y1 + minSize, 1);

    onChangeCrop({ x: x1, y: y1, w: x2 - x1, h: y2 - y1 });
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStateRef.current.mode) return;
    dragStateRef.current.mode = null;
    if (boxRef.current?.hasPointerCapture(e.pointerId)) {
      boxRef.current.releasePointerCapture(e.pointerId);
    }
  };

  if (!texture) {
    return (
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          if (e.dataTransfer.files.length > 0) onDropFiles(e.dataTransfer.files);
        }}
        className={`h-44 rounded-none border border-dashed flex flex-col items-center justify-center gap-2 p-4 text-center transition-colors ${
          dragOver ? 'border-[#F2F2F0] bg-[#F2F2F0]/10' : 'border-white/28 bg-[#0A0A0A]'
        }`}
      >
        <Upload className="w-5 h-5 text-[#F2F2F0]" />
        <p className="text-xs text-[#C9C9C4]">
          Drop a photo or texture here or select an image from the library on the left.
        </p>
      </div>
    );
  }

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        if (e.dataTransfer.files.length > 0) onDropFiles(e.dataTransfer.files);
      }}
      className={`rounded-none bg-[#0A0A0A] border p-2 flex flex-col items-center gap-2 transition-colors ${
        dragOver ? 'border-[#F2F2F0]' : 'border-white/28'
      }`}
    >
      <div
        ref={boxRef}
        onPointerDown={(e) => handlePointerDown(e)}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        style={{ aspectRatio: `${texture.width} / ${texture.height}` }}
        className="relative max-h-56 max-w-full h-56 checkerboard-bg rounded-none overflow-hidden cursor-crosshair touch-none select-none border border-white/28"
      >
        <img
          src={texture.dataUrl}
          alt={texture.name}
          className="w-full h-full object-fill pointer-events-none"
          referrerPolicy="no-referrer"
        />

        {/* Dimmed surround outside active crop rectangle */}
        <div
          style={{
            left: `${crop.x * 100}%`,
            top: `${crop.y * 100}%`,
            width: `${crop.w * 100}%`,
            height: `${crop.h * 100}%`,
            boxShadow: '0 0 0 9999px rgba(8, 10, 14, 0.58)',
          }}
          className="absolute border-2 border-[#F2F2F0] cursor-move"
        >
          {/* Corner resize handles */}
          {(
            [
              { id: 'nw' as const, cls: '-top-1.5 -left-1.5 cursor-nwse-resize' },
              { id: 'ne' as const, cls: '-top-1.5 -right-1.5 cursor-nesw-resize' },
              { id: 'sw' as const, cls: '-bottom-1.5 -left-1.5 cursor-nesw-resize' },
              { id: 'se' as const, cls: '-bottom-1.5 -right-1.5 cursor-nwse-resize' },
            ]
          ).map((h) => (
            <div
              key={h.id}
              onPointerDown={(e) => handlePointerDown(e, h.id)}
              className={`absolute w-3 h-3 rounded-none bg-[#F2F2F0] border border-[#0A0A0A] ${h.cls}`}
            />
          ))}
        </div>
      </div>

      <p className="text-[11px] text-[#8A8A85] text-center">
        Drag outside the rectangle to start a new crop or drag the corner handles to resize.
      </p>
    </div>
  );
};
