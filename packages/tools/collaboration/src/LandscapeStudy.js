// Original study in millimetres on an 80 × 60 cm canvas. Generate only
// on request. Each mark uses the same editable format as a hand stroke.
export default function landscape(base){
  const id='study',layers=[],strokes=[];
  const board={id,kind:'board',canvasFormat:'landscape',label:'El lago al atardecer',layers};
  let seed=12;
  const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  const layer=(name,blend='normal',opacity=1)=>{
    const key=layers.length?'study-'+layers.length:'base';
    layers.push({...base,id:key,name,blend,opacity});
  };
  const trace=(color,width,path,opacity=1,options={})=>{
    const points=path.map(([x,y])=>[Math.round((x-400)*10)/10000,Math.round((300-y)*10)/10000,0]);
    strokes.push({kind:'stroke',boardId:id,layerId:layers.at(-1).id,brush:'marker',shape:'free',
      line:'solid',width:width/1000,points,opacity,color,...options});
  };
  const line=(c,w,x,y,X,Y,alpha)=>trace(c,w,[[x,y],[X,Y]],alpha);
  const mix=(a,b,t)=>'#'+[1,3,5].map(i=>{
    const channel=c=>parseInt(c.slice(i,i+2),16);
    return Math.round(channel(a)*(1-t)+channel(b)*t).toString(16).padStart(2,'0');
  }).join('');
  layer('Cielo');
  for(let y=0;y<=368;y+=4){
    const c=y<172?mix('#547697','#f9aaa3',y/172):mix('#f9aaa3','#ffe5ae',(y-172)/200);
    line(c,20,0,y,800,y);
  }
  layer('Luz de tarde','screen',.96);
  function cloud(x,y,w){
    for(let i=0;i<18;i++){
      const u=x+random()*w*.6,v=y+8*random();
      line('#ffc698',random()*4+.5,u,v,u+30+random()*w*.45,v+1,.23);
    }
  }
  cloud(25,87,184);cloud(102,122,280);cloud(538,154,191);cloud(395,61,127);
  const disc=[];
  for(let y=-37;y<=37;y++){
    const t=Math.sqrt(38**2-y*y)*(y%2?-1:1);
    disc.push([530-t,157+y],[530+t,157+y]);
  }
  trace('#ffeaaa',2,disc);
  // Zigzag paths keep the ridges continuous within the stroke packet budget.
  function ridge(ys,bottom,color,roughness=3){
    let offset=0;
    const path=[];
    for(let x=0;x<=800;x+=2){
      const t=x/800*(ys.length-1),i=Math.min(ys.length-2,Math.floor(t));
      offset=.83*offset+roughness*(random()-.5);
      const y=ys[i]+(ys[i+1]-ys[i])*(t-i)+offset;
      if(x%4===0)path.push([x,bottom],[x,y]);else path.push([x,y],[x,bottom]);
      if(path.length===240)trace(color,4.6,path.splice(0));
    }
    trace(color,4.6,path);
  }
  layer('Cordillera');
  ridge([203,167,224,182,156,200,174,211,248,223,200,258,280,258,224,242,197],361,'#ad7989',5);
  layer('Ladera lejana');
  ridge([197,232,208,265,231,268,251,298,271,303,264,244,209],363,'#765f80',4);
  layer('Bosque azul');
  ridge([248,263,307,314,300,328,317,334,312,311,284,273,238],371,'#3c4b68');
  layer('Lago');
  for(let y=366;y<610;y+=3)line(mix('#fac7a2','#386281',(y-366)/252),9,0,y,800,y);
  for(let i=0;i<340;i++){
    const x=random()*800,y=368+185*random(),len=3+64*random();
    line(random()>.55?'#973e58':'#ffe6b2',.22+random()*1.2,x,y,x+len,y+.1,.2);
  }
  layer('Reflejos','screen',.83);
  for(let i=0;i<140;i++){
    const y=364+random()*160,x=524+(random()-.5)*(.55*(y-366)+40);
    line('#ffeaa4',.6+random()*2,x,y,x+random()*17+2,y,.2+random()*.73);
  }
  trace('#000000',34,[[465,416],[560,419]],.19,{brush:'eraser',mask:'hide',hardness:.2});
  layer('Orilla');
  ridge([344,367,379,410,427,466,472,525,483,428,411,384,334],606,'#23364c');
  layer('Pinos');
  function pine(x,y,size,c){
    const m=size/130;
    line(c,3*m,x,y,x,y-size);
    for(let j=0;j<22;j+=5){
      const path=[];
      for(let k=j;k<Math.min(22,j+5);k++)for(const sign of [-1,1]){
        const t=(k+random())/24,u=y-size+t*size*.88,dx=sign*(.62+random()*.65)*(2+t*27)*m;
        path.push([x,u]);
        for(let i=1;i<=8;i++)path.push([x+dx*i/8,u+m*(2+8*t+7*random())*i/8]);
        path.push(...path.slice(-9).reverse());
      }
      trace(c,m*(1+(j+2)*.22),path);
    }
  }
  for(let j=0;j<42;j++){
    const x=random()*800;
    pine(x,621-Math.abs(x-400)*.4,74+random()*79,'#172b3c');
  }
  for(const p of [[37,575,234],[137,563,270],[91,540,184],[640,612,189],[712,526,247],[737,552,194],[321,635,165]]){
    pine(...p,'#0e2130');
  }
  layer('Aves');
  for(const [x,y,s] of [[326,113,1],[356,126,.75],[304,142,.64],[268,123,.4]]){
    trace('#2b3447',1.9*s,[[x-13*s,y-3*s],[x-6*s,y-3*s],[x,y],[x+7*s,y-5*s],[x+13*s,y-6*s]]);
  }
  return {board,strokes,target:id};
}
