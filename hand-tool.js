// The right thumb is the nearer/lower digit; the index is above it. Both
// photographs extend toward the same hand, rather than opposite screen edges.
const digits = {
  thumb: {tipX:2142/2172,tipY:359/724,width:144,turn:-2.15,contactY:-1.6},
  index: {tipX:29/2048,tipY:371.5/768,width:192,turn:0,contactY:10.1}
};
const cutouts=new WeakMap();
function softenedBase(image,name) {
  if(cutouts.has(image))return cutouts.get(image);
  const canvas=document.createElement('canvas');
  canvas.width=image.naturalWidth;canvas.height=image.naturalHeight;
  const pen=canvas.getContext('2d');
  pen.drawImage(image,0,0);
  // Keep only the distal fingertip, at its existing size. Fade before the first
  // joint so neither finger shafts nor the hand obscure the specimen.
  pen.globalCompositeOperation='destination-in';
  const fade=pen.createLinearGradient(0,0,canvas.width,0);
  if(name==='thumb'){
    fade.addColorStop(0,'transparent');fade.addColorStop(.64,'transparent');
    fade.addColorStop(.82,'#000');fade.addColorStop(1,'#000');
  }else{
    fade.addColorStop(0,'#000');fade.addColorStop(.13,'#000');
    fade.addColorStop(.25,'transparent');fade.addColorStop(1,'transparent');
  }
  pen.fillStyle=fade;pen.fillRect(0,0,canvas.width,canvas.height);
  cutouts.set(image,canvas);return canvas;
}

export function drawRightHand(ctx,tool,images) {
  if(!tool?.jawTips || !images?.thumb || !images?.index)return;
  const scale=2*(tool.scale??1);
  // Calibrated against the alpha silhouettes at these fixed widths/angles:
  // the opposing pads first touch 11px behind the photographed tip centers.
  // Double the complete silhouette and its registration offsets together.
  // Keep the index horizontal above the thumb, as in a right-hand side pinch.
  for(const [name,slot] of [['index',1],['thumb',0]]){
    const pad=digits[name],image=images[name],tip=tool.jawTips[slot];
    const width=pad.width*scale,height=width*image.naturalHeight/image.naturalWidth;
    ctx.save();
    ctx.globalAlpha*=tool.alpha??1;
    ctx.translate(tip.x-11*scale,tip.y-pad.contactY*scale);ctx.rotate(pad.turn);
    ctx.shadowColor='rgba(65,39,24,.18)';ctx.shadowBlur=3*scale;ctx.shadowOffsetY=2*scale;
    ctx.drawImage(softenedBase(image,name),-pad.tipX*width,-pad.tipY*height,width,height);
    ctx.restore();
  }
}
