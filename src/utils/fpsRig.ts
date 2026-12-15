import { cloth, clothingAtlas, defaultOutfit, Outfit, sleeveStyle } from './fpsOutfit';
import * as T from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildEditorPartGeometry } from './editor3dGeometry';
import { createPresetModel } from './editor3dPresets';
import type { TextureAsset } from '../types/editor3d';

type XYZ = [number, number, number];
type Profile = { anchor: XYZ; scale: number; support: XYZ; roll: number };
const profiles = {
  wand: { anchor: [0,0.23,0], scale: 0.31, support: [-320,-92,0], roll: -45 },
  none: { anchor: [0,0,0], scale: 1, support: [-320,0,0], roll: 0 },
} satisfies Record<string, Profile>;
export type Loadout = keyof typeof profiles;
const rad = T.MathUtils.degToRad;
const mm = (x: number, y: number, z: number) => new T.Vector3(x,y,z).multiplyScalar(0.001);

function basePose(id: Loadout) {
  const profile = profiles[id];
  const bare = id === 'none';
  return {
    x: bare ? 160 : 126, y: bare ? -158 : -144, z: bare ? -405 : -455,
    pitch: bare ? 8 : 5, yaw: bare ? 0 : 12, roll: 0, fov: 58,
    leftX: profile.support[0], leftY: profile.support[1], leftZ: profile.support[2],
    leftPitch: 0, leftYaw: bare ? -12 : 0, leftRoll: profile.roll,
    rightX: 0, rightY: 0, rightZ: 0,
    rightPitch: 0, rightYaw: bare ? 12 : 0, rightRoll: 0,
    leftCurl: bare ? 24 : 84, rightCurl: bare ? 24 : 94,
    leftElbow: 0, rightElbow: 0,
    propX: 0, propY: 0, propZ: 0, propPitch: 0, propYaw: 0, propRoll: 0, scale: 100,
  };
}
export type Pose = ReturnType<typeof basePose>;
export type AnimatedPose = Pose & {
  idleHand?: Pose;
};

const poseAdjustments: Record<Loadout, Partial<Pose>> = {
  wand: {
    x:207,y:-137,z:-399,pitch:-27,yaw:32,roll:24,
    leftCurl:30,leftYaw:-44,rightCurl:90,
    rightX:-30,rightY:47,rightPitch:11,rightYaw:-41,rightRoll:-6,
    propX:-5,propY:47,propZ:-11,propPitch:17,propYaw:55,propRoll:5,
  },
  none: {},
};

export function defaultPose(id: Loadout): Pose {
  return { ...basePose(id), ...poseAdjustments[id] };
}

export function buildViewModel(id: Loadout, textures: TextureAsset[], outfit: Outfit = defaultOutfit) {
  const root = new T.Group();
  root.name = 'FPS';
  const maps = new Map<string, T.CanvasTexture>();
  function texture(key: string | null) {
    if (!key) return null;
    const asset = textures.find(t => t.id === key);
    if (!asset) return null;
    if (!maps.has(key)) {
      const map = new T.CanvasTexture(asset.canvas);
      map.colorSpace = T.SRGBColorSpace;
      map.magFilter = T.NearestFilter;
      maps.set(key, map);
    }
    return maps.get(key)!;
  }
  const socket = new T.Group();
  socket.name = 'ObjectSocket';
  root.add(socket);
  const profile = profiles[id];
  if (id !== 'none') {
    const model = new T.Group();
    model.rotation.y = Math.PI / 2;
    model.scale.setScalar(profile.scale);
    socket.add(model);
    const origin = new T.Vector3(...profile.anchor);
    for (const part of createPresetModel(id, textures)) {
      const mats = Object.values(part.faces).map(face => {
        const map = texture(face.textureId);
        return new T.MeshStandardMaterial({ map, color: map ? 0xffffff : face.tint, roughness: 0.7 });
      });
      const mesh = new T.Mesh(buildEditorPartGeometry(part), mats);
      mesh.name = part.name;
      mesh.position.set(...part.position).sub(origin);
      mesh.scale.set(...part.scale);
      mesh.rotation.set(rad(part.rotation[0]),rad(part.rotation[1]),rad(part.rotation[2]));
      model.add(mesh);
    }
  }
  const elbowPoint = (side:number, spread:number, lift=0) => mm(side*(267+spread),-320+lift,-42);
  function arm(side: number) {
    const prefix = side > 0 ? 'R_' : 'L_';
    const bones: T.Bone[] = [];
    function joint(parent: T.Object3D, name: string, xyz: XYZ) {
      const bone = new T.Bone();
      bone.name = prefix + name;
      bone.position.copy(mm(...xyz));
      parent.add(bone);
      bones.push(bone);
      return bone;
    }
    // Start behind the camera. The shoulder pivot is free for additional
    // animation in an exported rig, independently of the upper arm swing.
    const shoulder = joint(root, 'Shoulder', [side*194,-125,170]);
    const upperArm = joint(shoulder, 'UpperArm', [0,0,0]);
    const elbowPivot = joint(upperArm, 'ElbowPivot', [0,0,-300]);
    const elbow = joint(elbowPivot, 'Elbow', [0,0,0]);
    const wrist = joint(elbow, 'Wrist', [0,0,330]);
    const palm = joint(wrist, 'Palm', [-side * 34, 0, -71]);
    const digits: { bone: T.Bone; factor: number; base: number }[] = [];
    const pieces = new Map<string, T.BufferGeometry[]>();
    const look = sleeveStyle(outfit);
    const bare = outfit.gloves === 'bare';
    const handCell = { leather: cloth.black, tan: cloth.suede, knit: cloth.wool, bare: cloth.skin }[outfit.gloves];
    const handTint = bare ? outfit.skin : outfit.style === 'custom' ? outfit.custom.gloveColor
      : outfit.gloves === 'knit' ? '#858d83' : '#ffffff';
    // Bake each rigid segment into one skinned mesh. The joint pivots remain editable in GLB.
    function piece(bone: T.Bone, geo: T.BufferGeometry, cell: number, shade: string, pos: XYZ, rot: XYZ = [0,0,0], atlas = clothingAtlas.id) {
      bone.updateWorldMatrix(true, false);
      geo.rotateX(rad(rot[0])).rotateY(rad(rot[1])).rotateZ(rad(rot[2]));
      geo.translate(...pos).scale(0.001,0.001,0.001).applyMatrix4(bone.matrixWorld);
      const uv = geo.getAttribute('uv');
      const n = uv.count, indices = new Uint16Array(n*4), weights = new Float32Array(n*4);
      const colors = new Float32Array(n*3);
      const color = new T.Color(shade);
      const idx = bones.indexOf(bone);
      for (let i=0; i<n; i++) {
        uv.setXY(i, (cell%4)*0.25 + 0.009 + uv.getX(i)*0.232,
          0.759 - Math.floor(cell/4)*0.25 + uv.getY(i)*0.232);
        indices[4*i] = idx;
        weights[4*i] = 1;
        color.toArray(colors, 3*i);
      }
      geo.setAttribute('skinIndex', new T.BufferAttribute(indices,4));
      geo.setAttribute('skinWeight', new T.BufferAttribute(weights,4));
      geo.setAttribute('color', new T.BufferAttribute(colors,3));
      if (!pieces.has(atlas)) pieces.set(atlas, []);
      pieces.get(atlas)!.push(geo.index ? geo.toNonIndexed() : geo);
      if (geo.index) geo.dispose();
    }
    function hand(bone: T.Bone, size: XYZ, pos: XYZ, rot: XYZ = [0,0,0]) {
      const geo = new RoundedBoxGeometry(...size,1,Math.min(...size)*(bare ? 0.42 : 0.32));
      piece(bone, geo, handCell, handTint, pos, rot);
    }
    function sleeve(z: number, length: number, a: number, b: number, cell: number, color: string) {
      const geo = new T.CylinderGeometry(b,a,length,9);
      if (cell === cloth.stars && length < 100) {
        // Place a single row of stars around the wide bell cuff.
        const uv = geo.getAttribute('uv');
        for (let i=0; i<uv.count; i++) uv.setY(i,0.27+uv.getY(i)*0.23);
      } else if (length < 100) {
        // Sample a strip of fabric at sleeve scale instead of squeezing a whole tile into a seam.
        const uv = geo.getAttribute('uv');
        for (let i=0; i<uv.count; i++) {
          uv.setY(i, 0.5 + (uv.getY(i)-0.5)*length/225);
        }
      }
      piece(elbow, geo, cell,color,[0,0,z],[90,0,0]);
    }
    // Rounded ends overlap both joints as the elbow bends.
    const upperProfile = [new T.Vector2(0,-50),new T.Vector2(61,-32)];
    if (look.cut==='puffer') {
      for (let row=0;row<5;row++) {
        const z = row*60, r = 91-row*4;
        for (const [dz,dr] of [[0,-6],[8,2],[28,6],[50,3]]) {
          upperProfile.push(new T.Vector2(r+dr,z+dz));
        }
      }
    } else {
      for (const [r,z] of [[79,0],[76,68],[69,208],[72,222],[66,238],[68,277]]) {
        upperProfile.push(new T.Vector2(r,z));
      }
    }
    upperProfile.push(new T.Vector2(67,300),new T.Vector2(55,335),
      new T.Vector2(32,354),new T.Vector2(0,360));
    // LatheGeometry spaces UVs by ring index, even across long straight
    // sections. Split at mid-sleeve and measure the actual path over the folds.
    const mid = upperProfile.findIndex(p=>p.y>=150);
    const before = upperProfile[mid-1], after = upperProfile[mid];
    if (after.y>150) {
      upperProfile.splice(mid,0,before.clone().lerp(after,(150-before.y)/(after.y-before.y)));
    }
    const upperGeo = new T.LatheGeometry(upperProfile,12);
    const uv = upperGeo.getAttribute('uv');
    const distance = [0];
    for (let j=1;j<upperProfile.length;j++) {
      distance.push(distance[j-1]+upperProfile[j].distanceTo(upperProfile[j-1]));
    }
    const total = distance[distance.length-1];
    // Mirror at shared vertices so both repeats stay inside the fabric tile.
    for (let i=0;i<uv.count;i++) {
      const j = i%upperProfile.length;
      const v = j<=mid ? distance[j]/distance[mid] : (total-distance[j])/(total-distance[mid]);
      uv.setXY(i,1-Math.abs(2*uv.getX(i)-1),v);
    }
    piece(upperArm,upperGeo,look.cell,look.color,[0,0,0],[-90,0,0]);
    {
      const { cut, cell, color, cuff, trim } = look;
      if (cut === 'robe') {
        sleeve(111,222,73,63,cell,color);
        sleeve(249,76,63,76,cell,color);
        sleeve(221,6,66,67,cloth.canvas,trim);
        sleeve(275,5,76,77,cloth.canvas,trim);
        sleeve(288,12,78,78,cloth.canvas,trim);
        sleeve(302,30,48,39,cloth.nylon,'#462369');
      } else if (cut === 'oilskin') {
        sleeve(111,222,74,56,cell,color);
        sleeve(242,85,63,53,cell,color);
        sleeve(212,19,65,66,cloth.nylon,trim);
        sleeve(219,5,67,67,cloth.canvas,'#ffffff');
        sleeve(271,32,59,51,cell,color);
        sleeve(268,9,59,59,cloth.canvas,'#ffe9b3');
        sleeve(289,14,55,52,cloth.nylon,trim);
        sleeve(305,23,51,41,cell,color);
      } else if (cut === 'puffer') {
        // Continuous quilted profile with inset stitches between padded sections.
        const profile = [new T.Vector2(0,0)];
        for (let row=0; row<5; row++) {
          const z = row*54, r = 72-row*4;
          for (const [dz,dr] of [[0,-6],[6,3],[21,8],[40,6],[50,0]]) {
            profile.push(new T.Vector2(r+dr,z+dz));
          }
        }
        profile.push(new T.Vector2(46,270), new T.Vector2(55,278), new T.Vector2(54,288),
          new T.Vector2(46,296), new T.Vector2(0,296));
        piece(elbow,new T.LatheGeometry(profile,12),cell,color,[0,0,0],[90,0,0]);
      } else if (cut === 'plaid') {
        sleeve(114,228,66,53,cell,color);
        sleeve(227,31,56,60,cell,color);
        sleeve(264,54,59,49,cell,color);
        sleeve(214,5,57,57,cloth.leather,'#ffffff');
      } else {
        sleeve(111,222,71,58,cell,color);
        sleeve(218,27,60,62,cell,color);
        sleeve(260,66,63,50,cell,color);
        sleeve(201,8,61,61,cloth.canvas,trim);
        sleeve(217,6,62,62,cloth.canvas,trim);
      }
      if (cuff === 'storm') sleeve(322,22,47,44,cloth.nylon,trim);
      else sleeve(305,39,47,38,cloth.wool,cuff==='knit'?trim:'#504d4a');
      if (cuff === 'fur') {
        sleeve(298,27,57,53,cloth.fur,trim);
        sleeve(313,12,53,47,cloth.fur,trim);
      } else if (cuff === 'strap') {
        sleeve(302,29,51,45,cloth.strap,trim);
        piece(elbow,new RoundedBoxGeometry(27,8,23,1,2),cloth.metal,'#ffffff',[0,47,302]);
        piece(elbow,new T.BoxGeometry(17,4,13),cloth.leather,trim,[0,51,302]);
      }
    }
    if (bare) {
      hand(wrist,[65,65,60],[0,0,0]);
      hand(palm,[40,89,88],[side*36,0,2],[0,0,side*5]);
    } else {
      // A closed cuff extends inside the sleeve. The round joint stays covered
      // as the palm rotates independently of the forearm.
      piece(wrist,new T.CylinderGeometry(37,39,46,12),handCell,handTint,[0,0,-3],[90,0,0]);
      piece(wrist,new T.SphereGeometry(38,12,8),handCell,handTint,[0,0,-4]);
      hand(palm,[47,91,100],[side*36,0,8],[0,0,side*5]);
      piece(palm,new T.CylinderGeometry(36,32,55,12),handCell,handTint,[side*34,0,49],[90,0,0]);
      hand(palm,[35,42,41],[side*24,21,26]);
    }
    const nail = (bone: T.Bone, z: number, width: number, height: number) =>
      piece(bone,new RoundedBoxGeometry(2,width,height,1,0.9),cloth.nail,handTint,
        [side*8.4,0,z]); 
    for (let i=0;i<4;i++) {
      const length = [33,36,33,28][i];
      let parent = palm;
      const lengths = [length, length*0.73, length*0.62];
      for (let j=0;j<3;j++) {
        const bone = joint(parent, 'Finger'+i+'_'+j, j === 0 ?
          [side*36, 32-i*21, -32 + (i===3 ? 9 : 0)] : [0,0,-lengths[j-1]]);
        digits.push({bone, factor:[0.38,0.95,0.78][j],base:0});
        if (!bare && j>0) piece(bone,new T.SphereGeometry(10.6-j*.6,8,5),handCell,handTint,[0,0,0]);
        hand(bone,[(bare?19:22)-j,(bare?19:22)-j,lengths[j]+(bare?6:10)],[0,0,-lengths[j]/2]);
        if (bare && j===2) nail(bone,-lengths[j]*0.58,10,12);
        parent = bone;
      }
    }
    const thumb = joint(palm,'Thumb',[side*23,24,31]);
    digits.push({bone:thumb, factor:0.28, base:43});
    hand(thumb,bare ? [24,25,48] : [27,28,48],[0,0,-19]);
    const tip = joint(thumb,'ThumbTip',[0,0,-36]);
    digits.push({bone:tip,factor:-0.52,base:0});
    if (!bare) piece(tip,new T.SphereGeometry(12,8,5),handCell,handTint,[0,0,0]);
    hand(tip,bare ? [21,22,38] : [24,24,38],[0,0,-15]);
    if (bare) piece(tip,new RoundedBoxGeometry(2,13,15,1,0.9),cloth.nail,handTint,[side*10.3,0,-21]);
    // One draw group per atlas, even when original and winter materials are mixed.
    const segments = Array.from(pieces.values()).flat();
    const geo = mergeGeometries(segments);
    const materials: T.MeshStandardMaterial[] = [];
    let offset = 0;
    for (const [atlas, batch] of pieces) {
      const count = batch.reduce((sum,g)=>sum+g.getAttribute('position').count,0);
      if (pieces.size>1) geo.addGroup(offset,count,materials.length);
      materials.push(new T.MeshStandardMaterial({
        vertexColors:true, map:texture(atlas), roughness:0.94, flatShading:true,
      }));
      offset += count;
    }
    segments.forEach(g=>g.dispose());
    const mesh = new T.SkinnedMesh(geo,materials.length===1 ? materials[0] : materials);
    mesh.name = prefix+'SleeveGlove';
    mesh.frustumCulled = false;
    root.add(mesh);
    root.updateMatrixWorld(true);
    const skeleton = new T.Skeleton(bones);
    mesh.bind(skeleton);
    const axis = new T.Vector3(0,0,1);
    function pose(target: T.Vector3, rotation: T.Quaternion, curl: number, spread: number, lift=0, grip=0) {
      const end = mm(side*34,0,71).applyQuaternion(rotation).add(target);
      const pivot = elbowPoint(side,spread,lift);
      const toShoulder = shoulder.position.clone().sub(pivot);
      upperArm.scale.z = toShoulder.length()/0.3;
      upperArm.quaternion.setFromUnitVectors(axis,toShoulder.normalize());
      // Cancel stretch before rotating the forearm so it never shears the hand.
      elbowPivot.scale.z = 1/upperArm.scale.z;
      const dir = end.sub(pivot);
      const stretch = Math.max(0.001,dir.length()) / 0.33;
      const forearm = new T.Quaternion().setFromUnitVectors(axis, dir.normalize());
      elbow.quaternion.copy(upperArm.quaternion).invert().multiply(forearm);
      // Stretch the sleeve only. Compensate on the wrist so fingers keep their shape.
      elbow.scale.z = stretch;
      wrist.scale.z = 1/stretch;
      wrist.quaternion.identity();
      palm.quaternion.copy(forearm).invert().multiply(rotation);
      palm.position.copy(mm(-side*34,0,-71).applyQuaternion(palm.quaternion));
      for (const d of digits) d.bone.rotation.y = side*rad(d.base + curl*d.factor);
    }
    return { pose, skeleton, palm };
  }
  const left = arm(-1), right = arm(1);
  function update(p: AnimatedPose, visible: boolean) {
    const origin = mm(p.x,p.y,p.z);
    const rotation = (x:number,y:number,z:number) => new T.Quaternion().setFromEuler(new T.Euler(rad(x),rad(y),rad(z),'YXZ'));
    const basis = rotation(p.pitch,p.yaw,p.roll);
    const offset = (x:number,y:number,z:number) => mm(x,y,z).applyQuaternion(basis).add(origin);
    socket.visible = visible;
    socket.position.copy(offset(p.propX,p.propY,p.propZ));
    socket.quaternion.copy(basis).multiply(rotation(p.propPitch,p.propYaw,p.propRoll));
    socket.scale.setScalar(p.scale/100);
    right.pose(offset(p.rightX,p.rightY,p.rightZ),basis.clone().multiply(rotation(p.rightPitch,p.rightYaw,p.rightRoll)),p.rightCurl,p.rightElbow);
    const hand = offset(p.leftX,p.leftY,p.leftZ);
    // Keep the off-hand independent of the animated wand socket.
    const idle = p.idleHand;
    const leftBasis = idle ? rotation(idle.pitch,idle.yaw,idle.roll) : basis.clone();
    if (idle) {
      hand.copy(mm(idle.leftX,idle.leftY,idle.leftZ).applyQuaternion(leftBasis))
        .add(mm(idle.x,idle.y,idle.z));
    }
    const orientation = leftBasis.multiply(rotation(p.leftPitch,p.leftYaw,p.leftRoll));
    left.pose(hand,orientation,p.leftCurl,p.leftElbow);
    root.updateMatrixWorld(true);
  }
  function dispose() {
    root.traverse(o=>{
      if (o instanceof T.Mesh) {
        o.geometry.dispose();
        for(const m of [o.material].flat()) m.dispose();
      }
    });
    left.skeleton.dispose();
    right.skeleton.dispose();
    maps.forEach(t=>t.dispose());
  }
  function prepareExport() {
    // Preserve the final alignment when the wrist is animated in the game engine.
    if (socket.visible && id !== 'none') right.palm.attach(socket);
  }
  return {root,update,dispose,prepareExport};
}
