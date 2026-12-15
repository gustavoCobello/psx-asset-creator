import React, { useEffect, useMemo, useState } from 'react';
import { Download, Pause, Play, Repeat, Shuffle } from 'lucide-react';
import { renderEffect, sheetLayout } from '../utils/vfx';
import { navigate, useRoute } from '../utils/navigation';

const presets = [
  {id:'ripple',label:'Tide',count:8},
  { id: 'aurora', label: 'Aurora', count: 2 },
  { id: 'mist', label: 'Mist', count: 6 },
  { id: 'pollen', label: 'Pollen', count: 4 },
] as const;
const button = 'flex items-center justify-center gap-2 px-3 py-2 border border-white/30 cursor-pointer hover:border-white text-xs';
const selected = 'bg-neutral-100 text-black';
const pixelated = { imageRendering: 'pixelated' } as const;

function download(href: string, name: string) {
  const link = document.createElement('a');
  link.href = href;
  link.download = name;
  link.click();
}

function Slider({ name, value, min, max, set }: {
  name: string; value: number; min: number; max: number; set: (n: number) => void;
}) {
  return <label className="block space-y-2">
    <span className="flex justify-between">{name}<b className="font-mono">{value}</b></span>
    <input className="w-full accent-white cursor-pointer" type="range" min={min} max={max}
      value={value} onChange={e => set(e.target.valueAsNumber)} />
  </label>;
}

export function VfxMode() {
  const route = useRoute();
  const preset = presets.find(p=>p.id===route.get('effect')) ?? presets[0];
  const effect = preset.id;
  const [count, setCount] = useState<number>(preset.count);
  const [fps, setFps] = useState(6);
  const [size, setSize] = useState(64);
  const [seed, setSeed] = useState(1);
  const [frame, setFrame] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [loop, setLoop] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [checker, setChecker] = useState(false);
  const [cols, setCols] = useState(Math.min(4,preset.count));
  useEffect(()=>{
    setCount(preset.count); setCols(Math.min(4,preset.count)); seek(0);
  },[preset]);
  const columns = Math.min(cols, count);
  const layout = sheetLayout(size, count, columns, fps);
  const frames = useMemo(() => Array.from({ length: count }, (_, i) => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    canvas.getContext('2d')!.putImageData(new ImageData(renderEffect(effect, size, i, count, seed), size, size), 0, 0);
    return { canvas, url: canvas.toDataURL() };
  }), [effect, count, size, seed]);
  const png = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = columns * size;
    canvas.height = Math.ceil(frames.length / columns) * size;
    const ctx = canvas.getContext('2d')!;
    frames.forEach(({ canvas: tile }, i) => ctx.drawImage(tile, i % columns * size, Math.floor(i / columns) * size));
    return canvas.toDataURL('image/png');
  }, [columns, frames, size]);
  const name = effect + '-' + count + 'f-' + fps + 'fps-' + size + 'px-' + columns + 'col-v' + seed;
  function seek(i: number) {
    setFrame(i);
    setSheet(false);
    setPlaying(false);
  }
  useEffect(() => {
    if (!playing) return;
    const last = frame === count - 1;
    const timer = window.setTimeout(() => {
      if (last && !loop) setPlaying(false);
      else setFrame((frame + 1) % count);
    }, 1000 / fps + (last && loop && effect === 'aurora' ? 550 : 0));
    return () => clearTimeout(timer);
  }, [playing, frame, count, fps, loop, effect]);

  return <main className="vfx-workspace text-xs">
    <div className="vfx-stage">
      <div className="flex gap-2 p-3 border-b border-white/30 items-center flex-wrap">
        {presets.map(p => <button key={p.id} className={button + (effect === p.id ? ' ' + selected : '')}
          aria-pressed={effect === p.id} onClick={() => {
            navigate({effect:p.id}); seek(0);
          }}>{p.label}</button>)}
        <span className="ml-auto font-mono text-neutral-400">{fps} FPS · {(count / fps).toFixed(2)} s</span>
      </div>
      <div className={'vfx-view ' +
        (checker ? 'checkerboard-bg' : 'bg-[#141619]')}>
        <img className="vfx-image" style={pixelated} draggable={false}
          src={sheet ? png : frames[frame].url} alt={sheet ? 'Sprite sheet' : 'Frame ' + (frame + 1)} />
        <div className="absolute top-3 left-3 bg-black/70 p-2 font-mono">
          {sheet ? layout.width + ' × ' + layout.height : 'FRAME ' + (frame + 1) + ' / ' + count}
        </div>
        <button className={button + ' absolute right-3 bottom-3 bg-black/80'} onClick={() => setChecker(!checker)}>
          {checker ? 'Dark background' : 'Checkerboard background'}
        </button>
      </div>
      <div className="border-t border-white/30 flex flex-wrap items-center gap-2 p-3">
        <button className={button} onClick={() => {
          if (!playing && frame === count - 1) setFrame(0);
          setSheet(false); setPlaying(!playing);
        }}>{playing ? <Pause size={14}/> : <Play size={14}/>} {playing ? 'Pause' : 'Play'}</button>
        <button aria-pressed={loop} className={button + (loop ? ' ' + selected : '')} onClick={() => setLoop(!loop)}>
          <Repeat size={14}/> Loop
        </button>
        <button className={button + ' ml-auto'} onClick={() => { setPlaying(false); setSheet(!sheet); }}>
          {sheet ? 'Preview animation' : 'View sheet'}
        </button>
      </div>
      <div className="flex overflow-x-auto gap-2 px-3 pb-3 shrink-0">
        {frames.map(({url}, i) => <button key={i} aria-label={'Frame ' + (i + 1)} onClick={() => seek(i)}
          className={'relative shrink-0 cursor-pointer bg-[#191919] border ' + (frame === i && !sheet ? 'border-white' : 'border-white/20')}>
          <img width={76} height={76} src={url} alt="" style={pixelated}/>
          <span className="absolute left-1 bottom-0 font-mono text-[10px]">{i + 1}</span>
        </button>)}
      </div>
    </div>
    <aside className="vfx-controls border-l border-white/30 bg-[#101010] p-4 space-y-4">
      <h2 className="font-semibold text-sm uppercase tracking-widest">Game VFX</h2>
      <Slider name="Frames per second" value={fps} min={1} max={30} set={setFps}/>
      <Slider name="Frame count" min={2} max={16} value={count} set={n => {
        seek(0); setCount(n); setCols(Math.min(n, 4));
      }}/>
      <div>Frame resolution
        <div className="grid grid-cols-4 mt-2">{[32,64,128,256].map(n =>
          <button key={n} className={button + " px-1 " + (n === size ? ' ' + selected : '')}
            onClick={() => setSize(n)}>{n} px</button>)}</div>
      </div>
      <button className={button + ' w-full'} onClick={() => { setSeed(seed + 1); seek(0); }}>
        <Shuffle size={14}/> New variation
      </button>
      <div className="border-t border-white/30 pt-4 space-y-4">
        <h3 className="font-semibold uppercase tracking-widest">Sprite sheet</h3>
        <Slider name="Columns" min={1} max={count} value={columns} set={setCols}/>
        <div className="text-neutral-300 font-mono">{layout.width} × {layout.height} px · {columns} × {layout.rows} cells</div>
        <button className={button + ' w-full ' + selected} onClick={() => download(png, name + '.png')}>
          <Download size={15}/> Download transparent PNG
        </button>
        <button className={button + ' w-full'} onClick={() => download('data:application/json;charset=utf-8,' +
          encodeURIComponent(JSON.stringify({ image: name + '.png', ...layout }, null, 2)), name + '.json')}>
          Download JSON with FPS and frame bounds
        </button>
        <p className="leading-relaxed text-neutral-400">Read left to right, row by row. In your game, use {fps} FPS and point filtering to keep pixels sharp.</p>
        {loop && effect === 'aurora' && <p className="text-neutral-400">The pause between loops only appears in the preview.</p>}
      </div>
    </aside>
  </main>;
}
