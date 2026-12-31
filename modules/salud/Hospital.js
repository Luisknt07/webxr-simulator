import * as T from 'three';
import {canvasMap,color} from './RoomKit.js';

const white='#f2f4ef',pearl='#d6e0df',steel='#a1b4bc/metal',ink='#223846',teal='#198585',
  jade='#297279',linen='#cedfe4/cloth',oak='#dfa978/oak',lamp='#fff4dc/lit';

function casters(k,node,x,z,r=.068){
  const {cyl,box}=k;
  cyl(node,steel,x,.167,z,.033,.13);
  box(node,pearl,x,.117,z,.096,.082,.109,.022);
  for(const s of [-1,1]){
    cyl(node,ink,x+s*.039,r,z,r,.031).rotation.z=Math.PI/2;
    cyl(node,steel,x+s*.055,r,z,r*.66,.016).rotation.z=Math.PI/2;
  }
  k.shadow(node,x,z,.36,.26);
}
function bed(k){
  const {root,group,box,shadow,tube,cyl,solid,pick,batch}=k;
  const base=group(root,0,0,-.13);
  base.name='Cama articulada';
  shadow(base,0,0,2.26,3.67);
  for(const s of [-1,1]){
    for(const e of [-1,1]){
      casters(k,base,s*.42,e*.79);
      box(base,s===1?teal:'#dd634f',s*.46,.162,e*.85,.078,.029,.13,.013);
      box(base,steel,s*.34,.399,e*.14,.063,.078,.93,.018).rotation.x=e*.41;
      cyl(base,ink,s*.375,.396,e*.14,.047,.024).rotation.z=Math.PI/2;
    }
    box(base,pearl,0,.222,s*.79,1.02,.105,.22,.04);
    box(base,steel,s*.31,.237,0,.115,.093,1.73,.025);
  }
  box(base,white,0,.22,0,.51,.13,1.39,.043);
  box(base,ink,0,.568,0,1.08,.115,2.19,.046);
  box(base,pearl,0,.619,0,1.13,.08,2.21,.029);
  box(base,white,0,.745,.436,1.07,.187,1.27,.069);
  const back=group(base,0,.65,-.192);back.name='Respaldo';
  box(back,pearl,0,.01,-.43,1.06,.065,.92,.02);
  pick(box(back,white,0,.128,-.44,1.07,.183,.89,.068),'bed');
  box(back,linen,0,.294,-.603,.857,.161,.414,.08);
  box(back,white,0,.307,-.603,.861,.016,.42,.008);
  box(back,linen,0,.376,-.603,.63,.022,.247,.011);
  // Draped bedspread, continuous around both edges.
  const fabric=new T.PlaneBufferGeometry(1.385,1.04,72,50);
  fabric.rotateX(-Math.PI/2);
  const v=fabric.attributes.position;
  for(let i=0;i<v.count;i++){
    const x=v.getX(i),z=v.getZ(i),drop=Math.max(0,Math.abs(x)-.502);
    const wrinkle=.005*Math.sin(36*x+8*z)+.003*Math.sin(75*x-5*z)+.006*Math.sin(21*x-7*z);
    v.setXYZ(i,x-Math.sign(x)*drop*.74,wrinkle-drop+.036*Math.cos(3*x),z);
  }
  fabric.computeVertexNormals();
  const blanket=k.mesh(base,fabric,'#63b4bf/cloth',0,.884,.5);
  blanket.material.side=T.DoubleSide;pick(blanket,'bed');
  box(base,'#ade0df/cloth',0,.928,.037,1.10,.052,.175,.024);
  for(const s of [-1,1]){
    box(base,white,0,.698,s*1.135,1.16,.314,.09,.04);
    box(base,teal,0,.767,s*1.183,.883,.112,.024,.012);
    for(const x of [-.479,.479])box(base,white,x,.939,s*1.135,.2,.248,.09,.042);
    box(base,white,0,1.051,s*1.135,1.15,.103,.096,.043);
    for(const e of [-1,1]){
      const z=e*.512;
      box(base,pearl,s*.568,.855,z,.076,.31,.856,.037);
      box(base,white,s*.608,.87,z,.05,.244,.795,.024);
      tube(base,white,[[s*.571,.926,z-.34],[s*.571,1.09,z-.33],[s*.571,1.123,z],[s*.571,1.09,z+.33],[s*.571,.926,z+.34]],.032);
      box(base,teal,s*.609,.691,z,.057,.064,.185,.018);
      if(e<0){
        pick(box(base,ink,s*.636,.87,z,.025,.15,.31,.012),'bed');
        for(let i=-1;i<=1;i++)cyl(base,i===1?teal:pearl,s*.655,.875,z+i*.083,.027,.014).rotation.z=Math.PI/2;
      }
    }
  }
  const map=canvasMap(512,128,(g,w,h)=>{
    g.fillStyle='#103347';g.fillRect(0,0,w,h);
    g.font='600 54px Segoe UI';g.fillStyle='#d1fff2';g.fillText('↕   Respaldo',83,82);
  });
  pick(k.panel(base,map,0,.761,1.198,.398,.1),'bed');
  solid(0,.42,-.13,1.32,.86,2.47);
  batch(base);batch(back);
  return t=>{back.rotation.x=.056+t*.685;};
}

function vitals(k){
  const {group,root,box,cyl,pick,panel,tube,solid,batch}=k;
  const stand=group(root,-1.07,0,-1.09);
  stand.rotation.y=.39;
  stand.name='Monitor multiparámetro · simulación';
  box(stand,white,0,.1,0,.68,.12,.58,.048);
  box(stand,pearl,0,.502,0,.66,.755,.557,.035);
  box(stand,white,0,.916,0,.73,.064,.62,.025);
  for(let i=0;i<3;i++){
    box(stand,i===2?teal:white,0,.28+i*.225,.287,.607,.208,.043,.012);
    box(stand,steel,0,.326+i*.225,.326,.293,.025,.051,.01);
  }
  box(stand,ink,0,.972,0,.51,.053,.26,.022);
  box(stand,steel,0,1.138,0,.082,.307,.075,.02);
  box(stand,white,0,1.39,0,.777,.571,.17,.056);
  box(stand,ink,0,1.39,.081,.745,.53,.044,.02);
  for(let i=0;i<5;i++)box(stand,i===0?teal:steel,-.253+i*.085,1.174,.107,.06,.027,.012,.006);
  cyl(stand,teal,.283,1.18,.115,.043,.032).rotation.x=Math.PI/2;
  tube(stand,white,[[-.23,1.65,0],[-.194,1.746,0],[.194,1.746,0],[.23,1.65,0]],.022);
  tube(stand,ink,[[.347,1.33,0],[.393,1.03,-.15],[.295,.998,-.242],[.221,1.31,-.226]],.011);
  k.shadow(stand,0,0,1.24,.96);solid(-1.07,.48,-1.09,.8,.96,.78);
  const map=canvasMap(768,440);
  map.minFilter=T.LinearFilter;map.generateMipmaps=false;
  pick(panel(stand,map,0,1.426,.105,.669,.383),'monitor');
  batch(stand);
  const g=map.image.getContext('2d');
  const pulse=(x,p,w)=>Math.exp(-Math.pow((x-p)/w,2));
  return time=>{
    g.fillStyle='#06121a';g.fillRect(0,0,768,440);
    g.font='bold 25px Segoe UI';g.fillStyle='#b1c6cf';g.fillText('04     /     MONITORIZACIÓN                       SIMULACIÓN',22,35);
    for(let j=0;j<3;j++){
      const y=136+122*j;
      g.fillStyle=g.strokeStyle=['#62f495','#4bddff','#ffcd72'][j];g.lineWidth=3;
      g.font='bold 24px Segoe UI';g.fillText(['ECG    II','SpO₂','RESP'][j],22,y-54);
      g.font='600 79px Segoe UI';g.fillText([72,98,16][j],595,y+13);
      g.beginPath();
      for(let i=0;i<520;i++){
        const t=(i/151+time*1.2)%1;
        const v=j===0?9*pulse(t,.15,.041)-10*pulse(t,.31,.015)+64*pulse(t,.34,.014)-18*pulse(t,.37,.018)+17*pulse(t,.62,.069):
          j===1?41*pulse(t,.34,.143)+14*pulse(t,.61,.083):22*Math.sin(6.28*(i/427+time*16/60));
        g.lineTo(25+i,y-v);
      }
      g.stroke();
    }
    map.needsUpdate=true;
  };
}

function infusion(k){
  const {root,group,cyl,box,tube,pick,shadow,solid,batch}=k;
  const iv=group(root,.999,0,-.927);
  iv.name='Soporte y bomba de infusión';
  cyl(iv,steel,0,1.09,0,.016,1.82);
  cyl(iv,steel,0,.51,0,.029,.69);
  cyl(iv,ink,0,.846,0,.041,.06);
  for(let i=0;i<5;i++){
    const foot=group(iv);foot.rotation.y=i*2*Math.PI/5;
    box(foot,steel,0,.161,.11,.046,.04,.245,.012);
    cyl(foot,ink,0,.088,.204,.046,.035).rotation.z=1.57;
  }
  shadow(iv,0,0,.83,.83);
  tube(iv,steel,[[-.186,2.04,0],[-.16,1.99,0],[-.12,2.03,0],[0,2.03,0],[.12,2.03,0],[.16,1.99,0],[.186,2.04,0]],.009);
  const clear=new T.MeshPhongMaterial({color:color('#b4f4ff'),transparent:true,opacity:.56,shininess:64});
  pick(box(iv,clear,-.16,1.828,0,.165,.29,.085,.036),'iv');
  box(iv,'#83b5c7',-.16,1.783,0,.14,.164,.059,.027);
  box(iv,white,-.16,1.83,.046,.118,.107,.005);
  for(let i=0;i<5;i++)box(iv,ink,-.165,1.799+.013*i,.05,.089-(i%2)*.018,.004,.002);
  cyl(iv,white,-.16,1.669,0,.014,.06);
  tube(iv,'#a2bcc2',[[-.16,1.65,0],[-.217,1.39,.06],[-.164,1.159,.129],[0,1.201,.09],[.129,1.13,.064],[.025,.721,-.055],[-.062,.68,-.076],[0,1.11,0]],.005);
  pick(box(iv,pearl,0,1.232,.053,.238,.169,.158,.02),'iv');
  box(iv,ink,0,1.251,.136,.196,.086,.011,.005);
  for(let i=0;i<5;i++)box(iv,i===0?teal:steel,-.08+i*.04,1.176,.137,.027,.016,.008);
  const status=box(iv,'#8affc8/lit',0,1.257,.143,.145,.012,.002);
  solid(.999,.71,-.927,.42,1.42,.44);batch(iv);
  return t=>{status.material.color.copy(color(t?'#88ffbc':'#ffa462'));};
}

function architecture(k){
  const {root,group,box,cyl,panel,sign,tube,solid,batch}=k;
  const space=group(root);
  space.name='Unidad hospitalaria 04';
  for(let i=-4;i<=4;i++){
    box(space,pearl,i,3.981,0,.012,.02,10);
    box(space,pearl,0,3.981,i,10,.02,.012);
  }
  for(const s of [-1,1])for(const e of [-1,1]){
    box(space,steel,1.65*s,3.968,2*e,1.52,.06,.62,.028);
    box(space,'#f7ffff/lit',1.65*s,3.932,2*e,1.45,.04,.55,.018);
  }
  // Headwall, service raceway with individual gas terminals and electrical outlets.
  box(space,'#d9e3e0',0,1.96,-2.16,6.12,3.92,.25);
  box(space,ink,0,.092,-2,6.12,.18,.09);
  box(space,oak,0,1.71,-2.0,3.98,3.41,.088);
  for(const x of [-1.88,-1.26,-.64,0,.64,1.26,1.88])box(space,'#997555',x,1.7,-1.953,.009,3.39,.007);
  box(space,steel,0,2.51,-1.919,3.97,.097,.156,.014);
  box(space,lamp,0,2.462,-1.86,3.91,.024,.081);
  box(space,white,0,1.43,-1.9,3.98,.315,.117,.025);
  box(space,steel,0,1.211,-1.91,3.98,.059,.179,.016);
  box(space,teal,0,1.578,-1.835,3.91,.018,.033);
  box(space,teal,0,2.036,-1.918,.895,.446,.053,.023);
  sign(space,'UNIDAD    /    04',0,2.036,-1.886,.805,.213);
  for(let i=0;i<4;i++){
    const x=-.39+i*.26;
    cyl(space,steel,x,1.424,-1.818,.074,.046).rotation.x=1.57;
    cyl(space,[teal,'#f2c653',ink,white][i],x,1.424,-1.792,.055,.042).rotation.x=1.57;
    cyl(space,ink,x,1.424,-1.769,.023,.029).rotation.x=1.57;
  }
  for(const side of [-1,1]){
    for(let i=0;i<4;i++){
      const x=side*(.721+i*.208);
      box(space,pearl,x,1.42,-1.83,.143,.152,.039,.013);
      for(const d of [-1,1])box(space,ink,x+d*.027,1.427,-1.804,.012,.032,.013);
    }
    box(space,white,side*2.23,2,-1.92,.107,2.87,.26,.045);
    box(space,lamp,side*2.23,2,-1.784,.066,2.8,.044,.02);
  }
  tube(space,white,[[.38,1.43,-1.75],[.4,1.23,-1.71],[.54,1.02,-1.58],[.6,.78,-1.19]],.012);
  solid(0,1.9,-2.08,6.12,3.8,.46);
  // Frosted doors and built-in storage on the corridor side.
  for(let j=-1;j<=1;j++){
    const x=1.6*j;
    box(space,steel,x,1.64,4.89,1.56,3.28,.15);
    box(space,j===0?'#9fbfc2':oak,x,1.64,4.799,1.47,3.16,.06);
    box(space,steel,x+.61,1.18,4.724,.039,.48,.111,.015);
    if(!j)box(space,white,x,1.65,4.743,1.44,.193,.062);
  }
  // Translucent daylight behind the glass, built independently of Tourism assets.
  const outside=canvasMap(1024,512,(g,w,h)=>{
    const sky=g.createLinearGradient(0,0,0,h);
    sky.addColorStop(0,'#95d6fa');sky.addColorStop(.63,'#e9fbfd');sky.addColorStop(1,'#aac2b6');
    g.fillStyle=sky;g.fillRect(0,0,w,h);
    let seed=194;
    const rand=()=>((seed=seed*16807%2147483647)/2147483647);
    for(let i=0;i<33;i++){
      const x=rand()*w,y=226+rand()*162;
      g.fillStyle=['#bbd1d6','#d5dee5','#acbed1'][i%3];g.fillRect(x,y,79,h-y);
      g.fillStyle='#efffff66';
      for(let f=y+12;f<h;f+=16)g.fillRect(x+6,f,67,7);
    }
    for(let i=0;i<900;i++){
      const x=rand()*w,y=423+Math.sin(x*.014)*32+rand()*84;
      g.fillStyle=['#61988499','#a8bf8199','#41787477'][i%3];g.beginPath();g.arc(x,y,rand()*33,0,6.29);g.fill();
    }
  });
  const window=group(space,-4.871,1.959,0);window.rotation.y=Math.PI/2;
  panel(window,outside,0,0,0,8.6,3.6);
  for(let x=-4.3;x<=4.31;x+=1.075)box(window,white,x,0,.069,.06,3.67,.117);
  for(const y of [-1.77,-.622,1.74])box(window,white,0,y,.06,8.7,.074,.136);
  for(let i=0;i<16;i++)box(window,pearl,0,1.63-i*.037,.155,8.55,.012,.065).rotation.x=.27;
  batch(window);
  const light=new T.PointLight(0xfff3db,.46,5);
  k.add(space,light,0,2.483,-1.47);
  const sideLight=new T.PointLight(0xcfeaff,.63,8);
  k.add(space,sideLight,-3,2.7,.4);
  // Privacy curtain folds in a continuous sheet, stacking at the head end.
  box(space,steel,2.34,3.88,.071,.063,.077,4.13);
  const fabric=group(root,2.34,0,-1.94);
  const folds=new T.PlaneBufferGeometry(3.99,2.879,220,14);
  const p=folds.attributes.position;
  for(let i=0;i<p.count;i++){
    const u=p.getX(i)+1.995,v=p.getY(i);
    p.setXYZ(i,.065*Math.sin(u*29+v*.1),v+1.71,u);
  }
  folds.computeVertexNormals();
  const cloth=k.mesh(fabric,folds,'#87bec2/cloth');cloth.material.side=T.DoubleSide;
  k.pick(cloth,'curtain');
  for(let i=0;i<18;i++)cyl(fabric,steel,0,3.49,.12+i*.22,.006,.72);
  batch(fabric);
  const barrier=solid(2.34,1.46,-1.94,.14,2.92,4);
  batch(space);
  return t=>{
    fabric.scale.z=.17+.83*t;barrier.scale.z=fabric.scale.z;
    barrier.position.z=-1.94+2*fabric.scale.z;
  };
}

function visitorArea(k){
  const {root,group,box,cyl,shadow,solid,tube,batch,panel}=k;
  const chair=group(root,-2.62,0,-.67);chair.rotation.y=.63;
  const fabric='#377780/cloth';
  shadow(chair,0,0,1.6,1.36);
  for(const s of [-1,1]){
    tube(chair,steel,[[s*.33,.61,-.24],[s*.33,.056,-.304],[s*.33,.046,.28],[s*.33,.63,.274]],.022);
    box(chair,oak,s*.344,.64,0,.099,.072,.712,.034);
    box(chair,fabric,s*.324,.51,0,.095,.225,.634,.04);
  }
  box(chair,ink,0,.341,0,.68,.065,.669,.032);
  box(chair,fabric,0,.421,0,.61,.125,.67,.06);
  box(chair,fabric,0,.79,-.283,.683,.839,.146,.07).rotation.x=-.126;
  box(chair,'#5c9f9c/cloth',0,.969,-.197,.432,.208,.083,.04).rotation.x=-.126;
  solid(-2.62,.6,-.67,.848,1.2,.86);
  batch(chair);
  const cart=group(root,-1.76,0,.642);
  cart.name='Mesa auxiliar';
  shadow(cart,0,0,1.23,.99);
  box(cart,white,0,.15,0,.619,.059,.419,.028);
  for(const x of [-.227,.227])for(const z of [-.146,.146]){
    cyl(cart,ink,x,.064,z,.062,.068).rotation.x=Math.PI/2;
  }
  box(cart,steel,0,.501,0,.126,.736,.104,.022);
  box(cart,white,0,.865,0,.812,.082,.536,.038);
  box(cart,oak,0,.909,0,.788,.027,.514,.012);
  box(cart,jade,-.108,.936,0,.343,.018,.259,.008).rotation.y=.226;
  box(cart,white,-.108,.948,0,.317,.008,.238).rotation.y=.226;
  box(cart,ink,-.091,.959,.042,.015,.016,.187,.006).rotation.y=.43;
  cyl(cart,'#8acbd3',.24,1.025,-.06,.047,.204);
  cyl(cart,'#8acbd3',.24,1.14,-.06,.023,.032,.047);
  cyl(cart,white,.24,1.164,-.06,.024,.023);
  cyl(cart,white,.24,1.016,-.06,.048,.074);
  solid(-1.76,.481,.642,.851,.962,.575);batch(cart);
  const clock=canvasMap(256,256,(g,w,h)=>{
    g.translate(w/2,h/2);g.fillStyle='#f7faf8';g.beginPath();g.arc(0,0,126,0,7);g.fill();
    g.fillStyle='#183d46';
    for(let i=0;i<60;i++){g.rotate(Math.PI/30);g.fillRect(-2,-114,4,i%5===0?18:6);}
    g.rotate(-.66);g.fillRect(-4,-58,8,61);g.rotate(1.71);g.fillRect(-3,-95,6,98);
  });
  cyl(root,steel,-1.317,2.941,-1.915,.294,.071).rotation.x=Math.PI/2;
  panel(root,clock,-1.317,2.941,-1.873,.554,.554,true);
}

export function hospitalRoom(k,opts){
  visitorArea(k);
  const tilt=bed(k),draw=vitals(k),power=infusion(k),drape=architecture(k);
  let target=true,angle=1,curtain=false,fold=0,running=true,time=0,frame=-1,active='intro',pump=true;
  const info={
    intro:['Habitación 04','Explora la unidad. Selecciona el equipo o usa los controles para ver cómo se mueve.'],
    bed:['Cama articulada','El respaldo gira sobre la base. Observa las barandillas, los frenos y el control lateral.'],
    monitor:['Monitor multiparámetro','ECG, saturación y respiración. Señales y cifras ficticias para reconocer la pantalla.'],
    iv:['Bomba de infusión','Observa la bolsa en el soporte, la línea y el indicador luminoso de la bomba.'],
    curtain:['Cortina de privacidad','El paño se recoge sobre el riel junto a la cabecera. Rodea la cama por los pies.']
  };
  function perform(id){
    if(id==='bed')target=!target;
    if(id==='monitor')running=!running;
    if(id==='iv')pump=!pump;
    if(id==='curtain')curtain=!curtain;
    if(id==='home')opts.place();
    if(id==='vitals')opts.place({position:[34.93,1.37,-1.09],yaw:.27,distance:1.23});
    active=id==='vitals'?'monitor':info[id]?id:'intro';
  }
  return {perform,panel(){
    const [title,description]=info[active];
    return {title:title+'    /    Simulación',description,
      rows:[[['bed',target?'Bajar respaldo':'Elevar respaldo'],['monitor',running?'Pausar trazado':'Reanudar'],['curtain',curtain?'Abrir cortina':'Cerrar cortina']],
        [['vitals','Ver monitor'],['iv',pump?'Pausar bomba':'Activar bomba'],['home','Vista general']]]};
  },tick(dt){
    const move=(x,on)=>T.Math.clamp(x+(on?1:-1)*dt*.74,0,1);
    angle=move(angle,target);tilt(T.Math.smoothstep(angle,0,1));
    const old=fold;fold=move(fold,curtain);
    drape(T.Math.smoothstep(fold,0,1));
    if(fold!==old)opts.invalidate(false);
    power(pump);
    if(running)time+=dt;
    if(Math.floor(time*20)!==frame){frame=Math.floor(time*20);draw(time);}
  }};
}
