// RAF continues to sample the controller during a lecture pause. Both DOM
// events and rendered frames use the same clock with the pause subtracted.
export function createPresentationClock(){
  let frozenAt=null,offset=0;
  let animations=[];
  function time(at=performance.now()){return (frozenAt??at)-offset;}
  function pause(at){
    if(frozenAt!==null)return;
    frozenAt=at;
    animations=document.getAnimations().filter(a=>a.playState==='running');
    for(const a of animations)a.pause();
  }
  function resume(at){
    if(frozenAt===null)return;
    offset+=Math.max(0,at-frozenAt);
    frozenAt=null;
    for(const a of animations)if(a.playState==='paused')a.play();
    animations=[];
  }
  return {time,pause,resume,get frozen(){return frozenAt!==null;}};
}
