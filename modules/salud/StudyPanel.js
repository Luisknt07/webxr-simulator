import {organs,practice} from './functions/anatomia/catalog.js';
import {type} from '../../packages/navigation-ui/LobbySigns.js';

const mint='#76eddb',white='#effaff',muted='#a7c8d6';
function card(g,x,y,w,h,color,r=14){
  g.fillStyle=color;g.beginPath();g.roundRect(x,y,w,h,r);g.fill();
}
function copy(g,text,x,y,width,size,color=muted){
  let row='';
  g.font='500 '+size+'px "Segoe UI",Arial,sans-serif';
  for(const word of text.split(' ')){
    if(row&&g.measureText(row+' '+word).width>width){
      type(g,row,x,y,size,width,color,500);row='';y+=size*1.28;
    }
    row+=(row?' ':'')+word;
  }
  type(g,row,x,y,size,width,color,500);
  return y;
}

export function paintStudy(g,state,slots,compact){
  const {index,mode,selected,track,step,answer,score,status,quiz,compare,showMenu}=state;
  const organ=organs[index],exercise=practice[track];
  const atlas=slots.some(slot=>slot.id==='atlas');
  const W=compact?720:1600,H=compact?1140:900,buttons=[];
  const cx=compact?360:681,cy=compact?337:418;
  const bg=g.createRadialGradient(cx,cy,10,cx,cy,compact?360:625);
  bg.addColorStop(0,'#184658');bg.addColorStop(1,'#071925');g.fillStyle=bg;g.fillRect(0,0,W,H);
  function label(text,x,y,w,size=27,color=white,weight=600){type(g,text,x,y,size,w,color,weight);}
  function button(id,text,x,y,w,h,accent=false,size=25){
    buttons.push({id,x,y,w,h});
    card(g,x,y,w,h,accent?mint:'#1b394a',11);
    g.textAlign='center';label(text,x+w/2,y+h/2,w-16,size,accent?'#072a30':white);g.textAlign='left';
  }
  if(!compact){
    label('SALUD   /   MEDICINA',36,54,295,24,mint,750);
    label('SIMULACIÓN EDUCATIVA',1240,54,310,21,muted);
    card(g,21,102,318,770,'#0d2736');
    if(atlas){
      label(exercise?'VOLVER AL ATLAS':'ÓRGANOS',44,143,260,23,mint);
      organs.forEach((o,i)=>button('organ-'+i,o.title,37,176+61*i,286,53,i===index));
    }else{
      label(organ.title,44,143,265,27,mint);
      copy(g,organ.prompt,44,219,270,24,white);
      button('part','Ver estructuras',37,674,286,62);
      button('credits','Créditos y fuentes',37,752,286,62);
    }
  }
  const tw=compact?224:263;
  slots.forEach((slot,i)=>button('tab-'+slot.id,slot.id==='atlas'?'Anatomía':slot.title,
    (compact?16:365)+i*(tw+9),compact?15:23,tw,compact?70:62,track===slot.id,27));
  const radius=compact?155:223;
  g.strokeStyle='#65ded839';g.lineWidth=2;
  for(const r of [radius,radius+9]){
    g.beginPath();g.arc(cx,cy,r,0,2*Math.PI);g.stroke();
  }
  if(compact)button(exercise?'credits':'menu',exercise?organ.title+' · Fuentes':organ.title+'  ▾',110,100,500,61,false,28);
  else label(organ.field.toUpperCase(),377,139,610,21,mint);
  if(exercise&&selected>=0&&compare==null){
    g.textAlign='center';label(organ.parts[selected][0],cx,compact?499:626,compact?640:590,24,mint);g.textAlign='left';
  }
  if(compare!=null){
    g.textAlign='center';
    [organs[compare].title,organ.title].forEach((s,i)=>label(s,cx+(i?1:-1)*(compact?164:173),compact?505:639,308,25));
    g.textAlign='left';
  }
  if(status){
    g.textAlign='center';label(status,cx,cy,530,31);g.textAlign='left';
    if(state.error)button('retry','Reintentar',cx-124,cy+54,248,62,true);
  }
  const left=compact?17:365,bottom=compact?535:698,unit=compact?99:91;
  ['↶','↷','↑','↓','−','+','Inicio'].forEach((s,i)=>button(['left','right','up','down','out','in','home'][i],s,left+i*unit,bottom,unit-7,compact?67:64,false,i===6?23:36));
  ['Separar','Aislar',exercise?'Estructuras':compare==null?'Comparar':'Ver uno'].forEach((s,i)=>button(['explode','isolate',exercise?'part':'compare'][i],s,left+i*(compact?231:213),bottom+(compact?76:75),compact?222:205,63,[mode==='explode',mode==='isolate',compare!=null][i],26));
  if(!compact)label('Usa las flechas para girar. Selecciona una estructura.',left,862,642,21,muted);
  const x=compact?26:1050,w=compact?668:492,y=compact?722:162;
  if(!compact)card(g,x-20,102,w+40,770,'#0d2736');
  if(exercise){
    const current=exercise.steps[step];
    label(exercise.title,x,y,w,compact?31:38);
    if(!compact)copy(g,exercise.intro,x,222,w,25);
    const qy=compact?y+45:344;
    if(state.prep){
      const found=organ.parts[selected]?.[0]===exercise.target;
      label('PRÁCTICA EN 3D',x,qy,w,24,mint);
      label('Localiza la estructura · '+exercise.target,x,qy+43,w,28);
      copy(g,selected<0?'Toca el modelo o elige una zona en Estructuras.':found?'Estructura identificada. Gírala para observarla.':'Vuelve a intentarlo. '+exercise.hint,x,qy+91,w,compact?23:26,found?mint:white);
      button(found&&mode==='isolate'?'isolate':'reveal',found?(mode==='isolate'?'Ver en el conjunto':'Aislar estructura'):'Mostrar la estructura',x,qy+(compact?179:201),w,compact?57:67);
      button('begin','Iniciar preguntas  →',x,qy+(compact?244:281),w,compact?60:71,true);
    }else{
      label(current[0]+'  ·  '+(step+1)+' / '+exercise.steps.length,x,qy,w,24,mint);
      copy(g,current[1],x,qy+44,w,compact?24:26,white);
      const ay=compact?qy+120:493;
      if(answer==null){
        current[2].forEach((s,i)=>button('answer-'+i,s,x,ay+i*(compact?61:76),w,compact?55:65,false,24));
      }else{
        label(answer===current[3]?'Correcto':'Revisa tu respuesta',x,ay+5,w,27,answer===current[3]?mint:'#ffcb89');
        copy(g,current[4],x,ay+42,w,compact?22:25);
        button('next',step+1===exercise.steps.length?'Resultado '+score+'/'+exercise.steps.length+'  ·  Repetir':'Siguiente  →',x,ay+(compact?117:158),w,compact?56:69,true);
      }
    }
    label(exercise.source+'   ·   Práctica educativa',x,compact?1108:824,w,compact?20:21,muted);
  }else{
    if(!compact){
      label(organ.title,x,y,w,41);
      copy(g,organ.prompt,x,y+65,w,26);
      label('ESTRUCTURAS   /   '+organ.parts.length,x,355,w,22,mint);
    }else label(organ.field,x,y,w,27,mint);
    const py=compact?y+35:389;
    if(quiz){
      label('¿Qué zona está resaltada?',x,py+12,w,27);
      quiz.choices.forEach((num,i)=>button('pick-'+num,organ.parts[num][0],x,py+46+i*65,w,58,quiz.reply!=null&&num===quiz.target,25));
      if(quiz.reply!=null)button('test',quiz.reply===quiz.target?'Correcto · Otro reto':'En verde, la respuesta · Otro reto',x,py+246,w,50);
      else button('cancel','Cancelar reto',x,py+246,w,50);
    }else{
      button('prev','‹',x,py,65,66,false,43);button('part',''+(selected<0?'Ver estructuras':organ.parts[selected][0]),x+74,py,w-148,66,selected>=0,25);
      button('nextPart','›',x+w-65,py,65,66,false,43);
      const help=compare!=null?'Elige otro órgano para comparar. Escalas independientes.':mode==='isolate'?'Vista aislada y ampliada. Pulsa Aislar para recomponer.':selected>=0?'La zona seleccionada se muestra en turquesa. Tócala de nuevo para soltarla.':'Toca el modelo o usa ‹ ›. Elige Aislar para ver una parte interna.';
      copy(g,help,x,py+108,w,compact?25:26);
      button('test','Reto de identificación',x,py+(compact?191:252),w,compact?67:71,true,27);
    }
    if(!compact)label('Modelos educativos · Escala ajustada',x,764,w,22,muted);
    label('K. Browne y H. Schlehlein · HuBMAP / HRA',x,compact?1085:813,w,21,muted);
    button('credits','Créditos y fuentes  ·  CC BY 4.0',x,compact?1099:832,w,compact?38:34,false,19);
  }
  if(showMenu){
    buttons.length=0;card(g,8,8,W-16,H-16,'#0d2535');
    button('close','Cerrar ×',W-199,25,165,58,true);
    if(showMenu==='credits'){
      const credits=state.credits.find(row=>row.id===organ.id);
      label('Fuentes',42,62,W-272,39);
      [credits.title,credits.credit+' · HuBMAP',credits.source,'Geometría optimizada, agrupación y colores didácticos.',
        'CC BY 4.0 · creativecommons.org/licenses/by/4.0/', 'Cuerpo · BodyParts3D © DBCLS y HuBMAP · CC BY 4.0',
        'Adaptado de github.com/MervinR07/open-anatomy-3d',
        'Seguridad de la cirugía · OMS (2009)','Entrega de turno · AHRQ TeamSTEPPS, SBAR',
        'Material educativo. Sin uso diagnóstico o asistencial.'].forEach((s,i)=>label(s,40,148+i*74,W-80,28));
    }else{
      const parts=showMenu==='parts';
      label(parts?'Estructuras':'Órganos',34,57,W-260,36);
      const list=parts?organ.parts.map(([s])=>s):organs.map(o=>o.title);
      list.forEach((s,i)=>button((parts?'select-':'organ-')+i,s,24+(i%2)*(W/2-16),122+Math.floor(i/2)*(compact?126:101),W/2-32,compact?112:88,i===(parts?selected:index),28));
    }
  }
  return buttons;
}
