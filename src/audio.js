
import { settings } from './quality.js';

// Shared audio state (read and written by main.js)
export const A = { ac: null, master: null, noiseBuf: null, rainGainNode: null,
  fireOn: true, birdsOn: true, flash: 0 };

// Scene values the audio needs; main.js sets these with setAudioEnv()
let env = { rain: () => 0, weather: () => '', wind: () => 0, day: () => 1 };
export function setAudioEnv(e){ env = { ...env, ...e }; }

// rain only sounds in rain and storm weather, scaled by the rain slider
const RAIN_BY_WEATHER = { clear: 0, cloudy: 0, fog: 0, snow: 0, rain: 1, storm: 1.5 };
export const rainVolume = () => 0.28 * env.rain() * (RAIN_BY_WEATHER[env.weather()] ?? 0);
// called every frame so the rain fades in and out with the weather
export function updateRainGain(){
  if(A.ac && A.rainGainNode) A.rainGainNode.gain.setTargetAtTime(rainVolume(), A.ac.currentTime, 0.6);
}

export function applyVolume(){ if(A.master) A.master.gain.value = settings.sound ? settings.volume : 0; }

export function startAudio(){
  if(A.ac) return;
  A.ac = new (window.AudioContext || window.webkitAudioContext)();
  A.master = A.ac.createGain(); applyVolume(); A.master.connect(A.ac.destination);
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
  scheduleDrip(); scheduleThunder(); scheduleWaves(); scheduleWind(); crackle(); birdChirp();
}
// only in rain and storm: the pitched drips are the rain artefacts
const wetWeather = () => (RAIN_BY_WEATHER[env.weather()] ?? 0) > 0 && env.rain() > 0;
function scheduleDrip(){
  if(!A.ac) return;
  if(!wetWeather()){ setTimeout(scheduleDrip, 1500); return; }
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
  if(!wetWeather()){ setTimeout(scheduleThunder, 4000); return; }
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
  if(A.fireOn && Math.random() < 0.5){
    const t = A.ac.currentTime, s = A.ac.createBufferSource(); s.buffer = A.noiseBuf;
    const bp = A.ac.createBiquadFilter(); bp.type='bandpass'; bp.frequency.value = 300 + Math.random()*500; bp.Q.value = 0.9;
    const g = A.ac.createGain(); const v = 0.010 + Math.random()*0.012;
    g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.001, t+0.04+Math.random()*0.05);
    s.connect(bp).connect(g).connect(A.master); s.start(t, Math.random()*2, 0.1);
  }
  setTimeout(crackle, 500 + Math.random()*1500);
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


// ---------- one-shot sounds ----------
// filtered noise burst: the base of steps, thuds and splashes
function burst({ type = 'bandpass', f = 800, f2 = f, q = 0.8, v = 0.1, a = 0.004, d = 0.1, at = 0 }){
  if(!A.ac || A.ac.state !== 'running') return;
  const t = A.ac.currentTime + at, s = A.ac.createBufferSource(), b = A.ac.createBiquadFilter(), g = A.ac.createGain();
  s.buffer = A.noiseBuf; b.type = type; b.Q.value = q; b.frequency.setValueAtTime(f, t); b.frequency.exponentialRampToValueAtTime(f2, t + a + d);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + a); g.gain.exponentialRampToValueAtTime(0.0008, t + a + d);
  s.connect(b).connect(g).connect(A.master); s.start(t, Math.random()*3, a + d + 0.05);
}
function tone({ type = 'sine', f = 200, f2 = f, v = 0.1, d = 0.12, at = 0 }){
  if(!A.ac || A.ac.state !== 'running') return;
  const t = A.ac.currentTime + at, o = A.ac.createOscillator(), g = A.ac.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f2, t + d);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0008, t + d);
  o.connect(g).connect(A.master); o.start(t); o.stop(t + d + 0.02);
}
const r = (a, b) => a + Math.random()*(b - a);
export const sfx = {
  step(s, v, soft){
    v *= soft ? 0.4 : 1;
    if(s === 'grass'){ burst({ f: r(2200, 3200), f2: 1400, q: 0.6, v: 0.050*v, a: 0.012, d: 0.10 }); burst({ type: 'lowpass', f: 220, v: 0.10*v, d: 0.06 }); }
    else if(s === 'sand') burst({ f: r(1200, 1700), f2: 700, q: 0.5, v: 0.070*v, a: 0.02, d: 0.13 });
    else if(s === 'stone'){ burst({ f: r(1500, 2100), f2: 900, q: 1.4, v: 0.085*v, d: 0.045 }); tone({ f: 150, f2: 80, v: 0.05*v, d: 0.05 }); }
    else if(s === 'water') sfx.splash(0.12 + 0.2*v);
    else { burst({ f: r(700, 1100), f2: 500, q: 0.7, v: 0.080*v, d: 0.08 }); burst({ type: 'lowpass', f: 180, v: 0.12*v, d: 0.06 }); }
  },
  rustle(k, dist){ const v = (0.035 + 0.075*k)/(1 + dist*0.15); burst({ f: r(2600, 4200), f2: 1700, q: 0.5, v, a: 0.03, d: 0.13 + 0.08*k }); burst({ type: 'highpass', f: r(4500, 6000), v: v*0.45, a: 0.02, d: 0.09, at: 0.05 }); },
  jump(){ burst({ f: 900, f2: 1800, q: 0.5, v: 0.03, a: 0.03, d: 0.12 }); },
  land(s, f){ sfx.step(s, 1.3); burst({ type: 'lowpass', f: 160, v: 0.16 + 0.3*f, d: 0.14 }); },
  splash(k){ burst({ f: 1400, f2: 500, q: 0.4, v: 0.05 + 0.22*k, a: 0.015, d: 0.18 + 0.4*k }); burst({ type: 'highpass', f: 3500, v: 0.02 + 0.06*k, a: 0.04, d: 0.25*k + 0.1, at: 0.05 }); },
  thud(kind, f, dist){
    const v = Math.min(1, f)/(1 + dist*0.18); if(v < 0.03) return;
    if(kind === 'ball'){ tone({ f: r(170, 200), f2: 90, v: 0.22*v, d: 0.12 }); burst({ f: 1200, q: 0.8, v: 0.05*v, d: 0.04 }); }
    else if(kind === 'log'){ tone({ type: 'triangle', f: r(330, 440), f2: 240, v: 0.16*v, d: 0.09 }); burst({ f: 1500, q: 2, v: 0.10*v, d: 0.03 }); }
    else { tone({ type: 'triangle', f: r(120, 160), f2: 75, v: 0.26*v, d: 0.13 }); burst({ f: 700, q: 1.2, v: 0.14*v, d: 0.05 }); }
  },
  grab(){ burst({ f: 600, f2: 900, q: 0.8, v: 0.06, d: 0.07 }); },
  whoosh(){ burst({ f: 500, f2: 1900, q: 1.2, v: 0.10, a: 0.07, d: 0.16 }); },
  pickup(){ [659, 880, 1319].forEach((f, i) => tone({ f, v: 0.07, d: 0.35, at: i*0.075 })); },
  fire(on){ if(on) burst({ f: 300, f2: 1400, q: 0.5, v: 0.2, a: 0.15, d: 0.5 }); else burst({ type: 'highpass', f: 2500, f2: 5000, v: 0.12, a: 0.02, d: 0.9 }); },
  click(){ tone({ f: 520, f2: 420, v: 0.025, d: 0.05 }); },
};
