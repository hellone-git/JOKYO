import assert from 'node:assert/strict';
import test from 'node:test';
import { CLOSED_SPACING, FINGER_OFFSET, MAX_SPACING, TOOL_ANGLE, createToolGesture, gripForSpacing,
         jawGapForSpacing } from '../tweezers.js';

const radians=degrees=>degrees*Math.PI/180;
const close=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-7,`${actual} should equal ${expected}`);
function pair(width,angle=0,x=200,y=400){
  const rx=Math.cos(angle)*width/2,ry=Math.sin(angle)*width/2;
  return [{x:x-rx,y:y-ry},{x:x+rx,y:y+ry}];
}

test('normal pinches close at the fixed spacing, open when loosened and stay fully closed below the threshold',()=>{
  const g=createToolGesture();
  for(const start of [100,145,180,189]){
    g.reset();g.pose(...pair(start));
    for(const width of [0,2,38,54,74,CLOSED_SPACING]){
      const p=g.pose(...pair(width));close(p.grip,1);close(jawGapForSpacing(p.spacing),0);
      close(p.spacing,Math.max(CLOSED_SPACING,width));close(p.rawSpacing,width);
    }
    assert(jawGapForSpacing(g.pose(...pair(CLOSED_SPACING+1)).spacing)>0);
    assert(g.pose(...pair(133)).grip<1);
    assert(g.pose(...pair(153)).grip<.58);
    close(g.pose(...pair(54)).grip,1);
    g.pose(...pair(280));
    close(g.pose(...pair(CLOSED_SPACING)).grip,1);
  }
  close(CLOSED_SPACING*2.54/96,2);close(FINGER_OFFSET,54.6);assert.equal(MAX_SPACING,189);
  close(jawGapForSpacing(MAX_SPACING),8.4);
});

test('only over-wide placement starts at the opening stop and responds to the very first inward movement',()=>{
  const g=createToolGesture();
  for(const start of [190,225,310,490]){
    g.reset();const opened=g.pose(...pair(start));
    close(opened.spacing,MAX_SPACING);close(opened.rawSpacing,start);
    const maxGap=jawGapForSpacing(opened.spacing);
    assert(maxGap>0);
    const slight=g.pose(...pair(start-.5));
    close(slight.spacing,188.5);assert(jawGapForSpacing(slight.spacing)<maxGap);
    assert(slight.grip>opened.grip);
    for(const amount of [10,34,72,86]){
      const p=g.pose(...pair(start-amount));
      close(p.spacing,MAX_SPACING-amount);
      close(p.grip,gripForSpacing(MAX_SPACING-amount));
    }
    close(g.pose(...pair(start-(MAX_SPACING-CLOSED_SPACING))).grip,1);
    g.reset();close(g.pose(...pair(CLOSED_SPACING)).grip,1);
  }
});

test('the 35-percent tip stays 54.6 CSS px diagonally upper-left as either finger order twists through two revolutions',()=>{
  const g=createToolGesture(),offset=FINGER_OFFSET*Math.SQRT1_2;
  close(TOOL_ANGLE,-Math.PI/4);
  for(const reverse of [false,true]){
    g.reset();
    for(let degrees=0;degrees<=720;degrees+=5){
      const pts=pair(CLOSED_SPACING,radians(degrees));if(reverse)pts.reverse();
      const p=g.pose(...pts);
      close(p.rotation,TOOL_ANGLE);close(p.reach,FINGER_OFFSET);
      close(p.x,200-offset);close(p.y,400-offset);close(p.grip,1);
    }
  }
});

test('crossing fingers, regripping and changing separation leave the diagonal tip in place',()=>{
  const g=createToolGesture(),offset=FINGER_OFFSET*Math.SQRT1_2;
  for(const reverse of [false,true]){
    g.reset();
    for(const [width,angle] of [[117,2.2],[3,.1],[0,0],[2,-1.6],[117,-1.8],[185,1.2]]){
      const pts=pair(width,angle);if(reverse)pts.reverse();
      const p=g.pose(...pts);
      close(p.rotation,TOOL_ANGLE);close(p.x,200-offset);close(p.y,400-offset);
    }
  }
});

test('tip translation is 1:1 at every edge, across former edge thresholds and outside pointer capture',()=>{
  for(const left of [false,true])for(const screen of [{width:390,height:640},{width:518,height:290}]){
    const g=createToolGesture(left);
    for(const [x,y] of [[20,10],[screen.width-20,90],[65,screen.height-10],[190,145],[-10,-20]]){
      for(const [dx,dy] of [[10,0],[0,10],[-40,-50],[180,300]]){
        for(const angle of [0,Math.PI/4,Math.PI]){
          g.reset();
          const before=g.pose(...pair(CLOSED_SPACING,angle,x,y),screen);
          const after=g.pose(...pair(CLOSED_SPACING,angle,x+dx,y+dy),screen);
          close(before.reach,54.6);close(after.reach,54.6);
          close(after.x-before.x,dx);close(after.y-before.y,dy);
          close(after.x-(x+dx),54.6*Math.sin(after.rotation));
          close(after.y-(y+dy),-54.6*Math.cos(after.rotation));
        }
      }
    }
  }
});

test('left-handed geometry mirrors the touch midpoint with the same fixed reach',()=>{
  const screen={width:390,height:740};
  for(const x of [20,180,316,374]){
    const right=createToolGesture().pose(...pair(CLOSED_SPACING,0,screen.width-x,400),screen);
    const left=createToolGesture(true).pose(...pair(CLOSED_SPACING,0,x,400),screen);
    close(left.x,screen.width-right.x);close(left.y,right.y);
    close(left.grip,1);close(left.rotation,Math.PI/4);close(left.reach,right.reach);
  }
});
