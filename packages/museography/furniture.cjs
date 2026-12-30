'use strict';
// Relative dimensions in metres for both the catalogue preview and the
// editable assembly. All pieces remain ordinary editor primitives.
const ink='#192e36',metal='#bf9559',linen='#e9ddc8';
function parts(kind){
  const out=[];
  function add(name,color,x,y,z,w,h,d,type='box'){
    out.push({name,color,type,position:[x,y,z],scale:[w,h,d]});
  }
  if(kind==='pedestal'){
    add('Pedestal · Cuerpo',ink,0,.49,0,.74,.88,.74,'cylinder');
    add('Pedestal · Zócalo',metal,0,.04,0,.81,.08,.81,'cylinder');
    add('Pedestal · Aro',metal,0,.945,0,.75,.03,.75,'cylinder');
    add('Pedestal · Cubierta',linen,0,.98,0,.82,.04,.82,'cylinder');
  }else if(kind==='case'){
    add('Vitrina · Base',ink,0,.4,0,1.32,.8,.78);
    add('Vitrina · Bandeja',linen,0,.83,0,1.34,.06,.8);
    add('Vitrina · Fondo',ink,0,1.36,-.385,1.31,1,.025);
    for(const x of [-.64,.64])for(const z of [-.37,.37])add('Vitrina · Perfil',metal,x,1.36,z,.029,1,.029);
    const glass=(name,x,z,w,d)=>{
      add('Vitrina · Vidrio '+name,'#bce4ec',x,1.36,z,w,1,d);
      out[out.length-1].glass=true;
    };
    glass('frontal',0,.37,1.25,.008);
    glass('izquierdo',-.64,0,.008,.71);
    glass('derecho',.64,0,.008,.71);
    add('Vitrina · Cubierta',ink,0,1.9,0,1.34,.08,.8);
    add('Vitrina · Cornisa',metal,0,1.86,.396,1.33,.026,.016);
  }else if(kind==='frame'){
    add('Marco · Trasera',ink,0,1.55,0,1.56,1.08,.035);
    for(const x of [-.76,.76])add('Marco · Lateral',metal,x,1.55,.038,.05,1.08,.046);
    for(const y of [1.035,2.065])add('Marco · Moldura',metal,0,y,.038,1.47,.05,.046);
  }else throw Error('Mobiliario de museo desconocido.');
  return out;
}
module.exports={parts};
