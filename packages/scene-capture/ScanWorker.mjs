import {previewDepth} from './PreviewDepth.mjs';
import {packWindow} from './ScanRoutes.mjs';

// A single worker processes one three-view window at a time. Closing a
// project terminates it and leaves unprocessed references in the draft.
self.onmessage=async({data:frames})=>{
  try{
    const result=packWindow(await previewDepth(frames,new AbortController().signal));
    self.postMessage(result,[result.positions.buffer,result.rgb.buffer]);
  }catch(error){
    // If two shots have the same format, point to the odd one out.
    const shapes=frames.map(f=>f.width+'x'+f.height);
    const odd=shapes.findIndex(shape=>shapes.filter(x=>x===shape).length===1);
    if(new Set(shapes).size===2&&odd!==-1){
      self.postMessage({error:'Formato distinto. Elimina esta foto y repítela con la orientación y el zoom anteriores.',odd});
    }else self.postMessage({error:error.message});
  }
};
