'use strict';

// Hall coordinates in metres. The two pairs face one another with a slight
// turn toward the presentation wall at x=-4.88.
const seats=[1,-1].flatMap(side=>[-3.02,-1.82].map(x=>({
  x,z:-.85+side*1.06,yaw:side>0?.32:Math.PI-.32
})));

// All clients and the room service use the same seat ids. Extend in pairs
// away from the screen, keeping existing places stable while the room grows.
const modes=['auto','meeting','workshop','classroom','auditorium'];
function layoutFor(count=1,mode='auto'){
  const n=Math.min(60,Math.max(1,count));
  const format=n>20||mode==='classroom'||mode==='auditorium'?'rows':
    n>10||mode==='workshop'?'u':'table';
  const places=[],tables=[];
  const axis=-.85;
  if(format==='rows'){
    const rows=Math.max(mode==='auditorium'?3:2,Math.ceil(n/8));
    for(let i=0;i<rows;i++){
      const x=-2.18+i*1.25;
      for(const side of [-1,1]){
        for(let j=0;j<4;j++)places.push({x,z:-.32+side*(.85+.8*j),yaw:Math.PI/2});
        tables.push({x:x-.59,z:-.32+side*2.05,w:.4,d:3.14});
      }
    }
  }else{
    const u=format==='u',pairs=u?8:n<=4?2:n<=6?3:5;
    for(let i=0;i<2*pairs;i++){
      const side=(i<4?i<2:i%2===0)?1:-1;
      const x=-3.02+(i<4?i%2:Math.floor(i/2))*(u?1.1:1.2);
      places.push({x,z:axis+side*(u?2.06:1.06),yaw:side>0?.32:Math.PI-.32});
    }
    if(u){
      for(const side of [-1,1])tables.push({x:.84,z:axis+1.25*side,w:8.92,d:.73});
      tables.push({x:5.66,z:axis,w:.72,d:3.23});
      for(let j=0;j<4;j++)places.push({x:6.48,z:axis+(j-1.5)*.86,yaw:Math.PI/2});
    }else tables.push({x:-2.42+.6*(pairs-2),z:axis,w:2.52+1.2*(pairs-2),d:1.1});
  }
  const clear=n>1||mode!=='auto';
  return {format,seats:places,tables,clear};
}
function seatIndex(pose,places=seats){
  if(!pose?.seated || pose.cab || !pose.position)return -1;
  const [x,,z]=pose.position;
  return places.findIndex(s=>Math.hypot(x-s.x,z-s.z)<.47);
}

// Use the same coordinates for live media poses and HTTP presence. If two
// people sit before either update arrives they resolve the tie identically.
function occupancy(participants,received,now,places=seats){
  const owners=[];
  for(const p of participants||[]){
    if(p.online===false)continue;
    const live=received?.get(p.id);
    const pose=live&&now-live.at<2000?live.pose:p.pose;
    const i=seatIndex(pose,places);
    if(i>=0&&(!owners[i]||p.id<owners[i].id))owners[i]=p;
  }
  return owners;
}
module.exports={seats,seatIndex,occupancy,layoutFor,modes};
