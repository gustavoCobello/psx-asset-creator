import * as T from 'three';
import type { AnimatedPose, buildViewModel, Loadout, Pose } from './fpsRig';
export const actions={Breathing:'Breathing',Inspect:'Inspect'};
export type Action=keyof typeof actions;
export function availableActions(id:Loadout):Action[]{return id==='none'?['Breathing']:['Breathing','Inspect']}
export function duration(id:Loadout,action:Action){return action==='Inspect'?2.4:3.6}
export function samplePose(base:Pose,id:Loadout,action:Action,t:number):AnimatedPose{
  if(t<=0||t>=1)return base;
  const phase=2*Math.PI*t;
  const weight=(1-Math.cos(phase))/2;
  if(action==='Inspect'&&id==='wand'){
    return {...base,idleHand:base,x:base.x-94*weight,y:base.y+58*weight,z:base.z+49*weight,
      roll:base.roll-21*weight,yaw:base.yaw+34*Math.sin(phase)*weight,rightCurl:base.rightCurl+4*weight};
  }
  return {...base,y:base.y+5*Math.sin(phase),roll:base.roll+1.4*Math.sin(phase),pitch:base.pitch+weight};
}
// Bake the same solved bone transforms used in the viewer. Sample before attaching
// the prop to the palm so the socket is never animated twice.
export function bakeActions(rig: ReturnType<typeof buildViewModel>, base: Pose, id: Loadout, show: boolean) {
  const bones: T.Object3D[] = [];
  rig.root.traverse(node => { if (node instanceof T.Bone) bones.push(node); });
  const clips = availableActions(id).map(action => {
    const seconds = duration(id,action);
    const detailed=action==='Inspect';
    const frames = Math.round(seconds*(detailed ? 60 : 30));
    const times = Array.from({length:frames+1}, (_,i)=>i/frames*seconds);
    const samples = bones.map(bone=>({ bone, position: [] as number[], quaternion: [] as number[], scale: [] as number[] }));
    for (let i=0; i<=frames; i++) {
      rig.update(samplePose(base,id,action,i/frames),show);
      for (const s of samples) {
        s.bone.position.toArray(s.position,3*i);
        s.bone.quaternion.toArray(s.quaternion,4*i);
        s.bone.scale.toArray(s.scale,3*i);
      }
    }
    const tracks: T.KeyframeTrack[] = [];
    for (const s of samples) {
      for (const key of ['position','quaternion','scale'] as const) {
        const size = key === 'quaternion' ? 4 : 3;
        const values = s[key];
        if (!values.some((v,i)=>Math.abs(v-values[i%size]) > 1e-8)) continue;
        const Track = key === 'quaternion' ? T.QuaternionKeyframeTrack : T.VectorKeyframeTrack;
        tracks.push(new Track(s.bone.name+'.'+key, times, values));
      }
    }
    return new T.AnimationClip(action,seconds,tracks);
  });
  rig.update(base,show);
  return clips;
}
