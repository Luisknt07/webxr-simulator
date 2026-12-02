import assert from 'node:assert/strict';
import test from 'node:test';
import {createRequire} from 'node:module';

const require = createRequire(import.meta.url);
const native = require('../support/load-practice-scenes.cjs')();
const ledger = rows => rows.map(({contextKey,position,...stock}) => stock);

test('each CEDI level mounts only its operation while preserving stock identities and wall tools', () => {
  for (const code of ['CEDI-01','CEDI-02','CEDI-03','CEDI-04','CEDI-05']) {
    const preview = native.fixture(), play = native.fixture();
    try {
      const options = {caseId:'A', mode:'manual', difficulty:1};
      const full = native.buildConfigurablePracticeScene(preview.document,'hall',code,options);
      const active = native.buildConfigurablePracticeScene(play.document,'hall',code,{...options,operationOnly:true});
      const context = active.manifest.cediContext, operation = context.operation;
      assert.equal(full.manifest.cediContext.operation,null);
      assert(context.entries.every(row => !row.interactive),code);
      if(code==='CEDI-01')assert(context.entries.some(row=>!operation.zones.includes(row.zone)),'Receiving keeps the other departments visible as static scenery');
      else assert(context.entries.every(row=>operation.zones.includes(row.zone)),code);
      assert(context.entries.length < full.manifest.cediContext.entries.length,code);
      assert.deepEqual(ledger(context.inventory),ledger(full.manifest.cediContext.inventory),code);
      assert.deepEqual(active.manifest.operatingData.inventoryLocations,full.manifest.operatingData.inventoryLocations,code);
      assert.equal(active.manifest.productIds.length,full.manifest.productIds.length,code);
      assert.equal(active.manifest.executionRoute.origin,operation.from);
      assert.equal(active.manifest.executionRoute.destination,operation.to);
      assert(active.manifest.executionRoute.points.length >= 2);
      assert(active.manifest.validation.rv.triangles < full.manifest.validation.rv.triangles * .55,code);
      const schema = native.schema.workshop.surfaces;
      const tools = active.objects.filter(obj => obj.userData.editorDescriptor?.type === schema.descriptorType);
      assert.equal(tools.length,2,code);
      play.root.updateWorldMatrix(true,true);
      play.ctx.collisionWorld.setRoom('hall');
      for (const kind of ['board','browser']) {
        const type=schema.kinds[kind].type;
        const tool = tools.find(obj => play.document.getBehaviors(obj).some(row => row.type === type));
        assert(tool,code+' '+kind);
        const {THREE:T}=native, config=play.document.getBehaviors(tool).find(row=>row.type===type);
        const direction=tool.getWorldDirection(new T.Vector3()).negate(),obstacles=[];
        const vicinity=new T.Box3().setFromCenterAndSize(tool.position,new T.Vector3(3.5,3.1,config.width+.3));
        for(const root of active.objects)root.traverseVisible(mesh=>{
          if(mesh.isMesh&&vicinity.intersectsBox(new T.Box3().setFromObject(mesh)))obstacles.push(mesh);
        });
        const eye=tool.localToWorld(new T.Vector3(0,0,1.1));
        assert(play.ctx.collisionWorld.canOccupyCapsule(eye,{radius:.25,height:1.6,eyeHeight:1.6}),code+' standing access to '+kind);
        for(const x of [-config.width/2+.02,0,config.width/2-.02])for(const y of [-.98,0,.85]){
          const origin=tool.localToWorld(new T.Vector3(x,y,1.1)),hit=new T.Raycaster(origin,direction,0,1.18).intersectObjects(obstacles,false)[0];
          assert(hit&&Math.abs(hit.distance-1.1)<.01,code+' '+kind+' requires a clear view and physical wall backing at '+[x,y]+'; nearest surface '+hit?.distance);
        }
      }
    } finally {
      native.releaseGeometry(preview);
      native.releaseGeometry(play);
    }
  }
});
