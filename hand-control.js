import {CLOSED_SPACING, MAX_SPACING, createToolGesture, gripForSpacing} from './tweezers.js';

// Each pointer owns a fingertip. Rebase on touchdown, then apply its displacement
// in CSS pixels, independent of the other pointer and of canvas position.
export function createHandControl(leftHanded=false) {
  const gesture=createToolGesture(leftHanded);
  let initial=null,base=null,slots=[0,1],scale=1;
  function start(a,b,bounds,previous) {
    gesture.reset();
    const raw=gesture.pose(a,b,bounds);
    scale=previous?.scale??1;
    initial=[{...a},{...b}];
    base=previous?.jawTips?.map(p=>({...p}))??[
      {x:raw.x,y:raw.y+14*scale},{x:raw.x,y:raw.y-14*scale}];
    // Retain pointer identity when a digitizer replaces only one contact.
    const old=previous?.handPointers;
    const known=initial.findIndex(p=>p.id!=null && old?.includes(p.id));
    if(known>=0){slots[known]=old.indexOf(initial[known].id);slots[1-known]=1-slots[known];}
    else slots=a.y>=b.y?[0,1]:[1,0];
    return pose(a,b,bounds);
  }
  function pose(a,b,bounds) {
    if(!initial)return start(a,b,bounds);
    const contacts=[a,b],tips=[];
    contacts.forEach((p,i)=>{
      const slot=slots[i];
      tips[slot]={x:base[slot].x+p.x-initial[i].x,y:base[slot].y+p.y-initial[i].y};
    });
    const x=(tips[0].x+tips[1].x)/2,y=(tips[0].y+tips[1].y)/2;
    // Keep the index above the thumb. Contact has a generous horizontal pad,
    // but separated fingers must not count as a pinch when they pass sideways.
    const dx=Math.abs(tips[0].x-tips[1].x);
    // The curved photo outlines need a little more vertical clearance when
    // horizontally offset. At contact, seat them on the calibrated seam.
    const clearance=Math.min(6*scale,dx);
    const separation=tips[0].y-tips[1].y;
    const dy=Math.max(clearance,separation);
    tips[0].y=y+dy/2;tips[1].y=y-dy/2;
    const gap=Math.hypot(Math.max(0,separation-clearance),Math.max(0,dx-20*scale));
    if(gap===0)tips[0]=tips[1]={x,y};
    const spacing=CLOSED_SPACING+gap;
    const pointers=[];contacts.forEach((p,i)=>{pointers[slots[i]]=p.id;});
    return {...gesture.pose(a,b,bounds),x,y,spacing,
      grip:gripForSpacing(Math.min(MAX_SPACING,spacing)),handGap:gap,
      handPointers:pointers,handOffsets:tips.map(p=>({x:p.x-x,y:p.y-y}))};
  }
  return {start,pose};
}
