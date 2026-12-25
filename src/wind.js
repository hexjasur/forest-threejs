// Wind and sea as sound that never stops: a few layers of looping noise whose loudness and colour drift slowly.
// Works on any AudioContext, so it can also be rendered offline and measured.
const { sin, max, min, PI } = Math;

// soft (pink) stereo noise; the end is blended into the start, so the loop has no seam
function softNoise(ac, seconds){
  const n = Math.floor(ac.sampleRate*seconds), fade = Math.floor(ac.sampleRate*0.5), buf = ac.createBuffer(2, n, ac.sampleRate);
  for(let ch = 0; ch < 2; ch++){
    const raw = new Float32Array(n + fade); let a = 0, b = 0, c = 0;
    for(let i = -4000; i < raw.length; i++){        // Paul Kellet's filter, run in before the first sample is kept
      const w = Math.random()*2 - 1;
      a = 0.99765*a + w*0.0990460; b = 0.96300*b + w*0.2965164; c = 0.57000*c + w*1.0526913;
      if(i >= 0) raw[i] = (a + b + c + w*0.1848)*0.22;
    }
    const d = buf.getChannelData(ch); d.set(raw.subarray(0, n));
    for(let i = 0; i < fade; i++){ const k = i/fade*PI/2; d[i] = raw[i]*sin(k) + raw[n + i]*Math.cos(k); }
  }
  return buf;
}

// slow gusts, 0..1: sines whose periods never line up, so the pattern does not repeat audibly
export const gustAt = t => {
  const s = 0.5 + 0.24*sin(t*0.37) + 0.17*sin(t*0.83 + 1.7) + 0.12*sin(t*0.171 + 4.1) + 0.07*sin(t*1.93 + 0.6);
  return min(1, max(0, s));
};

export function createAir(ac, out){
  const buf = softNoise(ac, 13);
  // each layer reads the noise at its own speed and place, so they are never heard as one sound
  const layer = (rate, offset, ...filters) => {
    const src = ac.createBufferSource(); src.buffer = buf; src.loop = true; src.playbackRate.value = rate;
    let node = src; const made = [];
    for(const [type, f, q] of filters){ const b = ac.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; node.connect(b); node = b; made.push(b); }
    const g = ac.createGain(); g.gain.value = 0; node.connect(g).connect(out); src.start(0, offset);
    return { gain: g.gain, f: made.map(b => b.frequency) };
  };
  const body = layer(0.71, 0, ['highpass', 70, 0.5], ['lowpass', 320, 0.3]);         // the push of air
  const air = layer(0.93, 4.2, ['highpass', 220, 0.4], ['lowpass', 900, 0.3]);       // its breath, brighter in gusts
  const leaves = layer(1.0, 8.6, ['highpass', 1700, 0.4], ['lowpass', 5200, 0.3]);   // rustle in the crowns
  const swell = layer(0.62, 2.1, ['highpass', 60, 0.5], ['lowpass', 420, 0.3]);      // sea: the roll
  const foam = layer(0.87, 10.4, ['highpass', 700, 0.4], ['lowpass', 3200, 0.3]);    // sea: the wash up the sand

  // t: seconds, wind: 0.3 (fog) .. 2.6 (storm), shore: 0 inland .. 1 at the water, at: context time
  function set(t, wind, shore, at = ac.currentTime){
    const w = min(1, wind/2.6), power = 0.10 + 0.72*w, g = gustAt(t*(0.8 + 0.5*w)), later = gustAt(t*(0.8 + 0.5*w) - 0.7);
    const to = (p, v, tau = 0.35) => p.setTargetAtTime(v, at, tau);
    to(body.gain, 0.20*power*(0.55 + 0.45*g)); to(body.f[1], 230 + 170*g + 160*w);
    to(air.gain, 0.17*power*(0.35 + 0.65*g)); to(air.f[1], 560 + 620*g*(0.5 + 0.5*w) + 300*w);
    to(leaves.gain, 0.15*power*(0.18 + 0.82*later*later)*(0.9 + 0.1*sin(t*5.3)));    // leaves answer a moment after the gust
    // waves: two swells that overlap, so one is always on its way
    const a = 0.5 + 0.5*sin(t*0.78), b = 0.5 + 0.5*sin(t*0.59 + 2.2), s = shore*(0.5 + 0.3*w);
    to(swell.gain, s*0.24*(0.45 + 0.55*max(a, b*0.85))); to(foam.gain, s*0.13*(0.16 + 0.84*max(a*a*a, b*b*b*0.8)));
  }
  return { set };
}
