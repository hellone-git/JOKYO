// A packet contains several tiny fiber snaps. Its last sample is silent so
// a stationary contact needs neither a looping source nor a JS stop timer.
function makePacket(context) {
  const rate=context.sampleRate;
  const buffer=context.createBuffer(1,Math.ceil(rate*.048),rate);
  const wave=buffer.getChannelData(0);
  const grainTimes=[0,.012+Math.random()*.003,.028+Math.random()*.004];
  const pitch=1150+Math.random()*600;
  for(let g=0;g<grainTimes.length;g++){
    const start=Math.round(grainTimes[g]*rate), size=Math.round(.014*rate);
    const level=[1,.74,.49][g], decay=.0024+Math.random()*.00065;
    let high=0,low=0;
    for(let i=0;i<size&&start+i<wave.length;i++){
      const t=i/rate,white=Math.random()*2-1;
      high+=.53*(white-high);low+=.09*(white-low);
      const envelope=(1-Math.exp(-t/.00032))*Math.exp(-t/decay)*(1-i/size);
      const phase=2*Math.PI*pitch*(1-.14*g)*(t+6*t*t);
      const snap=.27*Math.sin(phase)+.15*Math.sin(phase*2.27);
      wave[start+i]+=level*envelope*(1.25*(high-low)+snap);
    }
  }
  let peak=0;
  for(const sample of wave)peak=Math.max(peak,Math.abs(sample));
  for(let i=0;i<wave.length;i++)wave[i]*=.86/Math.max(.01,peak);
  return buffer;
}

export function createAudio() {
  let context=null,bank=[],disposed=false;
  let lastStart=-Infinity,lastWork=-Infinity,waitingWork=0;
  const voices=new Set();
  function wake(){
    if(disposed)return;
    try{
      if(!context){
        const Audio=window.AudioContext||window.webkitAudioContext;
        if(!Audio)return;
        context=new Audio();
      }
      if(context.state==='suspended'||context.state==='interrupted')context.resume().catch(()=>{});
    }catch{}
  }
  function peel(amount){
    if(disposed||!(amount>0)||!Number.isFinite(amount)||context?.state!=='running')return;
    const now=context.currentTime;
    // Coalesce closely spaced input samples without queuing sound after a
    // pause. Both gain and cadence depend on the area actually torn free.
    if(now-lastWork>.09)waitingWork=0;
    lastWork=now;
    waitingWork=Math.min(.1,waitingWork+amount);
    const strength=Math.min(1,Math.sqrt(waitingWork*20));
    if(now-lastStart<.099-.053*strength)return;
    waitingWork=0;lastStart=now;
    if(!bank.length)bank=Array.from({length:5},()=>makePacket(context));
    const source=context.createBufferSource(),amp=context.createGain();
    source.buffer=bank[Math.floor(Math.random()*bank.length)];
    source.playbackRate.value=.9+.23*strength+.13*Math.random();
    amp.gain.value=.22+.27*strength;
    source.connect(amp);amp.connect(context.destination);
    const voice={source,amp,start:now};
    voices.add(voice);
    source.onended=()=>{voices.delete(voice);source.disconnect();amp.disconnect();};
    source.start(now);
  }
  function mute(){
    waitingWork=0;lastWork=-Infinity;lastStart=-Infinity;
    if(!context)return;
    const now=context.currentTime;
    for(const voice of voices){
      // Detaching the final face also ends contact in the same pointer event.
      // Preserve its first snap, then damp the rest of the packet.
      const fade=Math.max(now,voice.start+.009);
      voice.amp.gain.setTargetAtTime(0,fade,.0025);
      voice.source.stop(fade+.013);
    }
  }
  function close(){
    if(disposed)return;
    disposed=true;
    if(!context)return;
    for(const {source} of voices)source.stop();
    voices.clear();bank=[];
    context.close().catch(()=>{});
  }
  return {wake,peel,mute,close};
}
