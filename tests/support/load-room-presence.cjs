'use strict';
const fs=require('node:fs'),path=require('node:path'),T=require('three');
const read=name=>fs.readFileSync(path.join(__dirname,'../../packages/tools/collaboration/src',name+'.js'),'utf8').replace(/^import .*;\r?\n/gm,'').replace(/^export \{.*\} from .*;\r?\n/gm,'').replace(/^export /gm,'').replace('default class','class');
const dom={createElement:()=>({width:0,height:0,getContext:()=>null})};
const {normalizeCabPose}=require('../../packages/tools/collaboration/shared/cab-pose.cjs');
const tracking=new Function('THREE','normalizeCabPose',read('AvatarTracking')+'\nreturn{validPose,validPresence,HAND_JOINTS,BODY_JOINTS,capturePresence,captureXRBody};')(T,normalizeCabPose);
const {validPose,validPresence,HAND_JOINTS,BODY_JOINTS}=tracking;
const {HUMAN_AVATARS,humanChoice}=new Function('THREE',read('HumanAvatarAssets')+'\nreturn{HUMAN_AVATARS,humanChoice};')(T);
const {normalizeAppearance,OUTFITS,GLOVE_SURFACES}=require('../../packages/tools/collaboration/shared/avatar-appearance.cjs');
const headgear=new Function('THREE',read('AvatarHeadgear')+'\nreturn{createHeadgear,measureHead,crownProfile,fitHair};')(T);
const wardrobe=new Function('THREE',read('AvatarWardrobe')+'\nreturn{createWardrobe,uniformColor};')(T);
const appearanceModule=new Function('THREE','normalizeAppearance','OUTFITS','GLOVE_SURFACES','wardrobe','headgear','const {createHeadgear,measureHead,crownProfile,fitHair}=headgear;const {createWardrobe,uniformColor}=wardrobe;\n'+read('HumanAvatarAppearance')+'\nreturn{createHumanAppearance};')(T,normalizeAppearance,OUTFITS,GLOVE_SURFACES,wardrobe,headgear);
const mask=new T.DataTexture(new Uint8Array([255,255,255]),1,1,T.RGBFormat),createHumanAppearance=(model,id,options={})=>appearanceModule.createHumanAppearance(model,id,{...options,loadMask:async()=>mask});
const renderSource=name=>fs.readFileSync(path.join(__dirname,'../../packages/render-three/src',name+'.js'),'utf8').replace(/^import .*;\r?\n/gm,'').replace(/^export /gm,'').replace('default class','class');
const XRHandPose=new Function('THREE',renderSource('XRHandPose')+'\nreturn XRHandPose;')(T);
const XRHandMesh=new Function('THREE','handMeshes','XRHandPose',renderSource('XRHandMesh')+'\nreturn XRHandMesh;')(T,require('../../packages/render-three/src/hand-meshes.json'),XRHandPose);
// Texture appearance is verified in Chrome. The Node adapter parses the real
// GLB hierarchy, mesh, skin and inverse-bind accessors without a GPU.
const exampleSource=name=>fs.readFileSync(require.resolve('three/examples/jsm/'+name+'.js'),'utf8').replace(/import\s*\{([\s\S]*?)\}\s*from\s*[^;]+;/g,(_,names)=>'const {'+names.replace(/Math as _Math/,'Math:_Math')+'}=THREE;').replace(/export \{ \w+ \};/,'');
const GLTFLoader=new Function('THREE','window',exampleSource('loaders/GLTFLoader')+'\nreturn GLTFLoader;')(T,{URL});
const SkeletonUtils=new Function('THREE',exampleSource('utils/SkeletonUtils')+'\nreturn SkeletonUtils;')(T);
async function acquireHuman(id){
 const bytes=fs.readFileSync(path.join(__dirname,'../../packages/tools/collaboration/assets/humans',id+'.glb')),size=bytes.readUInt32LE(12),json=JSON.parse(bytes.subarray(20,20+size)),bin=bytes.subarray(28+size);delete json.images;delete json.textures;for(const m of json.materials||[]){delete m.pbrMetallicRoughness.baseColorTexture;delete m.normalTexture;delete m.emissiveTexture;delete m.occlusionTexture;}
 const data=Buffer.from(JSON.stringify(json)),pad=Buffer.concat([data,Buffer.alloc((4-data.length%4)%4,32)]),glb=Buffer.alloc(28+pad.length+bin.length);glb.writeUInt32LE(0x46546c67,0);glb.writeUInt32LE(2,4);glb.writeUInt32LE(glb.length,8);glb.writeUInt32LE(pad.length,12);glb.writeUInt32LE(0x4e4f534a,16);pad.copy(glb,20);glb.writeUInt32LE(bin.length,20+pad.length);glb.writeUInt32LE(0x004e4942,24+pad.length);bin.copy(glb,28+pad.length);
 const asset=await new Promise((resolve,reject)=>new GLTFLoader().parse(glb.buffer.slice(glb.byteOffset,glb.byteOffset+glb.length),'',resolve,reject)),model=SkeletonUtils.clone(asset.scene);
 const materials=[];model.traverse(o=>{if(o.isMesh){o.material=o.material.clone();materials.push(o.material);}});
 return{model,release(){if(model.parent)model.parent.remove(model);materials.forEach(material=>material.dispose());asset.scene.traverse(o=>{if(o.geometry)o.geometry.dispose();if(o.skeleton&&o.skeleton.boneTexture)o.skeleton.boneTexture.dispose();});}};
}
const {createAvatarRig}=new Function('meeting','THREE','acquireHuman','humanChoice','XRHandMesh','HAND_JOINTS','BODY_JOINTS','createHumanAppearance','GLOVE_SURFACES',read('AvatarRig')+'\nreturn{createAvatarRig};')(require('../../packages/tools/collaboration/shared/meeting-seats.cjs'),T,acquireHuman,humanChoice,XRHandMesh,HAND_JOINTS,BODY_JOINTS,createHumanAppearance,GLOVE_SURFACES);
const LocalDriverAvatar=new Function('THREE','createAvatarRig','capturePresence','GLOVE_SURFACES',read('LocalDriverAvatar')+'\nreturn LocalDriverAvatar;')(T,createAvatarRig,tracking.capturePresence,GLOVE_SURFACES);
const {createFlightDrone}=require('../../packages/render-three/FlightDrone.js');
const {PresenceAvatar}=new Function('THREE','document','createAvatarRig','validPose','validPresence','createFlightDrone',read('PresenceAvatar')+'\nreturn{PresenceAvatar};')(T,dom,createAvatarRig,validPose,validPresence,createFlightDrone);
const {ROOM_AUDIO_CAPTURE,ROOM_AUDIO_PUBLISH,RoomAudioCheck}=new Function(read('RoomAudio')+'\nreturn{ROOM_AUDIO_CAPTURE,ROOM_AUDIO_PUBLISH,RoomAudioCheck};')();
const RoomScreenShare=new Function(read('RoomScreenShare')+'\nreturn RoomScreenShare;')();
const RoomPresentationView=new Function('THREE','spatialPanel','schema',read('RoomPresentationView')+'\nreturn RoomPresentationView;')(T,require('../../packages/render-three/src/SpatialPanel.cjs'),require('../../packages/tools/collaboration/shared/workshop.cjs'));
const RoomMedia=new Function('validPose','validPresence','ROOM_AUDIO_CAPTURE','ROOM_AUDIO_PUBLISH','RoomAudioCheck','RoomScreenShare',read('RoomMedia')+'\nreturn RoomMedia;')(validPose,validPresence,ROOM_AUDIO_CAPTURE,ROOM_AUDIO_PUBLISH,RoomAudioCheck,RoomScreenShare);
const RoomVisuals=new Function('THREE','validPose','productIdentity',read('RoomVisuals')+'\nreturn RoomVisuals;')(T,validPose,p=>p.sourceEntry&&p.sourceEntry.id||p.object.uuid);
const RemotePresentation=new Function('THREE','productIdentity',read('RemotePresentation')+'\nreturn RemotePresentation;')(T,p=>p.sourceEntry&&p.sourceEntry.id||p.object.uuid);
const workshopSchema=require('../../packages/tools/collaboration/shared/workshop.cjs');
const spatialPanel=require('../../packages/render-three/src/SpatialPanel.cjs');
const WorkshopVideoPlayback=require('../../packages/tools/collaboration/src/WorkshopVideoPlayback.js').default;
const renderSketch=require('../../packages/tools/collaboration/src/SketchRender.js');
const SketchPanel=require('../../packages/tools/collaboration/src/SketchPanel.js').default;
const {default:WorkshopMeasure,buildMeasure}=require('../../packages/tools/collaboration/src/WorkshopMeasure.js');
const WorkshopXRTools=require('../../packages/tools/collaboration/src/WorkshopXRTools.js').default;
const {createBench,placeBench,showBench}=require('../../packages/tools/collaboration/src/WorkshopBench.js');
const WorkshopView=new Function('CanvasStack','PaintLayer','rubMask','SurfaceInk','createBench','placeBench','showBench','buildMeasure','instrument','paintStroke','spatialStroke','THREE','spatialPanel','surfaces','WorkshopVideoPlayback',read('WorkshopView')+'\nreturn WorkshopView;')(require('../../packages/tools/collaboration/src/CanvasStack.js').default,require('../../packages/tools/collaboration/src/PaintLayer.js').default,renderSketch.rubMask,require('../../packages/tools/collaboration/src/SurfaceInk.js').default,createBench,placeBench,showBench,buildMeasure,renderSketch.instrument,renderSketch.paintStroke,renderSketch.spatialStroke,T,spatialPanel,workshopSchema.surfaces,WorkshopVideoPlayback);
const bindDesktopPanelPointer=require('../../packages/render-three/src/DesktopPanelPointer.cjs');
const WorkshopMonitorAddress=new Function('THREE','keyboard','spatialPanel',read('WorkshopMonitorAddress')+'\nreturn WorkshopMonitorAddress;')(T,require('../../packages/navigation-ui/spatial-keyboard.cjs'),spatialPanel);
const sculptBrush=require('../../packages/tools/collaboration/src/SculptBrush.js');
const RoomWorkshop=new Function('sculptBrush','BrushDynamics','Artwork','WorkshopMeasure','WorkshopXRTools','SketchPanel','THREE','schema','WorkshopView','bindDesktopPanelPointer','spatialPanel','demoWorkshopPanels','WorkshopMonitorAddress','capturePresence','const {startSculpt,sampleSculpt,finishSculpt,cancelSculpt}=sculptBrush;\n'+read('RoomWorkshop')+'\nreturn RoomWorkshop;')(sculptBrush,require('../../packages/tools/collaboration/src/BrushDynamics.js').default,require('../../packages/tools/collaboration/src/Artwork.js').default,WorkshopMeasure,WorkshopXRTools,SketchPanel,T,workshopSchema,WorkshopView,bindDesktopPanelPointer,spatialPanel,require('../../packages/project-model/shared/demo-workshop-panels.cjs'),WorkshopMonitorAddress,tracking.capturePresence);
const wristSource=fs.readFileSync(path.join(__dirname,'../../packages/navigation-ui/XRWristConsole.js'),'utf8').replace(/^import .*;\r?\n/gm,'').replace('export default class','class');
const XRWristConsole=new Function('THREE','spatial',wristSource+'\nreturn XRWristConsole;')(T,require('../../packages/navigation-ui/spatial-style.cjs'));
module.exports={RoomWorkshop,WorkshopView,XRWristConsole,workshopSchema,PresenceAvatar,LocalDriverAvatar,validPose,RoomMedia,RoomVisuals,RemotePresentation,createAvatarRig,createHumanAppearance,acquireHuman,HUMAN_AVATARS,XRHandMesh,ROOM_AUDIO_CAPTURE,ROOM_AUDIO_PUBLISH,RoomAudioCheck,RoomScreenShare,RoomPresentationView,...tracking};
