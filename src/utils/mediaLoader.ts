import { decompressFrames, parseGIF } from 'gifuct-js';
import { MediaFrame, MediaKind, SlideMedia } from '../types/studio';

const MAX_TEXTURE_DIM = 1024;

function uid(prefix = 'media'): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}_${Date.now().toString(36)}`;
}

function detectAlpha(canvas: HTMLCanvasElement): boolean {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return false;
  const stepX = Math.max(1, Math.floor(canvas.width / 48));
  const stepY = Math.max(1, Math.floor(canvas.height / 48));
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  for (let y = 0; y < canvas.height; y += stepY) {
    for (let x = 0; x < canvas.width; x += stepX) {
      const a = data[(y * canvas.width + x) * 4 + 3];
      if (a < 245) return true;
    }
  }
  return false;
}

function makeThumbnail(canvas: HTMLCanvasElement): string {
  const thumb = document.createElement('canvas');
  const maxS = 160;
  const ratio = Math.min(maxS / canvas.width, maxS / canvas.height, 1);
  thumb.width = Math.max(1, Math.round(canvas.width * ratio));
  thumb.height = Math.max(1, Math.round(canvas.height * ratio));
  const ctx = thumb.getContext('2d');
  if (ctx) {
    ctx.drawImage(canvas, 0, 0, thumb.width, thumb.height);
  }
  return thumb.toDataURL('image/png');
}

function scaleImageDimensions(w: number, h: number): { width: number; height: number } {
  if (w <= MAX_TEXTURE_DIM && h <= MAX_TEXTURE_DIM) {
    return { width: Math.max(1, w), height: Math.max(1, h) };
  }
  const scale = MAX_TEXTURE_DIM / Math.max(w, h);
  return {
    width: Math.max(1, Math.round(w * scale)),
    height: Math.max(1, Math.round(h * scale)),
  };
}

async function decodeGifFile(file: File): Promise<SlideMedia> {
  const buffer = await file.arrayBuffer();
  const parsed = parseGIF(buffer);
  const rawFrames = decompressFrames(parsed, true);

  if (!rawFrames || rawFrames.length === 0) {
    throw new Error('Could not decode the GIF frames.');
  }

  const rawW = parsed.lsd.width || rawFrames[0].dims.width;
  const rawH = parsed.lsd.height || rawFrames[0].dims.height;
  const { width: outW, height: outH } = scaleImageDimensions(rawW, rawH);

  const compCanvas = document.createElement('canvas');
  compCanvas.width = rawW;
  compCanvas.height = rawH;
  const compCtx = compCanvas.getContext('2d', { willReadFrequently: true })!;

  const patchCanvas = document.createElement('canvas');
  const patchCtx = patchCanvas.getContext('2d')!;

  let prevImageData: ImageData | null = null;
  const frames: MediaFrame[] = [];
  let totalDurationMs = 0;

  for (const frame of rawFrames) {
    if (frame.disposalType === 3) {
      prevImageData = compCtx.getImageData(0, 0, rawW, rawH);
    }

    const { left, top, width, height } = frame.dims;
    patchCanvas.width = width;
    patchCanvas.height = height;
    const imgData = new ImageData(new Uint8ClampedArray(frame.patch), width, height);
    patchCtx.putImageData(imgData, 0, 0);
    compCtx.drawImage(patchCanvas, left, top);

    // Snapshot to target scaled frame canvas
    const outCanvas = document.createElement('canvas');
    outCanvas.width = outW;
    outCanvas.height = outH;
    const outCtx = outCanvas.getContext('2d')!;
    outCtx.drawImage(compCanvas, 0, 0, outW, outH);

    // gifuct-js returns delay in ms (or 10ms units depending on version; normalize safely)
    let delayMs = frame.delay;
    if (!delayMs || delayMs < 20) delayMs = 80;
    totalDurationMs += delayMs;

    frames.push({
      width: outW,
      height: outH,
      canvas: outCanvas,
      delayMs,
    });

    if (frame.disposalType === 2) {
      compCtx.clearRect(left, top, width, height);
    } else if (frame.disposalType === 3 && prevImageData) {
      compCtx.putImageData(prevImageData, 0, 0);
    }
  }

  return {
    id: uid('gif'),
    name: file.name.replace(/\.[^.]+$/, ''),
    kind: 'gif',
    width: outW,
    height: outH,
    frames,
    totalDurationMs: Math.max(100, totalDurationMs),
    thumbnailUrl: makeThumbnail(frames[0].canvas),
    hasAlpha: detectAlpha(frames[0].canvas),
  };
}

function loadBitmapFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error(`Could not load image · ${file.name}`));
    };
    img.src = url;
  });
}

function loadBitmapFromUrl(url: string, label: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Could not load image · ${label}`));
    img.src = url;
  });
}

function buildMediaFromImage(
  img: HTMLImageElement,
  name: string,
  kindHint: 'svg' | 'png' | 'auto',
  customId?: string
): SlideMedia {
  const natW = img.naturalWidth || 512;
  const natH = img.naturalHeight || 512;
  const { width, height } = scaleImageDimensions(natW, natH);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(img, 0, 0, width, height);

  const hasAlpha = detectAlpha(canvas);
  const kind: MediaKind =
    kindHint === 'svg' ? 'svg' : kindHint === 'png' || hasAlpha ? 'png' : 'image';

  return {
    id: customId ?? uid('img'),
    name,
    kind,
    width,
    height,
    frames: [{ width, height, canvas, delayMs: 1000 }],
    totalDurationMs: 1000,
    thumbnailUrl: makeThumbnail(canvas),
    hasAlpha,
  };
}

export async function loadMediaFromUrl(
  url: string,
  name: string,
  customId?: string
): Promise<SlideMedia> {
  const img = await loadBitmapFromUrl(url, name);
  const lower = url.toLowerCase();
  const kindHint = lower.endsWith('.svg') ? 'svg' : lower.endsWith('.png') ? 'png' : 'auto';
  return buildMediaFromImage(img, name, kindHint, customId);
}

export async function loadMediaFile(file: File): Promise<SlideMedia> {
  const lower = file.name.toLowerCase();
  const isGif = file.type === 'image/gif' || lower.endsWith('.gif');
  if (isGif) {
    return decodeGifFile(file);
  }

  const img = await loadBitmapFromFile(file);
  const isSvg = file.type === 'image/svg+xml' || lower.endsWith('.svg');
  const isPng = file.type === 'image/png' || lower.endsWith('.png');
  const kindHint = isSvg ? 'svg' : isPng ? 'png' : 'auto';
  return buildMediaFromImage(img, file.name.replace(/\.[^.]+$/, ''), kindHint);
}

export function getFrameAtTime(media: SlideMedia, timeMs: number): HTMLCanvasElement {
  if (media.frames.length <= 1) return media.frames[0].canvas;
  const t = ((timeMs % media.totalDurationMs) + media.totalDurationMs) % media.totalDurationMs;
  let acc = 0;
  for (const frame of media.frames) {
    acc += frame.delayMs;
    if (t < acc) return frame.canvas;
  }
  return media.frames[media.frames.length - 1].canvas;
}

// --- Built-in Zero-404 Procedural Starter Graphics ---

export function createStarterMediaList():SlideMedia[]{
  return ['Compass Rose','Tide Seal','Harbor Pass'].map((name,i)=>{
    const canvas=document.createElement('canvas');
    canvas.width=canvas.height=256;
    const ctx=canvas.getContext('2d')!;
    ctx.translate(128,128);
    const cream='#f5db9e';
    ctx.fillStyle=['#ce6136','#33898b','#26425a'][i];
    ctx.beginPath();
    if(i===2)ctx.roundRect(-111,-74,222,148,17);
    else ctx.arc(0,0,112,0,2*Math.PI);
    ctx.fill();ctx.strokeStyle=cream;ctx.lineWidth=5;ctx.stroke();
    ctx.fillStyle=cream;
    if(!i){
      for(let n=0;n<8;n++){
        ctx.rotate(Math.PI/4);ctx.beginPath();ctx.moveTo(-15,0);ctx.lineTo(0,n%2?99:67);ctx.lineTo(15,0);ctx.fill();
      }
    }else if(i===1){
      for(let j=-1;j<=1;j++){
        ctx.beginPath();ctx.moveTo(-76,j*34);ctx.bezierCurveTo(-15,j*34-56,15,j*34+56,76,j*34);ctx.stroke();
      }
    }else{
      ctx.textAlign='center';ctx.font='bold 39px monospace';ctx.fillText('PORT 07',0,0);
      for(let j=-73;j<=73;j+=5)ctx.fillRect(j,20,j%3?2:4,25);
    }
    return {id:'coast_'+i,name,kind:'png',width:256,height:256,frames:[{width:256,height:256,canvas,delayMs:1000}],totalDurationMs:1000,thumbnailUrl:makeThumbnail(canvas),hasAlpha:true};
  });
}
