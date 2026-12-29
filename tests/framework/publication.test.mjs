import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{verifyPublic,FILES,STUDY_FILES,CAD_NOTES}=require('../../tooling/deploy/verify-public.cjs'),{preparePages}=require('../../tooling/deploy/prepare-pages.cjs');
const SOURCE=new URL('../../artifacts/public-viewer/',import.meta.url);
test('the public renderer embeds the exact requested robot meshes and keeps other levels out',()=>{
 const {selectGeometry}=require('../../tooling/build/loaders/public-robot-geometry.cjs');
 const source=require('../../modules/logistica-industrial/functions/robots/assets/reference-pilot/cad.json');
 const snapshot=JSON.parse(fs.readFileSync(new URL('projects/smarttwin/scenes/vr-robot-dispatch.json',SOURCE)));
 const selected=selectGeometry(snapshot,source);
 const runtime=fs.readFileSync(new URL('demo-scene.js',SOURCE),'utf8');
 assert.ok(Object.keys(selected.lods).length);
 for (const [level,parts] of Object.entries(source.lods)) {
   assert.equal(runtime.includes(JSON.stringify(parts)),Object.hasOwn(selected.lods,level),level);
 }
 const room=Object.values(snapshot.project.document.rooms)[0];
 const robot=room.additions.flatMap(row=>row.behaviors||[]).find(row=>row.type==='robot');
 room.additions.push({behaviors:[{...robot,detail:'low'},{...robot,detail:'high'}]});
 const variants=selectGeometry(snapshot,source);
 for(const level of ['low','high',robot.detail]) assert.equal(variants.lods[level],source.lods[level]);
 assert.equal(variants.license,source.license);
});
function fixture(t){
 const root=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'smarttwin-publication-')));
 fs.mkdirSync(path.join(root,'artifacts'));fs.cpSync(SOURCE,path.join(root,'artifacts/public-viewer'),{recursive:true});
 t.after(()=>{const resolved=fs.realpathSync(root);assert.equal(path.dirname(resolved),fs.realpathSync(os.tmpdir()));assert.ok(path.basename(resolved).startsWith('smarttwin-publication-'));fs.rmSync(resolved,{recursive:true});});
 return root;
}
test('a valid but outdated packaged warehouse cannot replace a newer source scene',t=>{
 const root=fixture(t),file=path.join(root,'projects/smarttwin/scenes/vr-robot-dispatch.json');
 fs.mkdirSync(path.dirname(file),{recursive:true});
 const newer=JSON.parse(fs.readFileSync(path.join(root,'artifacts/public-viewer/projects/smarttwin/scenes/vr-robot-dispatch.json'),'utf8'));
 newer.project.name+=' (new)';
 fs.writeFileSync(file,JSON.stringify(newer));
 assert.throws(()=>verifyPublic({root}),/stale scene/);
});
test('Pages receives only the two curated demos, even with sensitive repository siblings',t=>{
 const root=fixture(t);fs.mkdirSync(path.join(root,'data'));fs.writeFileSync(path.join(root,'data/private.sqlite'),'private');fs.writeFileSync(path.join(root,'.env'),'secret fixture');
 const result=preparePages({root,revision:'a'.repeat(40)});assert.deepEqual(result.publication.scenes,['original-hall','vr-robot-dispatch',...require('../../modules/logistica-industrial/projects/catalog.json').scenes.filter(id=>id!=='vr-robot-dispatch')]);assert.equal(result.files,FILES.length+1);assert.equal(result.publication.revision,'a'.repeat(40));assert.equal(fs.existsSync(path.join(result.target,'data')),false);assert.equal(fs.existsSync(path.join(result.target,'.env')),false);assert.equal(fs.existsSync(path.join(result.target,'.nojekyll')),true);assert.equal(STUDY_FILES.length,9);assert.equal(CAD_NOTES.length,3);for(const file of STUDY_FILES.concat(CAD_NOTES,'welcome.css','demo-scene.js'))assert(fs.statSync(path.join(result.target,file)).isFile());
});
test('publication rejects a reordered landing demo and private content injected into the museum',t=>{
 const root=fixture(t), dir=path.join(root,'artifacts/public-viewer'), receipt=path.join(dir,'publication.json');
 const manifest=JSON.parse(fs.readFileSync(receipt));
 fs.writeFileSync(receipt,JSON.stringify({...manifest,scenes:[...manifest.scenes].reverse()}));
 assert.throws(()=>verifyPublic({root}),/approved order/);
 const file='projects/smarttwin/scenes/original-hall.json', source=path.join(dir,file), snapshot=JSON.parse(fs.readFileSync(source));
 snapshot.project.document.rooms.hall.additions.push({name:'not in the public example'});
 const bytes=Buffer.from(JSON.stringify(snapshot));fs.writeFileSync(source,bytes);
 manifest.files.find(item=>item.path===file).sha256=createHash('sha256').update(bytes).digest('hex');
 fs.writeFileSync(receipt,JSON.stringify(manifest));
 assert.throws(()=>verifyPublic({root}),/only the native hall/);
});

test('matching hashes cannot publish a provider credential in a reviewed asset',t=>{
 const root=fixture(t),dir=path.join(root,'artifacts/public-viewer'),file=STUDY_FILES[0];
 const target=path.join(dir,file),manifestPath=path.join(dir,'publication.json');
 const manifest=JSON.parse(fs.readFileSync(manifestPath,'utf8'));
 for(const prefix of ['sk_','sk-']){
  const bytes=Buffer.concat([Buffer.from([255,0]),Buffer.from(prefix+'a'.repeat(48))]);
  fs.writeFileSync(target,bytes);
  manifest.files.find(row=>row.path===file).sha256=createHash('sha256').update(bytes).digest('hex');
  fs.writeFileSync(manifestPath,JSON.stringify(manifest));
  assert.throws(()=>verifyPublic({root}),{code:'public_credential'});
 }
});
test('publication rejects tampered code and unlisted files',t=>{
 const root=fixture(t),dir=path.join(root,'artifacts/public-viewer'),code=path.join(dir,'viewer.js'),original=fs.readFileSync(code);
 fs.appendFileSync(code,'\n// tampered');assert.throws(()=>verifyPublic({root}),/hash mismatch/);fs.writeFileSync(code,original);
 fs.writeFileSync(path.join(dir,'admin.js'),'private admin');assert.throws(()=>verifyPublic({root}),/Unlisted files/);
});
test('a newly hashed future private metadata field still fails the public schema',t=>{
 const root=fixture(t),dir=path.join(root,'artifacts/public-viewer'),file='projects/smarttwin/scenes/vr-robot-dispatch.json';
 const json=JSON.parse(fs.readFileSync(path.join(dir,file),'utf8'));json.project.document.studio.organization={private:true};const bytes=JSON.stringify(json);fs.writeFileSync(path.join(dir,file),bytes);
 const manifest=JSON.parse(fs.readFileSync(path.join(dir,'publication.json'),'utf8'));manifest.files.find(row=>row.path===file).sha256=createHash('sha256').update(bytes).digest('hex');fs.writeFileSync(path.join(dir,'publication.json'),JSON.stringify(manifest));
 assert.throws(()=>verifyPublic({root}),/private or editable/);
});

test('the welcome stylesheet, reviewed images and CAD notes retain the same hash verification as executable files',t=>{
 const root=fixture(t),dir=path.join(root,'artifacts/public-viewer');
 for(const file of ['welcome.css','controls.css',STUDY_FILES[0],CAD_NOTES[1]]){const target=path.join(dir,file),original=fs.readFileSync(target);fs.appendFileSync(target,'tampered resource');assert.throws(()=>verifyPublic({root}),/hash mismatch/);fs.writeFileSync(target,original);}
 assert.equal(verifyPublic({root}).files,FILES.length+1);
});

test('an extra image cannot publish through the study folder even when it is listed and newly hashed',t=>{
 const root=fixture(t),dir=path.join(root,'artifacts/public-viewer'),file='modules/logistica-industrial/assets/study/not-reviewed.jpg',bytes=Buffer.from('unreviewed image');fs.writeFileSync(path.join(dir,file),bytes);
 const manifestFile=path.join(dir,'publication.json'),manifest=JSON.parse(fs.readFileSync(manifestFile,'utf8'));manifest.files.push({path:file,sha256:createHash('sha256').update(bytes).digest('hex')});fs.writeFileSync(manifestFile,JSON.stringify(manifest));assert.throws(()=>verifyPublic({root}),/Unexpected public file allowlist/);
});

test('publication manifest traversal and absolute paths are rejected before any resource read',t=>{
 const root=fixture(t),dir=path.join(root,'artifacts/public-viewer'),manifestFile=path.join(dir,'publication.json'),original=JSON.parse(fs.readFileSync(manifestFile,'utf8'));
 for(const candidate of ['../private.sqlite','../../data/private.sqlite','modules/logistica-industrial/assets/study/../../../../data/private.sqlite','modules\\logistica-industrial\\assets\\study\\..\\private.sqlite','C:/private.sqlite','/private.sqlite']){const manifest=structuredClone(original);manifest.files.find(row=>row.path===STUDY_FILES[0]).path=candidate;fs.writeFileSync(manifestFile,JSON.stringify(manifest));assert.throws(()=>verifyPublic({root}),/Unexpected public file allowlist/);}
});
