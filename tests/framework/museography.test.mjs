import {test} from 'node:test';
import assert from 'node:assert/strict';
import {museumProject,stops,groupRooms,museumDoors,validTour} from '../../packages/museography/catalog.mjs';
import {lobbyFor,portalLayout} from '../../modules/lobbies.js';
import {moduleLibrary} from '../../apps/public-viewer/ModuleLibrary.mjs';
import {definitions,inventory,materialize,validateProjects,projectView} from '../../packages/project-model/shared/library-rules.mjs';
import {createWelcomeNavigation} from '../../apps/public-viewer/WelcomeNavigation.mjs';
import {publicFile} from '../../tooling/modules/distribution.mjs';
import furniture from '../../packages/museography/furniture.cjs';

test('el museo convive con los recorridos y conserva su propia recepción tras administrar',()=>{
  const source=moduleLibrary(lobbyFor('turismo'),{});
  assert.deepEqual(source.map(p=>p.id),['tour360','museo','egipto']);
  const rows=validateProjects(definitions(source),inventory(source));
  const [tour,museum]=materialize(source,projectView(rows,()=>false));
  assert.notEqual(tour.src,museum.src);
  assert.equal(museum.levels[0].title,'Lobby y recepción');
  assert.equal(museum.levels.length,8);
  assert.equal(museum.template,false);
  assert(!museumProject(false).levels.some(l=>l.id==='museo-panorama'));
  assert.equal(materialize(source,projectView(rows.slice(0,1),()=>false)).length,1);
  for(const stop of stops){
    assert(stop.answers[stop.correct]);
    assert.deepEqual(Object.keys(stop.narration),['es','en','pt']);
    const {doors,bubbles}=portalLayout(museumDoors(stops,stop.id));
    assert(!bubbles.some(Boolean));
    assert.equal(new Set(doors.map(d=>d.id)).size,3);
    assert(doors.every(d=>d.id!==stop.id));
  }
});
test('una sala no concede acceso a niveles ocultos o sujetos a misiones',()=>{
  const rows=definitions([museumProject()]);
  rows[0].mode='missions';
  Object.assign(rows[0].levels[2],{task:'Prueba',answer:'código'});
  rows[0].levels[3].hidden=true;
  const rooms=groupRooms(projectView(rows,()=>false));
  const ids=rooms.map(s=>s.id);
  assert(validTour({id:'museo-historia',era:0},ids));
  for(const id of ['museo-pinturas','museo-arqueologia','otra-sala'])assert(!validTour({id,era:1},ids));
  for(const era of [-1,null,4,1.5])assert(!validTour({id:'lobby',era},ids));
  assert.deepEqual(groupRooms([]),[]);
  assert.deepEqual(museumDoors([stops[0]],'lobby'),[undefined,undefined,undefined]);
});
test('el enlace del museo preserva el proyecto de Turismo al recargar',async()=>{
  let url,chosen;
  const nav=createWelcomeNavigation({demoIds:['original-hall'],showScreen(){},stopDemo(){},
    writeHistory:hash=>url=hash,startDemo:(_,id,p,local,standard,selection)=>{chosen=[id,p.id,selection.project];return {};}});
  await nav.initial('#demostracion/turismo/museo');
  assert.deepEqual(chosen,['original-hall','turismo','museo']);
  assert.equal(url,'#demostracion/turismo/museo');
});
test('el mobiliario usa primitivas editables y las portadas se distribuyen solo con Turismo',()=>{
  for(const kind of ['case','pedestal','frame']){
    const parts=furniture.parts(kind);
    assert(parts.length>=4);
    for(const part of parts){
      assert(part.scale.every(n=>n>0));
      assert.match(part.type,/^(box|cylinder)$/);
    }
  }
  for(const level of museumProject().levels){
    assert(publicFile(level.src,[{id:'sector.tourism'}]));
    assert(!publicFile(level.src,[{id:'sector.arts'}]));
  }
});
