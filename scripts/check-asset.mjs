import {readFileSync,readdirSync} from 'node:fs';
import {Box3,Mesh} from 'three';
import {parseRecipe} from '../src/utils/recipe.ts';
import {buildEditorPartGeometry} from '../src/utils/editor3dGeometry.ts';
const inputs=process.argv.slice(2);
for(const file of inputs.length?inputs:readdirSync('src/catalog').filter(n=>n.endsWith('.json')).map(n=>'src/catalog/'+n)){
 const {name,parts,mapped}=parseRecipe(readFileSync(file,'utf8'));
 const bounds=new Box3();
 let triangles=0;
 for(const p of parts){
  const g=buildEditorPartGeometry(p),m=new Mesh(g);
  m.position.fromArray(p.position);m.scale.fromArray(p.scale);
  m.rotation.set(...p.rotation.map(n=>n*Math.PI/180));
  bounds.expandByObject(m,true);
  triangles+=(g.index?.count??g.attributes.position.count)/3;
  for(const attr of [g.attributes.position,g.attributes.uv])if(!attr.array.every(Number.isFinite))throw Error(p.name);
  g.dispose();m.material.dispose();
 }
 console.log(name,parts.length,'parts',triangles,'tri',mapped,'UV',bounds.min.toArray(),bounds.max.toArray());
}
