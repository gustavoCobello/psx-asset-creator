import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {parseRecipe} from '../src/utils/recipe.ts';
const root='guide/examples/';
for(const entry of readdirSync(root)){
 const input=readFileSync(root+entry,'utf8');
 const a=parseRecipe(input);
 assert(a.parts.length>0);
 assert.equal(new Set(a.parts.map(p=>p.id)).size,a.parts.length);
}
const template={name:'Post',color:'#123456',shape:'box',scale:[1,2,3],position:[0,1,0]};
const encode=parts=>JSON.stringify({name:'Example',version:1,parts});
for(const bad of [{name:' '},{color:'red'},{sides:6},{scale:[1,0,1]},{position:[0,0,101]},
 {shape:'mesh'},{rotation:[1,2]},{uv:{front:[0.9,0,0.5,1]}},{uv:{side:[0,0,1,1]}},
 {uv:{front:[0,0,1,1,45]}},{url:'file:///example'},{shape:'cylinder',topRatio:-1}]){
 assert.throws(()=>parseRecipe(encode([{...template,...bad}])));
}
for(const parts of [[],[template,template],Array(257).fill(template)])assert.throws(()=>parseRecipe(encode(parts)));
assert.throws(()=>parseRecipe(' '.repeat(524289)));
const valid=encode([{...template,uv:{front:[0,0,0.5,0.75,90,true]}}]);
const face=parseRecipe(valid,'atlas').parts[0].faces.front;
assert.equal(face.textureId,'atlas');
assert.equal(face.rotation,90);
assert.equal(face.flipX,true);
assert.equal(parseRecipe(valid).parts[0].faces.front.textureId,null);
console.log('Examples, limits, face mapping and invalid recipes passed');