import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {X509Certificate} from 'node:crypto';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{privateIPv4,lanAddress,certificates}=require('../../tooling/dev/serve-lan.cjs');
test('shared invitation origin is explicit HTTPS and does not depend on the media domain or localhost',()=>{
 const {RoomMedia}=require('../../apps/api/server/room-media.cjs'),media=new RoomMedia({roomLimit:10},{inviteOrigin:'https://192.168.0.100:8443'});assert.equal(media.capabilities().inviteOrigin,'https://192.168.0.100:8443');media.close();for(const inviteOrigin of ['http://192.168.0.100:8443','https://user:secret@example.test','https://example.test/other','https://example.test/?token=test'])assert.throws(()=>new RoomMedia({},{inviteOrigin}));
});
test('LAN chooses a real private interface and refuses public, loopback or unrelated addresses',()=>{
 const interfaces={'vEthernet WSL':[{address:'172.17.0.1',internal:false}],'Wi-Fi':[{address:'192.168.0.100',internal:false}]};assert.equal(lanAddress({},interfaces),'192.168.0.100');for(const ip of ['8.8.8.8','127.0.0.1','169.254.0.1','192.168.1.200'])assert.throws(()=>lanAddress({SMARTTWIN_LAN_HOST:ip},interfaces));assert(privateIPv4('10.0.0.1'));
});
test('LAN TLS certificate verifies against its own CA and renews SAN when the private address changes',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'smarttwin-lan-tls-'));try{const a=certificates(dir,'192.168.0.100'),ca=new X509Certificate(a.ca),leaf=new X509Certificate(a.cert);assert(leaf.verify(ca.publicKey));assert.equal(leaf.checkIP('192.168.0.100'),'192.168.0.100');assert.equal(leaf.checkHost('localhost'),'localhost');const b=certificates(dir,'10.0.0.12');assert.equal(new X509Certificate(b.cert).checkIP('10.0.0.12'),'10.0.0.12');assert.equal(String(a.ca),String(b.ca));}finally{assert.equal(path.dirname(fs.realpathSync(dir)),fs.realpathSync(os.tmpdir()));fs.rmSync(dir,{recursive:true});}
});
