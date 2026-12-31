// Hall coordinates in metres. Keep the two native side doors and the
// photographic walls clear, including when a project links extra levels.
export function exhibitRow(doors,bubbles){
  const west=!doors[1], shortReturn=!west&&!doors[2];
  const x=west?-4.86:shortReturn?6.04:7.28;
  const mid=west?3.84:shortReturn?5.30:-.73;
  const pitch=west?1.27:shortReturn?.91:1.30;
  const yaw=west?Math.PI/2:-Math.PI/2;
  return [0,1,2].map(i=>({
    x,y:1.48,z:mid+(i-1)*pitch*(west?-1:1),yaw,
    radius:shortReturn?(i===1?.47:.32):(i===1?.52:.36),
    bubble:!!bubbles[i]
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
    board:{position:[-3.995,1.65,-5.62],width:2.64}
  };
}
