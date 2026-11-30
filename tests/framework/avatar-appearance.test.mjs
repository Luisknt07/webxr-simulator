import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),T=require('three'),{acquireHuman,createHumanAppearance,PresenceAvatar}=require('../support/load-room-presence.cjs'),{normalizeAppearance}=require('../../packages/tools/collaboration/shared/avatar-appearance.cjs');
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
});
test('each native human fits protective eyewear and headwear on the head anchor and keeps the vest on the skinned clothing',async()=>{
 for(const id of ['human-f07','human-f04','human-m04','human-m06']){
  const avatar=new PresenceAvatar({displayName:'Operario',avatar:{base:id,appearance:{version:1,headwear:'helmet-white',eyewear:'safety',outfitStyle:'hi-vis-orange'}}});
  await avatar.rig.ready;assert.equal(avatar.rig.status,'ready');
  const equipment=avatar.rig.head.getObjectByName('Accesorios del operario');
  assert(equipment?.getObjectByName('Gafas ajustadas a los ojos').visible);
  assert(equipment.getObjectByName('Protección de cabeza').visible);
  assert(avatar.rig.parts.get('torso').some(mesh=>mesh.material.userData.avatarAppearance.stAvatarPattern.value===4));
  avatar.rig.customize({base:id});assert(equipment.children.every(child=>!child.visible));
  avatar.dispose();
 }
});
