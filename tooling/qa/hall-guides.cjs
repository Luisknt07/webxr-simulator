'use strict';
const assert=require('node:assert/strict');

// Look at every authored stop in the standard gallery. A card must actually
// become the active ray target, even after several visits to other modules.
async function checkHallGuides(b){
  const result=await b.call(async()=>{
    const c=smartTwinViewer.context,root=c.editorRoots.hall;
    const rig=c.cameraRig,cam=c.camera;
    const start=rig.position.clone(),heading=cam.quaternion.clone();
    const missed=[],seen=[];
    const settle=()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done())));
    try {
      for(let i=0;i<16;i++){
        const node=root.getObjectByName('infopanel'+String(i).padStart(3,'0'));
        const config=node?.userData.editorDefaultBehaviors?.find(item=>item.type==='info');
        const label=root.getObjectByName('Información · '+config?.title);
        if(!config||!label){missed.push(node?.name||String(i));continue;}
        const target=label.getWorldPosition(start.clone());
        const approach=target.clone().set(1-target.x,0,-target.z).normalize();
        rig.position.copy(target).addScaledVector(approach,1.38).setY(.002);
        rig.updateWorldMatrix(true,true);
        cam.lookAt(target);c.resetCollisionPose();
        await settle();
        if(label.visible && label.material.map?.image?.width &&
            label.userData.guideActions?.includes('Ampliar') &&
            c.raycontrol.currentStates.some(s=>s.colliderMesh?.includes?.(label)))seen.push(node.name);
        else missed.push(config.title);
      }
    } finally {
      rig.position.copy(start);cam.quaternion.copy(heading);
      rig.updateWorldMatrix(true,true);c.resetCollisionPose();await settle();
    }
    return {missed,seen};
  });
  assert.deepEqual(result.missed,[]);
  assert.equal(new Set(result.seen).size,16);
}
module.exports={checkHallGuides};
