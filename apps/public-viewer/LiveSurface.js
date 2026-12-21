import {surfaceViewer} from '../../packages/scene-capture/PhotoSurface.mjs';
import {toScene} from '../../packages/scene-capture/ScanStructure.mjs';

// One rendering context per open camera. Only draw when a frame, framing or
// viewing angle changes. Bound textures independently of route length.
export function liveSurfaceView(canvas,session){
  let viewer,failed=false;
  function update(group){
    const source=group?.parts.filter(({part})=>part.triangles?.length&&part.uv);
    if(failed||!source?.length){viewer?.clear();return false;}
    try{
      viewer??=surfaceViewer(canvas);
      // Keep early landmarks while adding every recent observation.
      const limit=10,parts=source.length<=limit?source:[
        ...Array.from({length:5},(_,i)=>source[Math.floor(i*(source.length-5)/5)]),
        ...source.slice(-5)
      ];
      viewer.stream(group.parts[0].part,parts,({index,part,transform})=>{
        if(group.reconstructed)return {mesh:part,image:session.assets.get(session.shots[part.index]).small};
        const {basis=[[1,0,0],[0,1,0],[0,0,1]],x,y,z=0,scale}=transform;
        const mesh=toScene(part,{basis,offset:[x,y,z],scale});
        return {mesh,image:session.assets.get(session.shots[index+1]).small};
      });
      return true;
    }catch{
      viewer?.dispose();viewer=null;failed=true;
      return false;
    }
  }
  return {update,zoom:value=>viewer?.zoom(value),reset:()=>viewer?.reset(),dispose:()=>viewer?.dispose()};
}
