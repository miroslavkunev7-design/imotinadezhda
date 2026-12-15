import {asset,buffer} from './assets';

// Optional Web Audio Foley. Nothing is downloaded or started on page load.
// Cues are tied to the travelled distance, hinges and the cabin's actual gap.
const floors={
  paving:[107,860,.84], tile:[146,1520,1.08],
  wood:[98,910,.96], cement:[119,1160,.85]
};
const listeningLevel=3.85;
const firstStep={tile:0,wood:4,paving:8,cement:12};
const quiet=()=>{};
const recorded=(context,signal)=>buffer(asset('foley.mp3'),signal,async bytes=>{
  const sound=await context.decodeAudioData(bytes);
  if(sound.duration<11.45||sound.duration>11.64)throw Error('Непълен запис.');
  return sound;
});

// A light stereo wash outside. Low-passed noise is attenuated
// through the glazing. All loops are stopped while the view is hidden.
function air(c){
  const room=c.createBuffer(2,5*22050,22050);
  for(let ear=0;ear<2;ear++){
    const data=room.getChannelData(ear);
    let lo=0,mid=0,hi=0;
    for(let i=0;i<data.length;i++){
      const noise=Math.random()*2-1;
      lo+=(noise-lo)*.026;
      mid+=(noise-mid)*.158;
      hi+=(noise-hi)*.52;
      const a=2*Math.PI*i/data.length;
      const swell=.82+.12*Math.cos(a)+.06*Math.sin(3*a+.31*ear);
      data[i]=(1.07*lo+.28*mid+.056*hi)*swell;
    }
    const edge=data[0]-data[data.length-1];
    for(let n=0;n<256;n++)data[data.length-1-n]+=edge*(1-n/256);
  }
  return room;
}
// A single short stereo response. Early taps give the small hall a sense of
// scale. A filtered tail is shared by all sources and kept quiet outdoors.
function reflections(ctx,master){
  if(!ctx.createConvolver)return null;
  const rate=ctx.sampleRate;
  const response=ctx.createBuffer(2,Math.round(rate*.62),rate);
  for(let ear=0;ear<2;ear++){
    const buffer=response.getChannelData(ear);
    let last=0;
    for(let i=Math.round(rate*.014);i<buffer.length;i++){
      last=last*.59+(Math.random()*2-1)*.41;
      buffer[i]=last*Math.exp(-i*10.15/rate)*.051*Math.sqrt(44100/rate);
    }
    for(const [delay,gain] of [[.009,.35],[.0165,.24],[.026,-.16],[.041,.103]]){
      buffer[Math.round((delay+.001*ear*Math.sin(delay*711))*rate)]+=gain;
    }
  }
  const convolver=ctx.createConvolver();
  convolver.normalize=false;
  convolver.buffer=response;
  const mix=ctx.createGain();
  mix.gain.value=.12;
  mix.connect(convolver);
  convolver.connect(master);
  return mix;
}
export class RoomAudio{
  enabled=false;
  left=false;
  stepIndex=0;
  pair=0;
  motion='';
  prepare(){
    if(this.loading||this.samples||!this.ctx.decodeAudioData)return;
    const control=this.fetching=new AbortController();
    this.loading=recorded(this.ctx,control.signal).then(sound=>{
      if(!control.signal.aborted)this.samples=sound;
    }).catch(quiet).finally(()=>{this.loading=null});
  }
  async start(){
    if(!this.ctx){
      const ctx=this.ctx=new (window.AudioContext||window.webkitAudioContext)();
      const master=this.master=ctx.createGain();
      master.gain.value=listeningLevel;
      master.connect(ctx.destination);
      this.send=reflections(ctx,master);
      // The buffer is shared. Independent offsets, filtering and envelopes
      // distinguish side, surface, and the heel and toe of one footstep.
      const noise=this.noise=ctx.createBuffer(1,2*ctx.sampleRate,ctx.sampleRate);
      const samples=noise.getChannelData(0);
      for(let i=0;i<samples.length;i++)samples[i]=2*Math.random()-1;
    }
    this.enabled=true;
    this.prepare();
    await this.ctx.resume();
    if(!this.enabled)return;
    this.master.gain.setTargetAtTime(listeningLevel,this.ctx.currentTime,.009);
    this.play('button');
  }
  room(w){
    if(!this.active)return;
    const exterior=w.outdoors||/balcony|loggia/.test(w.location);
    const value=exterior?.062:w.isInLift?.24:w.inHall||w.stairs?.68:w.furnished?.31:.58;
    if(this.lastRoom===value)return;
    this.lastRoom=value;
    const c=this.ctx,t=c.currentTime;
    this.send?.gain.setTargetAtTime(value,t,.12);
    if(!this.outside){
      const source=c.createBufferSource(),gain=c.createGain();
      if(!this.air)this.air=air(c);
      source.buffer=this.air;
      source.loop=true;
      source.connect(gain);gain.connect(this.master);
      gain.gain.value=0;
      source.start(t);
      this.outside={source,gain};
    }
    this.outside.gain.gain.setTargetAtTime(exterior?.012:w.isInLift?.0006:.002,t,.22);
  }
  pause(){
    if(this.outside){
      const t=this.ctx.currentTime;
      this.outside.gain.gain.setTargetAtTime(0,t,.008);
      this.outside.source.stop(t+.06);
      this.outside=null;
    }
    this.lastRoom=null;
    this.stopDrive();
  }
  mute(){
    this.enabled=false;
    if(this.ctx?.state==='running')this.master.gain.setTargetAtTime(0,this.ctx.currentTime,.009);
    this.pause();
  }
  close(){
    this.fetching?.abort();
    this.mute();
    if(this.ctx&&this.ctx.state!=='closed')this.ctx.close().catch(()=>{});
  }
  get active(){
    return this.enabled&&this.ctx?.state==='running'&&!document.hidden;
  }
  // Tone uses an exponential pitch glide. A bandwidth instead selects an
  // impact or friction noise band with centre frequency hz and quality q.
  layer(hz,level,length,delay=0,{to=hz,q,attack=.005,sustain=0,pan=0}={}){
    const c=this.ctx,t=c.currentTime+delay;
    const gain=c.createGain(),source=q?c.createBufferSource():c.createOscillator();
    if(q){
      const filter=c.createBiquadFilter();
      source.buffer=this.noise;
      filter.type='bandpass';filter.frequency.value=hz;filter.Q.value=q;
      source.connect(filter);filter.connect(gain);
    }else{
      source.frequency.setValueAtTime(hz,t);
      if(to!==hz)source.frequency.exponentialRampToValueAtTime(to,t+length);
      source.connect(gain);
    }
    const a=gain.gain;
    a.setValueAtTime(.00001,t);
    a.exponentialRampToValueAtTime(level,t+attack);
    if(sustain>0)a.setValueAtTime(level,t+attack+sustain);
    a.exponentialRampToValueAtTime(.00001,t+length);
    if(this.send)gain.connect(this.send);
    if(pan&&c.createStereoPanner){
      const stereo=c.createStereoPanner();
      stereo.pan.value=pan;gain.connect(stereo);stereo.connect(this.master);
    }else gain.connect(this.master);
    if(q)source.start(t,Math.random()*.87);else source.start(t);
    source.stop(t+length+.018);
  }
  sample(slot,gain,pan,speed=1){
    const c=this.ctx,source=c.createBufferSource(),amp=c.createGain();
    source.buffer=this.samples;
    source.playbackRate.value=speed;
    amp.gain.value=gain;
    source.connect(amp);
    if(this.send)amp.connect(this.send);
    if(c.createStereoPanner){
      const stereo=c.createStereoPanner();
      stereo.pan.value=pan; amp.connect(stereo);stereo.connect(this.master);
    }else amp.connect(this.master);
    // Small guard bands allow decoders with and without MP3 gapless trim.
    source.start(c.currentTime,slot*.5+(this.samples.duration>11.53?.041:.012),.478);
  }
  recordedCue(kind,w,code){
    if(!this.samples)return false;
    const step=firstStep[kind];
    if(step!==undefined){
      const left=this.left=!this.left;
      // Two takes per foot. Swap their order on successive pairs of strides.
      if(left)this.pair=(this.stepIndex++%2?1-this.pair:Math.random()<.5?0:1);
      const variant=2*this.pair+Number(!left);
      this.sample(step+variant,.091*(.90+.16*Math.random()),left?-.125:.125,.96+.078*Math.random());
      return true;
    }
    if(!code||!w)return false;
    const leaf=w.doorList.find(d=>d.code===code);
    if(!leaf)return false;
    const [x,y]=leaf.center;
    const dx=x-w.state.x,dy=y-w.state.y,d=Math.hypot(dx,dy);
    const heading=w.state.yaw*Math.PI/180;
    const pan=.70*(dx*Math.cos(heading)-dy*Math.sin(heading))/Math.max(.45,d);
    const surface=leaf.kind==='unit'?0:leaf.kind==='inside'?2:1;
    const slot=kind==='close'?22:(kind==='shut'?19:16)+surface;
    this.sample(slot,.113/(1+Math.max(0,d-1)*.26),pan,.98+Math.random()*.04);
    return true;
  }
  play(kind,w,code){
    if(!this.active)return;
    if(this.recordedCue(kind,w,code))return;
    if(kind==='arrival'){
      this.layer(880,.063,.87);
      this.layer(1758.2,.013,.35,.006);
      this.layer(659.25,.057,.96,.232);
    }else if(kind==='button'){
      this.layer(1810,.061,.084,0,{q:1.75});
      this.layer(1174.66,.025,.146,.016);
    }else if(kind==='latch'||kind==='close'){
      this.layer(680,.18,.104,0,{q:.92});
      this.layer(243,.025,.092,0,{to:137});
      this.layer(1887,.123,.074,.071,{q:1.5});
      this.layer(362,.039,.096,.079,{to:153});
    }else if(kind==='shut'){
      this.layer(210,.24,.247,0,{q:.9});
      this.layer(101,.072,.237,0,{to:61});
      this.layer(920,.144,.078,.024,{q:1.3});
    }else if(floors[kind]){
      const [heel,sole,volume]=floors[kind];
      const factor=.95+.10*Math.random(),pan=(this.left=!this.left)?-.117:.117;
      const weight=volume*(.83+.24*Math.random());
      this.layer(heel*factor,.044*weight,.147,0,{to:heel*.58,pan});
      this.layer(361*factor,.19*weight,.133,0,{q:.71,attack:.009,pan});
      this.layer(sole*factor,.084*weight,.167,.017,{q:.97,attack:.012,pan});
      this.layer(sole*1.41,.039*weight,.128,.121,{q:.77,attack:.016,pan});
    }
  }
  stopDrive(){
    if(this.drive){
      const {gain,source,tone}=this.drive,now=this.ctx.currentTime;
      gain.gain.setTargetAtTime(0,now,.05);
      source.stop(now+.31);tone.stop(now+.31);
      this.drive=null;
    }
    this.motion='';
  }
  startDrive(state){
    // A continuous motor and a continuous rail sound for one physical
    // cycle. Replaying short bursts on a timer made the ride pulse.
    const c=this.ctx,t=c.currentTime,track=state==='track';
    const gain=c.createGain(),source=c.createBufferSource(),tone=c.createOscillator();
    const band=c.createBiquadFilter(),hum=c.createGain();
    source.buffer=this.noise;source.loop=true;
    band.type='bandpass';band.frequency.value=track?466:104;
    band.Q.value=track?.96:1.74;
    source.connect(band);band.connect(gain);
    tone.frequency.setValueAtTime(track?96:39,t);
    tone.frequency.exponentialRampToValueAtTime(track?127:59,t+(track?.28:1.14));
    hum.gain.value=track?.042:.087;
    tone.connect(hum);hum.connect(gain);
    gain.gain.value=0;
    gain.gain.setTargetAtTime(track?.044:.058,t,track?.090:.22);
    gain.connect(this.master);
    if(this.send)gain.connect(this.send);
    source.start(t);tone.start(t);
    this.drive={gain,source,tone};
    this.motion=state;
  }
  follow(lift){
    if(!this.active){this.gap=lift.gap;this.height=lift.height;this.pause();return}
    const moving=Math.abs(lift.height-this.height)>.00001;
    const sliding=lift.gap>0&&lift.gap<1&&Math.abs(lift.gap-this.gap)>.00001;
    const state=moving?'motor':sliding?'track':'';
    this.gap=lift.gap;this.height=lift.height;
    if(state===this.motion)return;
    if(this.motion==='track'&&state!=='track'){
      this.layer(133,.032,.141,0,{to:76});
      this.layer(444,.061,.141,0,{q:1.2});
    }
    this.stopDrive();
    if(state)this.startDrive(state);
  }
}
