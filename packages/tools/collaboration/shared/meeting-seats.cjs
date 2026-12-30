'use strict';

// Hall coordinates in metres. The two pairs face one another with a slight
// turn toward the presentation wall at x=-4.88.
const seats=[1,-1].flatMap(side=>[-3.02,-1.82].map(x=>({
  x,z:-.85+side*1.06,yaw:side>0?.32:Math.PI-.32
})));

function seatIndex(pose){
  if(!pose?.seated || pose.cab || !pose.position)return -1;
  const [x,,z]=pose.position;
  return seats.findIndex(s=>Math.hypot(x-s.x,z-s.z)<.47);
}

// Use the same coordinates for live media poses and HTTP presence. If two
// people sit before either update arrives they resolve the tie identically.
function occupancy(participants,received,now){
  const owners=[];
  for(const p of participants||[]){
    if(p.online===false)continue;
    const live=received?.get(p.id);
    const pose=live&&now-live.at<2000?live.pose:p.pose;
    const i=seatIndex(pose);
    if(i>=0&&(!owners[i]||p.id<owners[i].id))owners[i]=p;
  }
  return owners;
}
module.exports={seats,seatIndex,occupancy};
