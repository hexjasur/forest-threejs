import * as THREE from 'three';

// Shared audio state (read and written by main.js)
export const A = { ac: null, master: null, noiseBuf: null, rainGainNode: null,
  soundOn: true, guitarOn: true, fireOn: true, birdsOn: true, flash: 0 };

// Scene values the audio needs; main.js sets these with setAudioEnv()
let env = { rain: () => 0, weather: () => '', wind: () => 0, day: () => 1 };
export function setAudioEnv(e){ env = { ...env, ...e }; }

export const rainVolume = () => 0.05 + (env.rain())*0.28;
const SCALE = [220, 261.63, 293.66, 329.63, 392, 440, 523.25, 587.33];

export function startAudio(){
  if(A.ac) return;
  A.ac = new (window.AudioContext || window.webkitAudioContext)();
  A.master = A.ac.createGain(); A.master.gain.value = A.soundOn ? 0.9 : 0; A.master.connect(A.ac.destination);
  const len = A.ac.sampleRate * 4;
  A.noiseBuf = A.ac.createBuffer(1, len, A.ac.sampleRate);
  const d = A.noiseBuf.getChannelData(0);
  for(let i=0;i<len;i++) d[i] = Math.random()*2-1;
  const src = A.ac.createBufferSource(); src.buffer = A.noiseBuf; src.loop = true;
  const hp = A.ac.createBiquadFilter(); hp.type='highpass'; hp.frequency.value = 900;
  const lp = A.ac.createBiquadFilter(); lp.type='lowpass';  lp.frequency.value = 7500;
  A.rainGainNode = A.ac.createGain(); A.rainGainNode.gain.value = rainVolume();
  src.connect(hp).connect(lp).connect(A.rainGainNode).connect(A.master);
  src.start();
  scheduleDrip(); scheduleThunder(); scheduleWaves(); scheduleWind(); crackle(); birdChirp(); guitarPhrase();
}
function scheduleDrip(){
  if(!A.ac) return;
  const t = A.ac.currentTime, o = A.ac.createOscillator(); o.type = 'sine';
  const f = 700 + Math.random()*900;
  o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f*0.6, t+0.12);
  const g = A.ac.createGain();
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.08, t+0.01); g.gain.exponentialRampToValueAtTime(0.001, t+0.25);
  o.connect(g).connect(A.master); o.start(t); o.stop(t+0.3);
  setTimeout(scheduleDrip, 250 + Math.random()*1500);
}
function scheduleWaves(){
  if(!A.ac) return;
  const t = A.ac.currentTime, s = A.ac.createBufferSource(); s.buffer = A.noiseBuf;
  const lp = A.ac.createBiquadFilter(); lp.type='lowpass'; lp.frequency.value = 500;
  const g = A.ac.createGain();
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.10, t+1.6); g.gain.linearRampToValueAtTime(0, t+3.2);
  s.connect(lp).connect(g).connect(A.master); s.start(t, Math.random()*2, 3.4);
  setTimeout(scheduleWaves, 2600 + Math.random()*1800);
}
function scheduleWind(){
  if(!A.ac) return;
  const t = A.ac.currentTime, s = A.ac.createBufferSource(); s.buffer = A.noiseBuf;
  const bp = A.ac.createBiquadFilter(); bp.type='bandpass'; bp.frequency.value = 380; bp.Q.value = 0.6;
  const g = A.ac.createGain();
  const amp = 0.03 + 0.05*Math.min(1, env.wind()/2.6);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(amp, t+2); g.gain.linearRampToValueAtTime(0, t+4.5);
  s.connect(bp).connect(g).connect(A.master); s.start(t, Math.random()*2, 4.5);
  setTimeout(scheduleWind, 4000 + Math.random()*4000);
}
function scheduleThunder(){
  if(!A.ac) return;
  const t = A.ac.currentTime, s = A.ac.createBufferSource(); s.buffer = A.noiseBuf;
  const lp = A.ac.createBiquadFilter(); lp.type='lowpass'; lp.frequency.value = 160;
  const g = A.ac.createGain();
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.9, t+0.15); g.gain.exponentialRampToValueAtTime(0.001, t+3.8);
  s.connect(lp).connect(g).connect(A.master); s.start(t, Math.random()*2, 4);
  A.flash = 1;
  const storm = env.weather() === 'storm';
  setTimeout(scheduleThunder, storm ? 5000 + Math.random()*8000 : 22000 + Math.random()*40000);
}
function crackle(){
  if(!A.ac) return;
  if(A.fireOn){
    const t = A.ac.currentTime, s = A.ac.createBufferSource(); s.buffer = A.noiseBuf;
    const bp = A.ac.createBiquadFilter(); bp.type='bandpass'; bp.frequency.value = 1500+Math.random()*2500; bp.Q.value = 1.2;
    const g = A.ac.createGain(); const v = 0.05 + Math.random()*0.12;
    g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.001, t+0.03+Math.random()*0.04);
    s.connect(bp).connect(g).connect(A.master); s.start(t, Math.random()*2, 0.1);
  }
  setTimeout(crackle, 60 + Math.random()*260);
}
function birdChirp(){
  if(!A.ac) return;
  if(A.birdsOn && env.day() > 0.4 && env.weather() !== 'storm' && env.weather() !== 'rain'){
    const n = 1 + Math.floor(Math.random()*3);
    for(let i=0;i<n;i++){
      const t = A.ac.currentTime + i*0.18;
      const o = A.ac.createOscillator(); o.type = 'sine';
      const f0 = 2200 + Math.random()*1500;
      o.frequency.setValueAtTime(f0, t);
      o.frequency.exponentialRampToValueAtTime(f0*(1.3+Math.random()*0.5), t+0.06);
      o.frequency.exponentialRampToValueAtTime(f0*0.9, t+0.12);
      const g = A.ac.createGain();
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.06, t+0.01); g.gain.exponentialRampToValueAtTime(0.001, t+0.14);
      o.connect(g).connect(A.master); o.start(t); o.stop(t+0.16);
    }
  }
  setTimeout(birdChirp, 1500 + Math.random()*5000);
}
function pluck(f, t, dur, vol){
  const o = A.ac.createOscillator(); o.type = 'triangle'; o.frequency.value = f;
  const lp = A.ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2400;
  const g = A.ac.createGain();
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t+0.008); g.gain.exponentialRampToValueAtTime(0.0008, t+dur);
  o.connect(lp).connect(g).connect(A.master); o.start(t); o.stop(t+dur+0.05);
}
let guitarIdx = 2;
function guitarPhrase(){
  if(!A.ac || !A.guitarOn){ setTimeout(guitarPhrase, 800); return; }
  const t0 = A.ac.currentTime + 0.05;
  const n = 6 + Math.floor(Math.random()*5);
  const steps = [-2,-1,1,2];
  for(let i=0;i<n;i++){
    guitarIdx = THREE.MathUtils.clamp(guitarIdx + steps[Math.floor(Math.random()*steps.length)], 0, SCALE.length-1);
    pluck(SCALE[guitarIdx], t0 + i*0.22, 1.4, 0.10);
  }
  setTimeout(guitarPhrase, 4200 + Math.random()*2000);
}

