import {
  ModelPresetId,
  TextureAsset,
} from "../types/editor3d";
function makeId(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 8)}_${Date.now().toString(36)}`;
}

import { parseRecipe } from './recipe';
import { clothingAtlas } from './fpsOutfit';
export const propAtlas={id:'studio_materials'};
const harborId = 'harbor_surfaces';
const library = import.meta.glob('../catalog/*.json',{eager:true,query:'?raw',import:'default'}) as Record<string,string>;
export function createPresetModel(preset:ModelPresetId, textures:TextureAsset[]) {
  const source=library['../catalog/'+preset+'.json'];
  if(!source) throw Error('Unknown preset '+preset);
  return parseRecipe(source, textures.some(t => t.id === harborId) ? harborId : null).parts;
}

function fabric(id:string,name:string):TextureAsset {
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=512;
  const ctx=canvas.getContext('2d')!;
  const pixels=ctx.createImageData(512,512);
  const shades=[0xd1d7dd,0xf7ead6,0xeee8d9,0xc3b7a2,0x714634,0xae7950,0xc4ad84,0xd6c5ad,0xeebc9b,0xf3d3c2,0x473338,0x573b32,0xafaf9b,0xc5b09d,0xded9bd,0xffcd96];
  let seed=43;
  for(let y=0;y<512;y++)for(let x=0;x<512;x++){
    const tile=(x>>7)+4*(y>>7);
    const col=shades[tile];
    seed=seed*16807%2147483647;
    let fabric=seed/2147483647*32-16+(x%3===0?-12:3)+(y%3===0?-9:2);
    if(tile===1||tile===15)fabric-=(x%32<9?47:0)+(y%32<9?53:0);
    if(tile===14)fabric-=Math.sin(x/11+Math.sin(y/7))>0.3?54:0;
    if(tile===6||tile===7)fabric+=18*Math.sin(x*1.4);
    const k=4*(y*512+x);
    pixels.data[k]=(col>>16)+fabric;
    pixels.data[k+1]=((col>>8)&255)+fabric;
    pixels.data[k+2]=(col&255)+fabric;
    pixels.data[k+3]=255;
  }
  ctx.putImageData(pixels,0,0);
  if (id === clothingAtlas.id) {
    // Cell 12. Leave the edges clear for filtering and the sleeve seam.
    ctx.translate(0,384);
    ctx.fillStyle='#24175a';
    ctx.fillRect(0,0,128,128);
    for(let x=0;x<128;x++){
      ctx.fillStyle='rgba(132,113,230,'+(0.115+0.08*Math.cos(x*.32)+0.03*(x%2))+')';
      ctx.fillRect(x,0,1,128);
    }
    for(let row=0;row<4;row++) for(let col=0;col<6;col++){
      const x=12+col*20+(row%2)*6, y=16+row*31+(col%2)*5;
      const big=(row+col)%3===0;
      ctx.fillStyle=big?'#ffe298':'#f7bb55';
      ctx.beginPath();
      for(let n=0;n<10;n++){
        const a=n*Math.PI/5-Math.PI/2, r=(n%2?0.43:1)*(big?8:5);
        ctx.lineTo(x+Math.cos(a)*r,y+Math.sin(a)*r*1.45);
      }
      ctx.fill();
      ctx.fillStyle='#fff2d0';
      ctx.fillRect(x-6,y+12,1.5,2);
    }
  }
  return {id,name,width:512,height:512,canvas,dataUrl:canvas.toDataURL(),hasAlpha:false};
}
export async function loadStarterTextureAssets(){
  const assets = [fabric(clothingAtlas.id,'Coastal Weaves'),fabric(propAtlas.id,'Workshop Fabrics')];
  try {
    assets.unshift(await loadTextureAssetFromUrl('/harbor.png', 'Harbor Surfaces', harborId));
  } catch (error) {
    console.warn('Harbor atlas unavailable. Using preset colors.', error);
  }
  return assets;
}
function buildTextureAssetFromImage(
  img: HTMLImageElement,
  name: string,
  customId?: string,
): TextureAsset {
  const maxSide = 1024;
  const ratio = Math.min(
    1,
    maxSide / Math.max(1, img.naturalWidth, img.naturalHeight),
  );
  const w = Math.max(16, Math.round(img.naturalWidth * ratio));
  const h = Math.max(16, Math.round(img.naturalHeight * ratio));

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, w, h);

  const data = ctx.getImageData(0, 0, w, h).data;
  let hasAlpha = false;
  for (let i = 3; i < data.length; i += 64) {
    if (data[i] < 245) {
      hasAlpha = true;
      break;
    }
  }

  return {
    id: customId ?? makeId("tex"),
    name,
    canvas,
    dataUrl: canvas.toDataURL("image/png"),
    width: w,
    height: h,
    hasAlpha,
  };
}

export async function loadTextureAssetFromUrl(
  url: string,
  name: string,
  customId?: string,
): Promise<TextureAsset> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () =>
      reject(new Error(`Could not load "${name}".`));
    el.src = url;
  });
  return buildTextureAssetFromImage(img, name, customId);
}

export async function loadTextureAssetFromFile(
  file: File,
): Promise<TextureAsset> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () =>
        reject(new Error(`Could not load "${file.name}".`));
      el.src = url;
    });
    return buildTextureAssetFromImage(img, file.name.replace(/\.[^/.]+$/, ""));
  } finally {
    URL.revokeObjectURL(url);
  }
}

