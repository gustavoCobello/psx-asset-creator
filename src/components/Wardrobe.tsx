import React from 'react';
import { cuts, cuffs, defaultOutfit, fabrics, gloves, Outfit, styles } from '../utils/fpsOutfit';

function Choices<K extends string>({ name, options, value, select }: {
  name: string; options: Record<K,string>; value: K; select: (key: K)=>void;
}) {
  return <fieldset>
    <legend>{name}</legend>
    <div className="fps-options">
      {(Object.keys(options) as K[]).map(key=>
        <button type="button" key={key} aria-pressed={key===value} onClick={()=>select(key)}>
          {options[key]}
        </button>)}
    </div>
  </fieldset>;
}

function Tint({ label, value, change }: { label:string; value:string; change:(value:string)=>void }) {
  return <label className="fps-tint">{label}
    <code>{value.toUpperCase()}</code>
    <input type="color" value={value} onChange={e=>change(e.target.value)}/>
  </label>;
}

export function Wardrobe({ outfit, onChange }: { outfit: Outfit; onChange: (next:Outfit)=>void }) {
  const custom = outfit.custom;
  const patch = (values: Partial<Outfit['custom']>) => onChange({...outfit,custom:{...custom,...values}});
  return <div className="fps-wardrobe">
    <Choices name="Outfit" options={styles} value={outfit.style} select={style=>onChange({...outfit,style})}/>
    <Choices name="Hands" options={gloves} value={outfit.gloves} select={gloves=>onChange({...outfit,gloves})}/>
    {outfit.gloves==='bare' && <fieldset>
      <legend>Skin tone</legend>
      <div className="fps-tones">
        {['#fff4ef','#ffe6d9','#e2be9f','#b48460','#80553e','#5b372d'].map(skin=>
          <button key={skin} aria-label={'Skin '+skin} title={skin} aria-pressed={outfit.skin===skin}
            style={{backgroundColor:skin}} onClick={()=>onChange({...outfit,skin})}/>)}
      </div>
      <Tint label="Adjust tone" value={outfit.skin} change={skin=>onChange({...outfit,skin})}/>
    </fieldset>}
    {outfit.style==='custom' && <fieldset className="fps-custom">
      <legend>Custom outfit</legend>
      {([['cut','Cut',cuts],['fabric','Fabric',fabrics],['cuff','Cuff',cuffs]] as const).map(([field,name,options])=>
        <label key={field}>{name}
          <select value={custom[field]} onChange={e=>patch({[field]:e.target.value})}>
            {Object.entries(options).map(([key,label])=><option key={key} value={key}>{label}</option>)}
          </select>
        </label>)}
      <Tint label="Sleeve" value={custom.color} change={color=>patch({color})}/>
      <Tint label="Trim" value={custom.trim} change={trim=>patch({trim})}/>
      {outfit.gloves!=='bare' && <Tint label="Gloves" value={custom.gloveColor} change={gloveColor=>patch({gloveColor})}/>}
    </fieldset>}
    <p>Your outfit applies to every preset and GLB export. Poses are saved separately.</p>
    <button type="button" className="fps-reset-look" onClick={()=>onChange(defaultOutfit)}>Reset outfit</button>
  </div>;
}
