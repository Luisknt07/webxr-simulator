import {drawPracticeLayout} from '../../modules/logistica-industrial/practices/ui/PracticeLayoutCanvas.js';

// The order describes processing stations. Driving directions remain on the forklift map.
const stops = {
  receiving: [
    ['unload','Leer los pallets'],
    ['rack','Ubicar']
  ],
  packing: [
    ['table','Mesa · leer y empacar'],
    ['floor','Pallet · agrupar cajas'],
    ['rack','Almacenar']
  ],
  dispatch: [
    ['belt','Banda · admitir cajas'],
    ['robot','Robot · paletizar'],
    ['pickup','Recoger'],
    ['ship','Expedir']
  ]
};

export function drawDemoStationPlan(ctx,terminal,route,{x=0,y=0,width=600,height=230}={}) {
  const op=terminal.operations, runtime=op.simulation, refs=op.refs(), records=[...runtime.records.values()];
  const rack=refs.rack?.components.palletQueue.config;
  const labels={rack:rack && rack.rackAisleCode+'/'+rack.rackRowCode,
    unload:refs.dock?.object.name, pickup:refs.pickup?.object.name, ship:refs.dispatch?.object.name};
  const stations={
    unload:refs.dock,
    table:records.find(r=>r.components.warehouseScanner),
    floor:runtime.records.get(runtime.packingChallenge?.stationId),
    rack:refs.rack, belt:op.receptionBelt(), robot:refs.robot, pickup:refs.pickup, ship:refs.dispatch
  };
  const objects=new Map(), rows=[], points=[];
  const bounds={minX:Infinity,maxX:-Infinity,minZ:Infinity,maxZ:-Infinity};
  for(const record of Object.values(stations)){
    if(!record)continue;
    const object=record.object;
    object.updateWorldMatrix(true,false);
    const m=object.matrixWorld.elements;
    bounds.minX=Math.min(bounds.minX,m[12]-2);bounds.maxX=Math.max(bounds.maxX,m[12]+2);
    bounds.minZ=Math.min(bounds.minZ,m[14]-2);bounds.maxZ=Math.max(bounds.maxZ,m[14]+2);
    objects.set(record.id,object);
  }
  for(const [index,[key,label]] of stops[route].entries()){
    const record=stations[key];if(!record)continue;
    const m=record.object.matrixWorld.elements;
    rows.push({objectId:record.id,alias:String(index+1),name:labels[key] ? labels[key]+' · '+label : label,role:key==='robot'?'robot':'source'});
    points.push([m[12],m[14]]);
  }
  const camera=terminal.ctx.camera;
  const viewer=terminal.ctx.vrMode && camera ? terminal.ctx.renderer?.xr?.getCamera?.(camera)||camera : camera;
  if(viewer){
    objects.set('viewer',viewer);
    rows.push({objectId:'viewer',alias:'Tú',name:'Tu posición',role:'vehicle'});
  }
  const layout={plan:{},editor:{document:{getObject:id=>objects.get(id)}},manifest:{
    layoutElements:rows,executionRoute:{points,referenceOnly:true}
  }};
  // A single canvas renderer serves both the desktop tablet and the XR texture.
  ctx.save();
  ctx.translate(x,y);ctx.scale(width/600,height/230);
  drawPracticeLayout(ctx,layout,{width:600,height:230,siteBounds:Number.isFinite(bounds.minX)?bounds:undefined,
    legendTitle:'Orden de trabajo',caption:'Secuencia entre puestos · Sigue los pasillos señalizados.'});
  ctx.restore();
  return rows.map(row=>row.alias+' · '+row.name).join('. ');
}
