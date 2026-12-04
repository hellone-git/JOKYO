import {createToolGesture} from './tweezers.js';

// Pinching changes the aperture; only motion shared by both contacts translates
// the hand. Retain an unfinished pair across separately delivered pointer moves.
export function createHandControl(leftHanded=false) {
  const gesture=createToolGesture(leftHanded);
  let anchor=null,last=null;
  const shared=(a,b)=>a*b>0?Math.sign(a)*Math.min(Math.abs(a),Math.abs(b)):0;
  function start(a,b,bounds,previous,preserveOpening=false) {
    if(previous && preserveOpening)gesture.resume(Math.hypot(b.x-a.x,b.y-a.y),previous.spacing);
    else gesture.reset();
    const raw=gesture.pose(a,b,bounds);
    anchor=previous?{x:previous.x,y:previous.y}:{x:raw.x,y:raw.y};
    last=[{...a},{...b}];
    return {...raw,...anchor};
  }
  function pose(a,b,bounds) {
    if(!last)return start(a,b,bounds);
    const da={x:a.x-last[0].x,y:a.y-last[0].y},db={x:b.x-last[1].x,y:b.y-last[1].y};
    if(Math.hypot(da.x,da.y)>.001 && Math.hypot(db.x,db.y)>.001){
      anchor.x+=shared(da.x,db.x);anchor.y+=shared(da.y,db.y);
      last=[{...a},{...b}];
    }
    return {...gesture.pose(a,b,bounds),...anchor};
  }
  return {start,pose};
}
