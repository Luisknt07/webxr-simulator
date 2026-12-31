// Coordinates in metres, relative to the original hall. Only the long east
// façade moves. The returns, portal frames and multiplayer seats stay put.
export const eastExtension=3.6;
export const lab={position:[8.88,0,3.18],yaw:Math.PI};

export function routeDoors(layout,profile){
  // Reserve the north wall for video. Use the rear exit unless a gallery
  // occupies that wall. Keep authored destinations and their original order.
  const d=layout.doors;
  if(!profile.museum && d[0]){
    const free=!d[2]&&!profile.gallery?.wideRear?2:!d[1]?1:0;
    if(free){d[free]=d[0];d[0]=undefined;}
  }
}

export function exhibitMounts(doors,bubbles,wideRear=false){
  const rear=[2.62,5.97,Math.PI],west=[-4.86,3.84,Math.PI/2];
  const corner=[7.33,3.14,Math.PI];
  const first=wideRear?corner:rear;
  const last=!doors[1]?west:wideRear?[6.14,5.21,-Math.PI/2]:corner;
  return [first,[9.62,-6.35,0],last].map(([x,z,yaw],i)=>({
    x,y:1.48,z,yaw,radius:i===1?.52:.37,bubble:!!bubbles[i]
  }));
}

// The left bay can take a cinema screen when door C is unused. Otherwise
// reserve the portal, its jamb and photograph to the left of the video.
export function studioWall(door,museum=false){
  const left=door?-1.04:-4.13, right=door&&!museum?2.27:1.39;
  const width=right-left;
  return {
    span:width,
    identity:{x:(right+7.81)/2,width:7.81-right},
    web:{position:[(left+right)/2,1.99,-7.01],width:door?width-.40:4.18},
    board:museum?{position:[-3.995,1.65,-5.62],width:2.64}
      :{position:[-3.995,1.82,-4.88],width:3.06,bench:lab}
  };
}
