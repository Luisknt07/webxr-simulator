import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),T=require('three'),{acquireHuman,createHumanAppearance,PresenceAvatar}=require('../support/load-room-presence.cjs'),{normalizeAppearance,applyPreset}=require('../../packages/tools/collaboration/shared/avatar-appearance.cjs');
const custom={version:1,skinTone:'#805439',hairColor:'#c6a15d',eyeColor:'#54775c',topColor:'#457f96',bottomColor:'#263c56',hairStyle:'volume',outfitStyle:'workwear',face:{width:.7,jaw:.6,nose:.5}};
test('native appearance changes isolated geometry/material uniforms, preserves skinning and restores the original',async()=>{
 for(const id of ['human-f07','human-m04','human-f04','human-m06']){
  const resource=await acquireHuman(id),model=resource.model;let head;model.traverse(o=>{if(!head&&o.isSkinnedMesh&&/head/.test(o.material.name))head=o;});assert(head);
  const original=head.geometry,positions=original.attributes.position.array.slice(),weights=original.attributes.skinWeight.array.slice(),uv=original.attributes.uv.array.slice(),appearance=createHumanAppearance(model,id);await appearance.ready;appearance.apply(custom);
  assert.notEqual(head.geometry,original);assert.deepEqual(original.attributes.position.array,positions);assert.deepEqual(head.geometry.attributes.skinWeight.array,weights);assert.deepEqual(head.geometry.attributes.uv.array,uv);
  assert(head.geometry.attributes.position.array.some((n,i)=>Math.abs(n-positions[i])>.001));const applied=head.geometry.attributes.position.array.slice();for(let i=0;i<12;i++)appearance.apply(custom);assert.deepEqual(head.geometry.attributes.position.array,applied,'Edits must not accumulate deformation.');
  assert.equal(head.material.userData.avatarAppearance.stAvatarAmount.value.x,1);assert.equal(head.material.userData.avatarAppearance.stAvatarPattern.value,1);
  appearance.apply();assert(head.geometry.attributes.position.array.every((n,i)=>Math.abs(n-positions[i])<1e-5));assert.equal(head.material.userData.avatarAppearance.stAvatarAmount.value.x,0);appearance.dispose();resource.release();
 }
});
test('customized head/hair/skin never change measured hand targets or tracking packets',async()=>{
 const avatar=new PresenceAvatar({displayName:'Personalizado',avatar:{base:'human-f07',appearance:custom}});await avatar.rig.ready;assert.equal(avatar.rig.status,'ready');const packet={position:[2,1.65,-3],quaternion:[0,0,0,1],mode:'vr',left:{position:[1.7,1.2,-3.4],quaternion:[0,0,0,1]},right:{position:[2.3,1.2,-3.4],quaternion:[0,0,0,1]}};avatar.receive(packet);for(let i=0;i<30;i++)avatar.tick(null);assert.deepEqual(avatar.target.hands.left.position.toArray(),packet.left.position);assert(avatar.hands.right.getWorldPosition(new T.Vector3()).distanceTo(new T.Vector3().fromArray(packet.right.position))<1e-5);avatar.dispose();
});
test('customization resources are bounded, licensed derivatives of the exact original GLBs',()=>{
 const directory=new URL('../../packages/tools/collaboration/assets/humans/',import.meta.url),receipt=JSON.parse(fs.readFileSync(new URL('customization.json',directory)));assert.equal(receipt.files.length,8);let total=0;for(const item of [...receipt.source,...receipt.files]){const bytes=fs.readFileSync(new URL(item.file,directory));assert.equal(createHash('sha256').update(bytes).digest('hex'),item.sha256);if(item.size){assert(bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])));assert(bytes.readUInt32BE(16)<=512);total+=bytes.length;}}assert(total<256*1024);
});
test('appearance schema rejects unsupported styles, resource URLs and unsafe facial ranges',()=>{
 assert.equal(normalizeAppearance().hairStyle,'original');assert.equal(normalizeAppearance(custom).face.width,.7);for(const input of [{...custom,hairStyle:'remote'},{...custom,hairColor:'https://example.com/texture.png'},{...custom,face:{width:2}},{...custom,face:{jaw:NaN}},{...custom,photo:'secret'}])assert.throws(()=>normalizeAppearance(input));
 assert.equal(normalizeAppearance({version:1,outfitStyle:'hi-vis-orange'}).vest,'hi-vis-orange');
 assert.equal(applyPreset({...custom,vest:'hi-vis-orange',facewear:'respirator'},3).vest,'none');
 assert.equal(applyPreset(custom,3).face.width,.7);
 assert.throws(()=>normalizeAppearance({...custom,body:{build:1.1}}));
 assert.throws(()=>normalizeAppearance({...custom,gloves:'external'}));
});
test('each native human fits protective head equipment, a skinned vest, gloves and professional drape',async()=>{
 for(const id of ['human-f07','human-f04','human-m04','human-m06']){
  const appearance={version:1,headwear:'helmet-white',eyewear:'safety',facewear:'respirator',gloves:'work',outfitStyle:'hi-vis-orange'};
  const avatar=new PresenceAvatar({displayName:'Operario',avatar:{base:id,appearance}});
  await avatar.rig.ready;assert.equal(avatar.rig.status,'ready');
  const equipment=avatar.rig.head.getObjectByName('Accesorios del operario');
  assert(equipment?.getObjectByName('Gafas ajustadas a los ojos').visible);
  assert(equipment.getObjectByName('Protección de cabeza').visible);
  assert(equipment.getObjectByName('Mascarilla ajustada al rostro').visible);
  const {rig}=avatar,vest=rig.model.getObjectByName('Chaleco reflectante ajustado');
  assert(vest?.isSkinnedMesh&&vest.visible);
  assert(vest.skeleton===rig.parts.get('torso')[0].skeleton);
  assert.equal(rig.parts.get('leftHand')[0].material.userData.avatarAppearance.stAvatarGloved.value,1);
  const torso=rig.parts.get('torso')[0],base=torso.geometry.attributes.position.array.slice();
  for(const [outfitStyle,part]of [['lab-coat','Faldones articulados de la bata'],['dress','Falda articulada del vestido']]){
   rig.customize({base:id,appearance:{...appearance,vest:'none',body:{build:.85,shoulders:-.7},outfitStyle}});
   const drape=rig.model.getObjectByName(part);
   assert(drape?.isSkinnedMesh&&drape.visible);assert(drape.geometry.attributes.position.array.every(Number.isFinite));
   assert(drape.geometry.attributes.skinIndex.array.every(i=>i<drape.skeleton.bones.length));
   assert.equal(vest.visible,false);
   const legMaterial=rig.parts.get('legs').find(mesh=>mesh.material.name.endsWith('_body')).material;
   rig.appearance.syncVisibility(true);
   assert.equal(drape.visible,false);assert.equal(legMaterial.userData.avatarAppearance.stAvatarSeated.value,1);
   rig.appearance.syncVisibility(false);
   assert(drape.visible);assert.equal(legMaterial.userData.avatarAppearance.stAvatarSeated.value,0);
  }
  assert(torso.geometry.attributes.position.array.some((x,i)=>Math.abs(x-base[i])>.002));
  rig.customize({base:id});assert(equipment.children.every(child=>!child.visible));
  assert(torso.geometry.attributes.position.array.every((x,i)=>Math.abs(x-base[i])<1e-5));
  avatar.dispose();
 }
});
