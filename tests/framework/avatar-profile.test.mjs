import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import apiModule from '../../apps/api/server/api.js';
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aNQAAAABJRU5ErkJggg==','base64');
async function fixture(run){
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'smarttwin-avatar-profile-')),api=apiModule.createApiHandler({dataDir:directory,requireSecureCookies:false,maintenanceIntervalMs:0}),server=http.createServer(api);
 try{
  await api.studio.bootstrapOwner({username:'avatar_owner',password:'Disposable-avatar-owner-2026',invitationOnly:false});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const origin='http://127.0.0.1:'+server.address().port;
  const request=async(route,method='GET',body,cookie,headers={})=>{const raw=Buffer.isBuffer(body),response=await fetch(origin+route,{method,headers:{...(body===undefined?{}:{'Content-Type':raw?'application/octet-stream':'application/json'}),...(cookie?{Cookie:cookie}:{}),...headers},body:body===undefined?undefined:raw?body:JSON.stringify(body)});let data;try{data=await response.json();}catch(_){}return{status:response.status,data,cookie:response.headers.get('set-cookie')?.split(';')[0]};};
  const owner=await request('/api/studio/login','POST',{username:'avatar_owner',password:'Disposable-avatar-owner-2026'});await run({api,request,owner});
 }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));api.close();assert.equal(path.dirname(fs.realpathSync(directory)),fs.realpathSync(os.tmpdir()));fs.rmSync(directory,{recursive:true,force:true});}
}
test('first sign-in has no selected human and explicit male/female avatar confirmation persists',()=>fixture(async({request,owner})=>{
 assert.equal(owner.data.user.avatar.base,'identity');assert.equal(owner.data.user.avatar.configured,false);
 const profile=owner.data.user.avatar;assert.equal((await request('/api/studio/profile','PUT',{avatar:{...profile,configured:true}},owner.cookie)).status,400);
 for(const base of ['human-f07','human-f04','human-m04','human-m06']){const saved=await request('/api/studio/profile','PUT',{avatar:{...profile,base,configured:true}},owner.cookie);assert.equal(saved.status,200);assert.equal(saved.data.user.avatar.base,base);assert.equal(saved.data.user.avatar.configured,true);}
 const me=await request('/api/studio/me','GET',undefined,owner.cookie);assert.equal(me.data.user.avatar.configured,true);assert.equal(me.data.user.avatar.base,'human-m06');
}));
test('registration stores only the declared appearance base, with confirmation still pending',()=>fixture(async({request})=>{
 for(const [avatarPresentation,base]of [['feminine','human-f04'],['masculine','human-m06']]){
  const account=await request('/api/studio/register','POST',{username:'new_'+avatarPresentation,password:'Disposable-avatar-onboarding-2026',avatarPresentation});
  assert.equal(account.status,201);
  assert.equal(account.data.user.avatar.base,base);
  assert.equal(account.data.user.avatar.configured,false);
  assert.equal(account.data.user.avatar.presentation,avatarPresentation);
  const current=await request('/api/studio/me','GET',undefined,account.cookie);
  assert.equal(current.data.user.avatar.base,base);
 }
 assert.equal((await request('/api/studio/register','POST',{username:'unsupported',password:'Disposable-avatar-onboarding-2026',avatarPresentation:'remote'})).status,400);
}));
test('viewer accounts can upload bounded private profile photos without gaining general asset permissions',()=>fixture(async({request,owner})=>{
 const account=await request('/api/studio/register','POST',{username:'avatar_viewer',password:'Disposable-avatar-viewer-2026',displayName:'Usuario'});assert.equal(account.status,201);await request('/api/studio/users/'+account.data.user.id+'/role','PUT',{role:'viewer'},owner.cookie);
 const headers={'X-Asset-Mime':'image/png'},photo=await request('/api/studio/profile/photo','POST',png,account.cookie,headers);assert.equal(photo.status,201,JSON.stringify(photo.data));
 const saved=await request('/api/studio/profile','PUT',{profileImage:photo.data.asset.url},account.cookie);assert.equal(saved.status,200);assert.equal(saved.data.user.profileImage,photo.data.asset.url);
 assert.equal((await request(photo.data.asset.url,'GET',undefined,account.cookie)).status,200);assert.equal((await request(photo.data.asset.url)).status,401);
 const other=await request('/api/studio/register','POST',{username:'avatar_other',password:'Disposable-avatar-other-2026',displayName:'Otro'});assert.equal((await request(photo.data.asset.url,'GET',undefined,other.cookie)).status,403);
 assert.equal((await request('/api/assets','POST',png,account.cookie,headers)).status,403);
 assert.equal((await request('/api/studio/profile/photo','POST',Buffer.from('<svg/>'),account.cookie,{'X-Asset-Mime':'image/svg+xml'})).status,415);
 assert.equal((await request('/api/studio/profile/photo','POST',Buffer.from('not a photo'),account.cookie,headers)).status,400);
 assert.equal((await request('/api/studio/profile/photo','POST',Buffer.alloc(256*1024+1),account.cookie,headers)).status,413);
 const removed=await request('/api/studio/profile','PUT',{profileImage:null},account.cookie);assert.equal(removed.status,200);assert.equal(removed.data.user.profileImage,null);
}));

test('native appearance persists for both feminine and masculine models and validates every field',()=>fixture(async({request,owner})=>{
 const appearance={version:1,skinTone:'#805439',hairColor:'#c6a15d',eyeColor:'#54775c',topColor:'#457f96',bottomColor:'#263c56',hairStyle:'compact',outfitStyle:'lab-coat',eyewear:'safety',headwear:'helmet-blue',vest:'hi-vis-orange',gloves:'nitrile',facewear:'surgical',body:{build:.65,shoulders:-.4},face:{width:.3,jaw:-.2,nose:.4,height:.2,cheeks:-.3,chin:.1,ears:.4}};
 for(const base of ['human-f07','human-f04','human-m04','human-m06']){const avatar={...owner.data.user.avatar,base,configured:true,appearance};const saved=await request('/api/studio/profile','PUT',{avatar},owner.cookie);assert.equal(saved.status,200);assert.deepEqual(saved.data.user.avatar.appearance,appearance);const reloaded=await request('/api/studio/me','GET',undefined,owner.cookie);assert.deepEqual(reloaded.data.user.avatar.appearance,appearance);}
 for(const invalid of [{...appearance,skinTone:'blue'},{...appearance,hairStyle:'script'},{...appearance,outfitStyle:'unknown'},{...appearance,face:{width:20}},{...appearance,facewear:'external'},{...appearance,body:{build:-2}}])assert.equal((await request('/api/studio/profile','PUT',{avatar:{...owner.data.user.avatar,base:'human-f07',configured:true,appearance:invalid}},owner.cookie)).status,400);
}));
