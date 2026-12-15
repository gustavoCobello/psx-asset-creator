import { applyPalette, GIFEncoder, prequantize, quantize } from 'gifenc';
import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import { SpinViewportHandle } from '../components/SpinViewport';
import { ASPECT_RATIOS, ProjectSettings, Slide } from '../types/studio';
import { getTotalProjectDuration } from './motionEngine';

export type ExportFormat = 'gif' | 'mp4';

export interface ExportOptions {
  format: ExportFormat;
  fps: number;
  maxDimension: number; // 480, 720, 1080
  scope: 'all' | 'current';
}

export interface ExportProgress {
  phase: string;
  currentFrame: number;
  totalFrames: number;
  percent: number;
}

export interface ExportResult {
  blob: Blob;
  url: string;
  filename: string;
  mimeType: string;
  note?: string;
}

function computeEvenDimensions(aspectRatio: ProjectSettings['aspectRatio'], maxDim: number) {
  const ratio = ASPECT_RATIOS[aspectRatio].ratio;
  let w: number;
  let h: number;
  if (ratio >= 1) {
    w = maxDim;
    h = Math.round(maxDim / ratio);
  } else {
    h = maxDim;
    w = Math.round(maxDim * ratio);
  }
  // H.264 / VideoEncoder requires even dimensions
  w = Math.max(64, w - (w % 2));
  h = Math.max(64, h - (h % 2));
  return { width: w, height: h };
}

function yieldToUi(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

export async function runSpinExport(
  viewport: SpinViewportHandle,
  slides: Slide[],
  activeSlideIndex: number,
  project: ProjectSettings,
  options: ExportOptions,
  onProgress: (p: ExportProgress) => void,
  signal: AbortSignal
): Promise<ExportResult> {
  if (slides.length === 0) {
    throw new Error('Add at least one slide before exporting.');
  }

  const loopSingleIdx = options.scope === 'current' ? activeSlideIndex : null;
  const totalSec =
    loopSingleIdx !== null
      ? Math.max(0.2, slides[loopSingleIdx].motion.duration)
      : Math.max(0.2, getTotalProjectDuration(slides));

  const { width, height } = computeEvenDimensions(project.aspectRatio, options.maxDimension);
  const fps = options.fps;
  const totalFrames = Math.max(2, Math.round(totalSec * fps));
  const isTransparent = project.background === 'transparent';

  if (options.format === 'gif') {
    return exportGifFrames(
      viewport,
      width,
      height,
      totalSec,
      totalFrames,
      fps,
      loopSingleIdx,
      isTransparent,
      onProgress,
      signal
    );
  }

  return exportMp4Frames(
    viewport,
    width,
    height,
    totalSec,
    totalFrames,
    fps,
    loopSingleIdx,
    onProgress,
    signal
  );
}

async function exportGifFrames(
  viewport: SpinViewportHandle,
  width: number,
  height: number,
  totalSec: number,
  totalFrames: number,
  fps: number,
  loopSingleIdx: number | null,
  isTransparent: boolean,
  onProgress: (p: ExportProgress) => void,
  signal: AbortSignal
): Promise<ExportResult> {
  const gif = GIFEncoder();
  const delayMs = Math.round(1000 / fps);

  for (let i = 0; i < totalFrames; i++) {
    if (signal.aborted) {
      throw new DOMException('Export canceled', 'AbortError');
    }

    const t = (i / totalFrames) * totalSec;
    const rgba = viewport.renderExportFrame(t, width, height, loopSingleIdx, isTransparent);

    if (isTransparent) {
      prequantize(rgba, { roundRGB: 4, roundAlpha: 8, oneBitAlpha: 128 });
      const palette = quantize(rgba, 256, { format: 'rgba4444', oneBitAlpha: 128 });
      let transparentIndex = palette.findIndex((c) => (c[3] ?? 255) === 0);
      if (transparentIndex === -1) {
        if (palette.length < 256) {
          palette.unshift([0, 0, 0, 0]);
          transparentIndex = 0;
        } else {
          palette[0] = [0, 0, 0, 0];
          transparentIndex = 0;
        }
      }
      const indexed = applyPalette(rgba, palette, 'rgba4444');
      gif.writeFrame(indexed, width, height, {
        palette,
        delay: delayMs,
        repeat: 0,
        transparent: true,
        transparentIndex,
        dispose: 2,
      });
    } else {
      const palette = quantize(rgba, 256, { format: 'rgb565' });
      const indexed = applyPalette(rgba, palette, 'rgb565');
      gif.writeFrame(indexed, width, height, {
        palette,
        delay: delayMs,
        repeat: 0,
      });
    }

    onProgress({
      phase: 'Encoding GIF frames',
      currentFrame: i + 1,
      totalFrames,
      percent: Math.round(((i + 1) / totalFrames) * 100),
    });

    if (i % 2 === 1) await yieldToUi();
  }

  gif.finish();
  const bytes = gif.bytesView();
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], { type: 'image/gif' });
  const url = URL.createObjectURL(blob);

  return {
    blob,
    url,
    filename: `psx-asset-creator-spin-${width}x${height}.gif`,
    mimeType: 'image/gif',
  };
}

async function findSupportedH264Codec(width: number, height: number, fps: number): Promise<string | null> {
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') {
    return null;
  }
  const candidates = ['avc1.4d002a', 'avc1.42001f', 'avc1.640028', 'avc1.42E01E'];
  for (const codec of candidates) {
    try {
      const support = await VideoEncoder.isConfigSupported({
        codec,
        width,
        height,
        bitrate: 6_000_000,
        framerate: fps,
      });
      if (support.supported) return codec;
    } catch {
      // try next codec
    }
  }
  return null;
}

async function exportMp4Frames(
  viewport: SpinViewportHandle,
  width: number,
  height: number,
  totalSec: number,
  totalFrames: number,
  fps: number,
  loopSingleIdx: number | null,
  onProgress: (p: ExportProgress) => void,
  signal: AbortSignal
): Promise<ExportResult> {
  const h264Codec = await findSupportedH264Codec(width, height, fps);

  if (h264Codec) {
    const muxer = new Muxer({
      target: new ArrayBufferTarget(),
      video: {
        codec: 'avc',
        width,
        height,
      },
      fastStart: 'in-memory',
    });

    let encoderError: Error | null = null;
    const encoder = new VideoEncoder({
      output: (chunk, meta) => {
        muxer.addVideoChunk(chunk, meta);
      },
      error: (err) => {
        encoderError = err instanceof Error ? err : new Error(String(err));
      },
    });

    encoder.configure({
      codec: h264Codec,
      width,
      height,
      bitrate: 8_000_000,
      framerate: fps,
    });

    const frameCanvas = document.createElement('canvas');
    frameCanvas.width = width;
    frameCanvas.height = height;
    const ctx = frameCanvas.getContext('2d')!;
    const imgData = ctx.createImageData(width, height);
    const frameDurationUs = Math.round(1_000_000 / fps);

    for (let i = 0; i < totalFrames; i++) {
      if (signal.aborted) {
        encoder.close();
        throw new DOMException('Export canceled', 'AbortError');
      }
      if (encoderError) throw encoderError;

      const t = (i / totalFrames) * totalSec;
      const rgba = viewport.renderExportFrame(t, width, height, loopSingleIdx, false);
      imgData.data.set(rgba);
      ctx.putImageData(imgData, 0, 0);

      const vf = new VideoFrame(frameCanvas, {
        timestamp: i * frameDurationUs,
        duration: frameDurationUs,
      });
      encoder.encode(vf, { keyFrame: i % Math.max(15, fps) === 0 });
      vf.close();

      onProgress({
        phase: 'Rendering MP4 video (H.264)',
        currentFrame: i + 1,
        totalFrames,
        percent: Math.round(((i + 1) / totalFrames) * 95),
      });

      if (i % 3 === 0) await yieldToUi();
    }

    await encoder.flush();
    encoder.close();
    if (encoderError) throw encoderError;

    muxer.finalize();
    const { buffer } = muxer.target;
    const blob = new Blob([buffer], { type: 'video/mp4' });
    const url = URL.createObjectURL(blob);

    onProgress({
      phase: 'MP4 complete',
      currentFrame: totalFrames,
      totalFrames,
      percent: 100,
    });

    return {
      blob,
      url,
      filename: `psx-asset-creator-spin-${width}x${height}.mp4`,
      mimeType: 'video/mp4',
    };
  }

  // Fallback for environments without WebCodecs H.264: MediaRecorder
  return exportViaMediaRecorder(
    viewport,
    width,
    height,
    totalSec,
    totalFrames,
    fps,
    loopSingleIdx,
    onProgress,
    signal
  );
}

async function exportViaMediaRecorder(
  viewport: SpinViewportHandle,
  width: number,
  height: number,
  totalSec: number,
  totalFrames: number,
  fps: number,
  loopSingleIdx: number | null,
  onProgress: (p: ExportProgress) => void,
  signal: AbortSignal
): Promise<ExportResult> {
  if (typeof MediaRecorder === 'undefined') {
    throw new Error('This browser does not support MP4 or WebM recording.');
  }

  const mimeCandidates = [
    'video/mp4;codecs=avc1',
    'video/mp4',
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
  ];
  const chosenMime = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) || 'video/webm';
  const isMp4 = chosenMime.includes('mp4');

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  const imgData = ctx.createImageData(width, height);

  const stream = canvas.captureStream(fps);
  const recorder = new MediaRecorder(stream, {
    mimeType: chosenMime,
    videoBitsPerSecond: 8_000_000,
  });

  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data.size > 0) chunks.push(ev.data);
  };

  const stopped = new Promise<void>((resolve) => {
    recorder.onstop = () => resolve();
  });

  recorder.start();

  const frameDelayMs = Math.max(16, Math.round(1000 / fps));
  for (let i = 0; i < totalFrames; i++) {
    if (signal.aborted) {
      recorder.stop();
      throw new DOMException('Export canceled', 'AbortError');
    }
    const t = (i / totalFrames) * totalSec;
    const rgba = viewport.renderExportFrame(t, width, height, loopSingleIdx, false);
    imgData.data.set(rgba);
    ctx.putImageData(imgData, 0, 0);

    onProgress({
      phase: isMp4 ? 'Recording MP4 video' : 'Recording video (WebM)',
      currentFrame: i + 1,
      totalFrames,
      percent: Math.round(((i + 1) / totalFrames) * 100),
    });

    await new Promise((r) => setTimeout(r, frameDelayMs));
  }

  recorder.stop();
  await stopped;

  const blob = new Blob(chunks, { type: chosenMime });
  const url = URL.createObjectURL(blob);
  const ext = isMp4 ? 'mp4' : 'webm';

  return {
    blob,
    url,
    filename: `psx-asset-creator-spin-${width}x${height}.${ext}`,
    mimeType: chosenMime,
    note: isMp4
      ? undefined
      : 'Exported as WebM for web and Premiere because H.264 encoding was unavailable in this browser.',
  };
}
