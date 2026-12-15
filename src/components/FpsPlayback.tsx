import React, { useEffect, useRef, useState } from 'react';
import { Pause, Play, Square, Repeat2 } from 'lucide-react';
import { actions, availableActions, duration, type Action } from '../utils/fpsAnimations';
import type { Loadout } from '../utils/fpsRig';
import { navigate, useRoute } from '../utils/navigation';

export function FpsPlayback({ id, seek }: { id: Loadout; seek: (action: Action, progress: number)=>void }) {
  const route = useRoute();
  const selected = availableActions(id).find(key=>key===route.get('animation'));
  const action = selected ?? 'Breathing';
  const [playing,setPlaying] = useState(id==='wand' || !!selected);
  const [loop,setLoop] = useState(action==='Breathing');
  const [speed,setSpeed] = useState(1);
  const [position,setPosition] = useState(0);
  const cursor = useRef(0);
  const seconds = duration(id,action);
  const options = availableActions(id);
  function jump(t: number) {
    cursor.current = t;
    setPosition(t);
  }
  useEffect(()=>{
    jump(0);
    setPlaying(id==='wand' || !!selected);
    setLoop(action==='Breathing');
  },[id,selected,action]);
  useEffect(()=>{ seek(action,position); },[action,position,seek]);
  useEffect(()=>{
    if (!playing) return;
    let frame: number;
    let last = performance.now();
    function advance(now: number) {
      const t = cursor.current + Math.max(0,now-last)*speed/(1000*seconds);
      last = now;
      if (t >= 1 && !loop) {
        jump(1);
        setPlaying(false);
        return;
      }
      jump(t%1);
      frame = requestAnimationFrame(advance);
    }
    frame = requestAnimationFrame(advance);
    return ()=>cancelAnimationFrame(frame);
  },[action,playing,loop,speed,seconds]);
  return <section className="fps-playback" aria-label="Animations">
    <h2>Animations</h2>
    <div className="fps-options">
      {options.map(key=>
        <button key={key} disabled={!options.includes(key)} aria-pressed={action===key}
          onClick={()=>{
            if (action!==key) setLoop(key==='Breathing');
            navigate({animation:key}); jump(0); setPlaying(true);
          }}>{actions[key]}</button>)}
    </div>
    <div className="fps-transport">
      <button aria-label={playing?'Pause':'Play'} title={playing?'Pause':'Play'}
        onClick={()=>{ if (position===1) jump(0); setPlaying(!playing); }}>
        {playing?<Pause size={15}/>:<Play size={15}/>}
      </button>
      <button aria-label="Stop" title="Return to saved pose" onClick={()=>{setPlaying(false); jump(0);}}>
        <Square size={13}/>
      </button>
      <input type="range" min="0" max="1" step="0.001" value={position}
        aria-label="Animation timeline" aria-valuetext={(seconds*position).toFixed(2)+' s'}
        onChange={e=>{ setPlaying(false); jump(e.target.valueAsNumber); }}/>
      <button aria-label="Loop" title="Loop" aria-pressed={loop} onClick={()=>setLoop(!loop)}>
        <Repeat2 size={16}/>
      </button>
      <select aria-label="Preview speed" value={speed} onChange={e=>setSpeed(Number(e.target.value))}>
        {[0.25,0.5,1,1.5,2].map(s=><option key={s} value={s}>{s}×</option>)}
      </select>
    </div>
    <div className="fps-time">
      <span>{id==='none'?'Choose an object to unlock more clips.':options.length+' clips included in GLB'}</span>
      <span>{(position*seconds).toFixed(2)} / {seconds.toFixed(2)} s</span>
    </div>
  </section>;
}
