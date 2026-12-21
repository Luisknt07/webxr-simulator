// A short, hand-held burst for still subjects. The base frame is always
// available separately. Refuse rotation, parallax or ambiguous alignment.
const median=a=>a.sort((x,y)=>x-y)[a.length>>1];
const clamp=(x,low,high)=>Math.max(low,Math.min(high,x));
function luma({width,height,data}){
  const g=new Uint8Array(width*height);
  for(let k=0;k<g.length;k++)g[k]=(data[4*k]+2*data[4*k+1]+data[4*k+2])>>2;
  return g;
}

function alignment(a,b,w,h){
  const votes=[];
  for(let row=1;row<=3;row++)for(let col=1;col<=3;col++){
    const center=Math.floor(row*h/4)*w+Math.floor(col*w/4);
    function score(x,y){
      let l=0,r=0,ll=0,rr=0,lr=0;
      const dx=Math.floor(x),dy=Math.floor(y),u=x-dx,v=y-dy;
      for(let j=-16;j<16;j+=2)for(let i=-16;i<16;i+=2){
        const k=center+j*w+i,m=a[k],q=k+dx+dy*w;
        const n=u||v?(1-v)*((1-u)*b[q]+u*b[q+1])+v*((1-u)*b[q+w]+u*b[q+w+1]):b[q];
        l+=m;r+=n;ll+=m*m;rr+=n*n;lr+=m*n;
      }
      const left=ll-l*l/256,right=rr-r*r/256;
      return Math.min(left,right)>6400?(lr-l*r/256)/Math.sqrt(left*right):-1;
    }
    let best=-1,x=0,y=0;
    const scores=[];
    for(let j=-6;j<=6;j++)for(let i=-6;i<=6;i++){
      const s=score(i,j);
      scores.push(s);
      if(s>best){best=s;x=i;y=j;}
    }
    if(best<.78||Math.abs(x)===6||Math.abs(y)===6)continue;
    if(scores.some((s,i)=>s>best-.025&&Math.hypot(i%13-6-x,Math.floor(i/13)-6-y)>2))continue;
    // Refine both axes together. Independent parabolas are biased by
    // diagonal edges and can misclassify a half-pixel displacement.
    for(const step of [.5,.25,.125,.0625]){
      const cx=x,cy=y;
      for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++){
        if(!i&&!j)continue;
        const s=score(cx+i*step,cy+j*step);
        if(s>best){x=cx+i*step;y=cy+j*step;best=s;}
      }
    }
    votes.push([x,y]);
  }
  if(votes.length<5)return;
  const x=median(votes.map(v=>v[0])),y=median(votes.map(v=>v[1]));
  if(votes.filter(v=>Math.hypot(x-v[0],y-v[1])<.31).length<Math.max(5,votes.length*.72))return;
  const ratios=[];
  for(let j=8;j<h-8;j+=11)for(let i=8;i<w-8;i+=11){
    const v=a[j*w+i],s=b[(j+Math.round(y))*w+i+Math.round(x)];
    if(v>=48&&v<=183&&s>22&&s<236)ratios.push(s/v);
  }
  if(ratios.length<48)return;
  const gain=median(ratios);
  if(gain<.45||gain>2.1)return;
  return {x,y,gain};
}

// Deposit actual samples on a finer grid only when the burst provides all
// four half-pixel phases. The bilinear base is a fallback for moving areas.
export function mergeBurst(frames){
  const {width:w,height:h,data:base}=frames[0];
  if(w*h>2100000||Math.min(w,h)<120||frames.length!==4||
    frames.some(f=>f.width!==w||f.height!==h||f.data.length!==4*w*h))return;
  const anchor=luma(frames[0]),views=[];
  for(const frame of frames.slice(1)){
    const fit=alignment(anchor,luma(frame),w,h);
    if(fit)views.push({...fit,data:frame.data});
  }
  if(views.length<2)return;
  const phase=x=>Math.abs(x-Math.round(x))>.28?1:0;
  const phases=new Set([0,...views.map(v=>phase(v.x)+2*phase(v.y))]);
  const factor=phases.size===4?2:1;
  const bracket=views.some(v=>v.gain<.88)&&views.some(v=>v.gain>1.14);
  if(factor===1&&!bracket)return;
  const width=w*factor,height=h*factor,data=new Uint8ClampedArray(width*height*4);
  for(let py=0;py<factor;py++)for(let px=0;px<factor;px++){
    const u=(px+.5)/factor-.5,v=(py+.5)/factor-.5;
    const a=Math.abs(u),b=Math.abs(v),du=Math.sign(u),dv=w*Math.sign(v);
    const sources=[{x:0,y:0,gain:1,data:base},...views].map(s=>{
      const x=Math.round(s.x+u),y=Math.round(s.y+v);
      const dist=(x-s.x-u)**2+(y-s.y-v)**2;
      return {...s,offset:4*(x+y*w),weight:Math.exp(-dist*8)};
    });
    for(let j=0;j<h;j++)for(let i=0;i<w;i++){
      const k=j*w+i,p=4*k,q=4*((j*factor+py)*width+i*factor+px);
      data[q+3]=255;
      const edge=i<8||i>=w-8||j<8||j>=h-8;
      if(edge){for(let c=0;c<3;c++)data[q+c]=base[p+c];continue;}
      const light=anchor[k];
      const high=bracket?clamp((light-185)/65,0,1):0;
      const low=bracket?clamp((65-light)/60,0,1):0;
      const range=Math.abs(anchor[k-1]-anchor[k+1])+Math.abs(anchor[k-w]-anchor[k+w]);
      const threshold=15+Math.min(55,range*.52);
      let red=0,green=0,blue=0,total=0;
      for(const s of sources){
        const pos=p+s.offset,r=s.data[pos],g=s.data[pos+1],b0=s.data[pos+2];
        const expected=Math.min(255,light*s.gain);
        const difference=Math.abs(expected-(r+g*2+b0)/4);
        if(difference>threshold+high*32)continue;
        const darker=high&&s.gain<.88,brighter=low&&s.gain>1.14;
        if(!darker&&!brighter&&(light*s.gain>255||light<24&&s.gain<.88))continue;
        // Keep mid-tones stable. Bring a lower exposure into bright areas
        // and a higher one into shadows, with a gradual roll-off.
        const mix=darker ? .52*high : brighter ? .65*low : 0;
        const scale=(1-mix)/s.gain+mix;
        const weight=s.weight*(1+mix*5);
        red+=weight*Math.min(255,r*scale);green+=weight*Math.min(255,g*scale);
        blue+=weight*Math.min(255,b0*scale);total+=weight;
      }
      const trust=total>.2?Math.min(.85,total*.6):0;
      for(let c=0;c<3;c++){
        const t=p+c;
        const fallback=(1-b)*((1-a)*base[t]+a*base[t+4*du])+b*((1-a)*base[t+4*dv]+a*base[t+4*(du+dv)]);
        data[q+c]=trust?fallback*(1-trust)+trust*(c===0?red:c===1?green:blue)/total:fallback;
      }
    }
  }
  return {data,width,height,factor,bracket};
}
