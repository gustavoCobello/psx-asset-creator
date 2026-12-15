import {createDefaultFaces, type EditorPart, type FaceSlotId} from '../types/editor3d';

function check(ok:unknown, field:string): asserts ok {
  if(!ok) throw Error('Invalid recipe · '+field);
}
function fields(value:unknown,keys:string[],path:string): asserts value is Record<string,unknown> {
  check(value && typeof value==='object' && !Array.isArray(value),path);
  for(const k of Object.keys(value)) check(keys.includes(k),path+'.'+k);
}
function title(value:unknown,path:string) {
  check(typeof value==='string' && value.trim().length && value.length<=80,path);
  return value.trim();
}
function vector(value:unknown,path:string,max=100,positive=false): EditorPart['scale'] {
  check(Array.isArray(value) && value.length===3 && value.every(n=>Number.isFinite(n)&&Math.abs(n)<=max&&(!positive||n>0)),path);
  return [value[0],value[1],value[2]];
}
export function parseRecipe(raw:string,atlas:string|null=null){
  check(new TextEncoder().encode(raw).length<=524288,'512 KiB');
  const data:unknown=JSON.parse(raw.replace(/^\uFEFF/,''));
  fields(data,['version','name','parts'],'root');
  check(data.version===1,'version');
  const name=title(data.name,'name');
  check(Array.isArray(data.parts)&&data.parts.length>0&&data.parts.length<=256,'parts (1–256)');
  const seen=new Set<string>();
  let mapped=0;
  const parts=data.parts.map((entry,i):EditorPart=>{
    const path='parts['+i+']';
    fields(entry,['name','shape','position','rotation','scale','color','sides','topRatio','alpha','uv'],path);
    const label=title(entry.name,path+'.name');
    check(!seen.has(label),path+'.name must be unique');
    seen.add(label);
    const {shape,color,sides,topRatio,alpha}=entry;
    check(typeof shape==='string' && ['box','cylinder','wedge','gable','spire','plane'].includes(shape),path+'.shape');
    check(typeof color==='string' && /^#[a-f0-9]{6}$/i.test(color),path+'.color');
    check(alpha===undefined || typeof alpha==='boolean',path+'.alpha');
    const faces=createDefaultFaces();
    for(const face of Object.values(faces)) face.tint=color;
    if(entry.uv!==undefined){
      fields(entry.uv,Object.keys(faces),path+'.uv');
      check(Object.keys(entry.uv).length,path+'.uv');
      for(const [key,crop] of Object.entries(entry.uv)){
        const where=path+'.uv.'+key;
        check(Array.isArray(crop)&&crop.length>=4&&crop.length<=6,where);
        const [x,y,w,h,rotation=0,flipX=false]=crop;
        check([x,y,w,h].every(Number.isFinite)&&x>=0&&y>=0&&w>0&&h>0&&x+w<=1&&y+h<=1,where);
        check([0,90,180,270].includes(rotation)&&typeof flipX==='boolean',where);
        Object.assign(faces[key as FaceSlotId],{x,y,w,h,rotation,flipX,textureId:atlas});
        mapped++;
      }
    }
    const p:EditorPart={id:'recipe_'+i+'_'+Math.random().toString(36).slice(2),name:label,
      shape:shape as EditorPart['shape'],position:vector(entry.position,path+'.position'),
      scale:vector(entry.scale,path+'.scale',100,true),
      rotation:vector(entry.rotation===undefined?[0,0,0]:entry.rotation,path+'.rotation',360),
      alphaCutout:alpha===true,faces};
    if(sides!==undefined){
      check(shape==='cylinder'&&(sides===6||sides===12),path+'.sides');
      p.radialSegments=sides;
    }
    if(topRatio!==undefined){
      check(shape==='cylinder'&&typeof topRatio==='number'&&topRatio>=0&&topRatio<=1,path+'.topRatio');
      p.cylinderTopRatio=topRatio;
    }
    return p;
  });
  return {name,parts,mapped};
}
