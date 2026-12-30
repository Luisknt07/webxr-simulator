import assert from 'node:assert/strict';
import test from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import {layoutFor} from '../../packages/tools/collaboration/shared/meeting-seats.cjs';
import {createMeetingPlan} from '../../apps/api/server/meeting-plan.cjs';

function fixture(t){
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  db.exec("CREATE TABLE studio_rooms (id TEXT PRIMARY KEY); INSERT INTO studio_rooms VALUES ('hall1')");
  const room={id:'hall1',host_id:'host',room_id:'hall',state:'{"lobby":"industria"}'};
  const manager=createMeetingPlan(db,10,60);
  const ids=['host',...Array.from({length:59},(_,i)=>'p'+i)];
  const sync=(n,action,actor='host')=>manager.sync(room,ids.slice(0,n),actor,action);
  return {sync,manager,room,ids};
}

test('Los puestos dejan espacio para la cápsula y la mesa crece por etapas',()=>{
  for(const [n,size,format] of [[1,4,'table'],[4,4,'table'],[5,6,'table'],[7,10,'table'],[10,10,'table'],
    [11,20,'u'],[20,20,'u'],[21,24,'rows'],[50,56,'rows'],[60,64,'rows']]){
    const layout=layoutFor(n);
    assert.equal(layout.clear,n>1);
    assert.equal(layout.seats.length,size);
    assert.equal(layout.format,format);
    for(const [i,seat] of layout.seats.entries()){
      for(const p of layout.seats.slice(0,i))assert(Math.hypot(p.x-seat.x,p.z-seat.z)>.76);
      for(const t of layout.tables){
        const dx=Math.max(0,Math.abs(seat.x-t.x)-t.w/2);
        const dz=Math.max(0,Math.abs(seat.z-t.z)-t.d/2);
        assert(Math.hypot(dx,dz)>.35);
      }
    }
  }
});

test('Asignación compartida, permisos, atril, cambio de puesto y salida voluntaria',t=>{
  const {sync,manager,room}=fixture(t);
  assert.equal(sync(2).limit,10);
  const reserved=sync(2,{action:'sit',index:2});
  assert.throws(()=>sync(2,{action:'sit',index:2},'p0'),/ocupado/);
  assert.throws(()=>sync(2,{action:'configure',limit:60,mode:'auto'},'p0'),/anfitrión/);
  assert.equal(sync(2).revision,reserved.revision);
  assert.equal(sync(10).indices.host,2);
  assert.equal(new Set(Object.values(sync(10).indices)).size,10);
  assert.throws(()=>sync(10,{action:'change'}),/ocupados/);
  sync(10,{action:'present'},'p1');
  assert.throws(()=>sync(10,{action:'present'}),/atril/);
  assert.notEqual(sync(10,{action:'change'}).indices.host,2);
  sync(10,{action:'configure',limit:60,mode:'auto'});
  assert.equal(manager.limit(room),60);
  assert.equal(sync(60).indices.p1,-1);
  assert.throws(()=>sync(60,{action:'configure',limit:10,mode:'auto'}),/aforo/);
  sync(60,{action:'stand'},'p0');
  const small=sync(2);
  assert.equal(small.indices.p0,-1);
  assert.equal(small.presenter,undefined);
  assert(small.indices.host>=0&&small.indices.host<4);
  assert.deepEqual(Object.keys(small.indices).sort(),['host','p0']);
  assert.equal(manager.sync({...room,id:'other',state:'{"lobby":"turismo","museum":{}}'},['host']),undefined);
});

test('La distribución conserva usuarios únicos al crecer y reducirse hasta 60',t=>{
  const {sync}=fixture(t);
  sync(1,{action:'configure',limit:60,mode:'auto'});
  for(const n of [5,6,7,8,9,10,11,20,21,30,50,51,60,30,20,10,6,4,1]){
    const state=sync(n),occupied=Object.values(state.indices);
    assert.equal(new Set(occupied).size,n);
    assert(occupied.every(index=>index>=0&&index<layoutFor(n).seats.length));
    assert.equal(sync(n).revision,state.revision);
  }
});
