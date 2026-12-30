import {test} from 'node:test';
import assert from 'node:assert/strict';
import {lobbyFor,portalLayout} from '../../modules/lobbies.js';
import {moduleLibrary} from '../../apps/public-viewer/ModuleLibrary.mjs';
import {visits,egyptProject,egyptHall,accessibleVisits,cover} from '../../modules/turismo/projects/egipto/catalog.mjs';
import {canVisit} from '../../apps/public-viewer/ProjectPolicy.mjs';
import {createWelcomeNavigation} from '../../apps/public-viewer/WelcomeNavigation.mjs';
import {definitions,inventory,materialize,validateProjects,projectView,lockReason} from '../../packages/project-model/shared/library-rules.mjs';
import {publicFile} from '../../tooling/modules/distribution.mjs';

const source=moduleLibrary(lobbyFor('turismo'),{});
test('Egipto se publica solo en Turismo con una recepción y trece visitas distintas',()=>{
  assert.deepEqual(source.map(p=>p.id),['tour360','museo','egipto']);
  assert(!moduleLibrary(lobbyFor('artes'),{}).some(p=>p.id==='egipto'));
  const project=egyptProject();
  assert.equal(project.levels.length,14);
  assert.equal(project.levels[0].id,'lobby');
  assert.equal(new Set(visits.map(v=>v.id)).size,13);
  assert.equal(new Set(visits.map(v=>v.embed)).size,13);
  assert.equal(visits.filter(v=>v.provider==='Digital Giza · Mused').length,2);
  assert(visits.every(v=>/^https:\/\/(my\.matterport\.com\/show\/|mpembed\.com\/show\/|mused\.com\/es\/guided\/)/.test(v.embed)
    && v.guide && !v.url.includes('fbclid') && v.src.startsWith('https://')));
  assert(publicFile(cover,[{id:'sector.tourism'}]));
  assert(!publicFile(cover,[{id:'sector.arts'}]));
});

test('cada visita habilitada tiene una sola foto en la galería y las maquetas abren destinos disponibles',()=>{
  const {profile,slots}=egyptHall(visits);
  assert.deepEqual(profile.models.map(v=>v.id),['egipto-piramide','egipto-abu-simbel','egipto-menna']);
  assert.deepEqual(slots.map(v=>v.id),['egipto-piramide','egipto-menna','egipto-abu-simbel']);
  assert.equal(profile.gallery.rear.length,7);
  assert(!portalLayout(slots).doors.some(Boolean));
  assert.equal(profile.gallery.wideRear,true);
  assert.equal(profile.gallery.side.length,6);
  assert.equal(new Set(visits.map(v=>v.preview)).size,13);
  for(const v of visits){
    assert.equal(v.preview,'modules/turismo/projects/egipto/visitas/'+v.id.slice(7)+'.jpg');
    assert(publicFile(v.preview,[{id:'sector.tourism'}]));
    assert(!publicFile(v.preview,[{id:'sector.arts'}]));
  }
  for(let i=0;i<=visits.length;i++){
    const allowed=visits.slice(i).reverse();
    const hall=egyptHall(allowed);
    const {order,rear,side}=hall.profile.gallery;
    const cards=[...rear,...side];
    assert(!portalLayout(hall.slots).doors.some(Boolean));
    assert.deepEqual(order,allowed.map(v=>v.id));
    assert.deepEqual(cards.map(v=>v.id).sort(),[...order].sort());
    assert(hall.profile.models.every(v=>!v||hall.slots.includes(v)));
    assert(rear.length<=7 && side.length<=6);
  }
});

test('el selector y las galerías respetan niveles ocultos, acceso por lobby y misiones',()=>{
  const rows=definitions(source),row=rows[2];
  row.mode='lobby';
  row.levels[2].hidden=true;
  const resolve=()=>materialize(source,projectView(validateProjects(rows,inventory(source)),()=>false))[2];
  let project=resolve();
  assert(!project.template);
  assert(lockReason(project,project.levels[1],false));
  assert(canVisit(project,project.levels[1].id));
  row.mode='missions';
  Object.assign(row.levels[1],{task:'Observa las figuras',answer:'tres'});
  row.levels[3].min=10;
  project=resolve();
  const list=accessibleVisits(project,id=>canVisit(project,id));
  assert.equal(list.length,10);
  assert.deepEqual(list,visits.slice(3));
  const {profile,slots}=egyptHall(list);
  const {rear,side}=profile.gallery;
  assert([...rear,...side].every(d=>list.includes(d)));
  assert(slots.every(d=>list.includes(d)));
  assert(!portalLayout(slots).bubbles.some(Boolean));
  assert.equal(portalLayout(egyptHall([]).slots).doors.filter(Boolean).length,0);
  assert.deepEqual(accessibleVisits({levels:[{id:'otro',url:'https://invalid.test'},{id:visits[1].id,embed:'unsafe'}]},()=>true),[visits[1]]);
  row.hidden=true;
  assert.equal(resolve(),undefined);
});

test('al recargar Egipto se conserva el proyecto y no se acepta una URL arbitraria',async()=>{
  const loads=[];
  let route;
  const nav=createWelcomeNavigation({demoIds:['original-hall'],showScreen(){},stopDemo(){},writeHistory:hash=>route=hash,
    startDemo:(_,id,profile,local,standard,selection)=>{loads.push([id,profile.id,selection.project]);return {};}});
  await nav.initial('#demostracion/turismo/egipto');
  assert.equal(route,'#demostracion/turismo/egipto');
  await nav.initial('#demostracion/artes/egipto');
  await nav.initial('#demostracion/turismo/egipto/https://invalid.test');
  assert.deepEqual(loads,[['original-hall','turismo','egipto']]);
  await nav.dispose();
});
