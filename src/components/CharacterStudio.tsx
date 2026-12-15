import { Wardrobe } from './Wardrobe';
import { FpsPlayback } from './FpsPlayback';
import { navigate, useRoute } from '../utils/navigation';
import { bakeActions, samplePose, type Action } from '../utils/fpsAnimations';
import { readOutfit, outfitKey, wandOutfitKey } from '../utils/fpsOutfit';
import React, { useEffect, useRef, useState } from 'react';
import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { buildViewModel, defaultPose, Loadout, Pose } from '../utils/fpsRig';
import type { TextureAsset } from '../types/editor3d';
import { exportLowPolyGroupToGlb } from '../utils/octahedralImpostor';

const storageKey = (id: Loadout) => (id === 'none' ? 'northlight.fps.v1.' : 'northlight.fps.v2.') + id;
const groups: Record<string, [keyof Pose, string, number, number][]> = {
  'Framing': [
    ['x','Horizontal',-250,350],['y','Height',-350,100],['z','Z distance',-800,-180],
    ['pitch','Pitch',-60,60],['yaw','Yaw',-60,60],['roll','Roll',-60,60],
    ['fov','Field of view',35,100],
  ],
  'Right hand': [
    ['rightX','Horizontal',-200,200],['rightY','Height',-200,200],['rightZ','Z position',-200,200],
    ['rightPitch','Pitch',-90,90],['rightYaw','Yaw',-90,90],['rightRoll','Roll',-120,120],
    ['rightCurl','Finger curl',0,115],['rightElbow','Elbow',-180,180],
  ],
  'Left hand': [
    ['leftX','Horizontal',-550,200],['leftY','Height',-300,300],['leftZ','Z position',-600,300],
    ['leftPitch','Pitch',-90,90],['leftYaw','Yaw',-90,90],['leftRoll','Roll',-150,150],
    ['leftCurl','Finger curl',0,115],['leftElbow','Elbow',-180,180],
  ],
  'Object': [
    ['propX','Horizontal',-200,200],['propY','Height',-200,200],['propZ','Z position',-300,300],
    ['propPitch','Pitch',-90,90],['propYaw','Yaw',-90,90],['propRoll','Roll',-90,90],
    ['scale','Scale',50,160],
  ],
};
function readPose(id: Loadout) {
  const pose = defaultPose(id);
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey(id)) || '{}');
    for (const [key,,min,max] of Object.values(groups).flat()) {
      if (Number.isFinite(saved[key])) pose[key] = T.MathUtils.clamp(saved[key],min,max);
    }
  } catch { /* Private browsing may block storage. */ }
  return pose;
}

type Rig = ReturnType<typeof buildViewModel>;
function createStage(host: HTMLDivElement) {
  const renderer = new T.WebGLRenderer({ antialias:false, alpha:true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  host.append(renderer.domElement);
  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(58,16/9,0.008,10);
  const orbit = new OrbitControls(camera, renderer.domElement);
  orbit.minDistance = 0.08;
  orbit.maxDistance = 4;
  const grid = new T.GridHelper(4,40,0x636673,0x353943);
  grid.position.y = -0.42;
  const key = new T.DirectionalLight(0xffead9,2.3);
  key.position.set(-1,2,0.8);
  const rim = new T.DirectionalLight(0xbad8ff,2);
  rim.position.set(1,0.8,-2);
  scene.add(key,rim,new T.HemisphereLight(0xd5e5ff,0x868187,1.4),grid);
  let helper: T.SkeletonHelper;
  let current: Rig | undefined;
  let base: Pose;
  let preset: Loadout;
  let visible = true;
  let motion: Action = 'Breathing';
  let progress = 0;
  let request = 0;
  function draw() {
    cancelAnimationFrame(request);
    request = requestAnimationFrame(()=>renderer.render(scene,camera));
  }
  function resize() {
    const w = Math.max(1,host.clientWidth), h = Math.max(1,host.clientHeight);
    renderer.setSize(w,h);
    camera.aspect = w/h;
    camera.updateProjectionMatrix();
    draw();
  }
  const observer = new ResizeObserver(resize);
  observer.observe(host);
  orbit.addEventListener('change',draw);
  return {
    setRig(rig: Rig) {
      current?.root.removeFromParent();
      current?.dispose();
      current = rig;
      scene.add(rig.root);
      draw();
    },
    view(fps: boolean) {
      orbit.enabled = !fps;
      grid.visible = !fps;
      if (fps) {
        camera.position.set(0,0,0);
        camera.rotation.set(0,0,0);
      } else {
        camera.position.set(0.87,0.22,0.22);
        orbit.target.set(0,-0.17,-0.4);
        orbit.update();
      }
      resize();
    },
    update(id: Loadout, pose: Pose, show: boolean, fps: boolean, bones: boolean) {
      if (id!==preset) progress = 0;
      preset = id;
      base = pose;
      visible = show;
      camera.fov = fps ? pose.fov : 46;
      camera.updateProjectionMatrix();
      current?.update(samplePose(base,preset,motion,progress),visible);
      helper.visible = bones;
      draw();
    },
    seek(action: Action, t: number) {
      motion = action;
      progress = t;
      if (!current) return;
      current.update(samplePose(base,preset,motion,progress),visible);
      draw();
    },
    attachHelper(root: T.Group) {
      helper?.removeFromParent();
      helper?.dispose();
      helper = new T.SkeletonHelper(root);
      helper.renderOrder = 2;
      for (const mat of [helper.material].flat()) mat.depthTest = false;
      scene.add(helper);
    },
    dispose() {
      observer.disconnect();
      cancelAnimationFrame(request);
      orbit.dispose();
      grid.dispose();
      helper?.dispose();
      current?.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}

export function CharacterStudio({ textures, navigation, weapons }: {
  textures: TextureAsset[]; navigation: React.ReactNode;
  weapons: readonly { id: Loadout; label: string }[];
}) {
  const host = useRef<HTMLDivElement>(null);
  const stage = useRef<ReturnType<typeof createStage> | null>(null);
  const seek = React.useCallback((action: Action,t: number)=>stage.current?.seek(action,t),[]);
  const route = useRoute();
  const id:Loadout = weapons.find(w=>w.id===route.get('character'))?.id ?? 'none';
  const [pose,setPose] = useState(()=>readPose(id));
  const [poseId,setPoseId] = useState(id);
  if (poseId!==id) {
    setPoseId(id);
    setPose(readPose(id));
  }
  const [sharedOutfit,setSharedOutfit] = useState(()=>readOutfit());
  const [wandOutfit,setWandOutfit] = useState(()=>readOutfit(wandOutfitKey));
  const outfit = id==='wand' ? wandOutfit : sharedOutfit;
  const setOutfit = id==='wand' ? setWandOutfit : setSharedOutfit;
  const wardrobeKey = id==='wand' ? wandOutfitKey : outfitKey;
  const [dressing,setDressing] = useState(false);
  const [fps,setFps] = useState(true);
  const [show,setShow] = useState(true);
  const [bones,setBones] = useState(false);
  const [panel,setPanel] = useState('Framing');
  const [status,setStatus] = useState('');
  const [busy,setBusy] = useState(false);
  const [persistent,setPersistent] = useState(true);
  const json = JSON.stringify({ version:1, preset:id, showObject:show && id!=='none', units:'mm, deg, %', ...pose, outfit }, null, 2);
  useEffect(()=>{
    const s = createStage(host.current!);
    stage.current = s;
    return ()=>{s.dispose(); stage.current=null;};
  },[]);
  useEffect(()=>{
    const rig = buildViewModel(id,textures,outfit);
    stage.current!.setRig(rig);
    stage.current!.attachHelper(rig.root);
  },[textures,id,outfit]);
  useEffect(()=>{ stage.current!.view(fps); },[fps]);
  useEffect(()=>{
    stage.current!.update(id,pose,show,fps,bones);
  },[pose,show,fps,bones,textures,id,outfit]);
  useEffect(()=>{
    setStatus('');
    try { localStorage.setItem(storageKey(id),JSON.stringify(pose)); }
    catch { setPersistent(false); }
  },[id,pose,show]);
  useEffect(()=>{
    setStatus('');
    try { localStorage.setItem(wardrobeKey,JSON.stringify(outfit)); }
    catch { setPersistent(false); }
  },[outfit,wardrobeKey]);
  async function exportRig() {
    setBusy(true);
    let rig: Rig | undefined;
    try {
      rig = buildViewModel(id,textures,outfit);
      const clips = bakeActions(rig,pose,id,show);
      rig.prepareExport();
      rig.root.userData.pose = JSON.parse(json);
      await exportLowPolyGroupToGlb(rig.root,'fps-'+id+'-'+outfit.style+'-'+outfit.gloves+'.glb',clips);
      setStatus(clips.length===1 ? 'GLB with breathing animation' : 'GLB with 2 animations');
    } catch { setStatus('Could not generate GLB'); }
    finally { rig?.dispose(); setBusy(false); }
  }
  return <div className="fps-editor">
    <aside className="fps-sidebar studio-scroll">
      <h2>3D presets</h2>
      {navigation}
      <h2>FPS arms</h2>
      <div className="fps-options">
        {[{ id:'none' as const, label:'Free hands' },...weapons].map(item=>
          <button key={item.id} aria-pressed={item.id===id} onClick={()=>{
            if(item.id===id) return;
            navigate({character:item.id,animation:null}); setShow(true);
            if(item.id==='none' && panel==='Object') setPanel('Framing');
          }}>{item.label}</button>)}
      </div>
      <FpsPlayback key={id} id={id} seek={seek}/>
      <div className="fps-options fps-mode">
        <button aria-pressed={!dressing} onClick={()=>setDressing(false)}>Pose & rig</button>
        <button aria-pressed={dressing} onClick={()=>setDressing(true)}>Wardrobe</button>
      </div>
      {dressing ? <Wardrobe outfit={outfit} onChange={setOutfit}/> : <>
      <div className="fps-options">
        {Object.keys(groups).map(name=><button key={name} disabled={name==='Object' && id==='none'}
          aria-pressed={panel===name} onClick={()=>setPanel(name)}>{name}</button>)}
      </div>
      <div className="fps-adjust">
        {groups[panel].map(([key,label,min,max])=>{
          const unit = key==='scale'?'%': /[XYZ]$|^[xyz]$|Elbow$/.test(key)?'mm':'°';
          return <label key={key}>{label}
            <input type="range" min={min} max={max} value={pose[key]} onChange={e=>setPose({...pose,[key]:e.target.valueAsNumber})}/>
            <output>{pose[key]}{unit}</output>
          </label>;
        })}
      </div>
      <button onClick={()=>setPose(defaultPose(id))}>Reset preset pose</button>
      </>}
      <details><summary>Debug values</summary><textarea aria-label="Pose JSON" readOnly onFocus={e=>e.target.select()} value={json}/></details>
      <p>{persistent?'Settings are saved in this browser for each preset.':'Storage unavailable. Copy your settings before leaving.'}</p>
    </aside>
    <main aria-label="Character preview">
      <div className="fps-bar">
        <button aria-pressed={fps} onClick={()=>setFps(true)}>FPS view</button>
        <button aria-pressed={!fps} onClick={()=>setFps(false)}>3D orbit</button>
        <label><input type="checkbox" disabled={id==='none'} checked={show && id!=='none'} onChange={e=>setShow(e.target.checked)}/> Show object</label>
        <label><input type="checkbox" checked={bones} onChange={e=>setBones(e.target.checked)}/> Skeleton</label>
      </div>
      <div className="fps-stage">
        <div className={fps?'fps-game':'fps-orbit'} ref={host}/>
      </div>
      <div className="fps-bar">
        <span role="status">{status || (fps?'16:9 · '+pose.fov+'°':'Drag to rotate · Scroll to zoom')}</span>
        <button onClick={async()=>{
          try { await navigator.clipboard.writeText(json); setStatus('Values copied'); }
          catch { setStatus('Select the text under Debug values'); }
        }}>Copy debug data</button>
        <button disabled={busy} onClick={exportRig}>{busy?'Generating…':'Export GLB rig'}</button>
      </div>
    </main>
  </div>;
}
