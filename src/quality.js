// Graphics presets + dynamic resolution. The preset is guessed from the GPU on the first visit and saved.
export const PRESETS = {
  low:    { label: 'Low',    dpr: 0.85, shadow: 0,    shadowR: 0,  shadowEvery: 1, grass: 0.62, grassDist: 44, near: 10, mid: 30, leafDist: 140, detail: 0 },
  medium: { label: 'Medium', dpr: 1.0,  shadow: 1024, shadowR: 24, shadowEvery: 3, grass: 0.80, grassDist: 58, near: 14, mid: 42, leafDist: 170, detail: 1 },
  high:   { label: 'High',   dpr: 1.25, shadow: 2048, shadowR: 36, shadowEvery: 2, grass: 1.00, grassDist: 72, near: 24, mid: 64, leafDist: 260, detail: 1 },
  ultra:  { label: 'Ultra',  dpr: 2.0,  shadow: 4096, shadowR: 52, shadowEvery: 1, grass: 1.00, grassDist: 95, near: 40, mid: 95, leafDist: 400, detail: 1 },
};
export const ORDER = ['low', 'medium', 'high', 'ultra'];
const KEY = 'forest.settings.v2';

export const settings = Object.assign({
  quality: null, dynamicRes: true, fps: false, volume: 0.8, sound: true, sensitivity: 1, invertY: false, fov: 62, cycle: false,
}, read());
function read(){ try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } }
export function save(){ try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* private mode */ } }

function guess(renderer){
  const gl = renderer.getContext();
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const name = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : '').toLowerCase();
  if(matchMedia('(pointer:coarse)').matches) return 'low';
  if(/swiftshader|llvmpipe|basic render/.test(name)) return 'low';
  if(/rtx|radeon rx|arc\(tm\) a|apple m[2-9]/.test(name)) return 'high';
  if(/geforce|apple|radeon|iris/.test(name)) return 'medium';
  return 'low';                                    // integrated graphics
}

export function createQuality(renderer){
  const q = { auto: !settings.quality, key: settings.quality || guess(renderer), scale: 1, fps: 0, listeners: [] };
  Object.defineProperty(q, 'p', { get: () => PRESETS[q.key] });
  q.apply = () => {
    renderer.setPixelRatio(Math.max(0.4, Math.min(devicePixelRatio, q.p.dpr) * q.scale));
    q.onResize?.();
  };
  q.set = (key, manual = true) => {
    q.key = key; q.scale = 1;
    if(manual){ q.auto = false; settings.quality = key; save(); }
    q.apply();
    for(const f of q.listeners) f(q.p);
  };
  // measure over about a second; lower the resolution first, and the preset only when that is not enough
  let acc = 0, n = 0, calm = 0;
  q.tick = dt => {
    if(dt <= 0 || dt > 0.5) return;                // tab switch or a loading hitch
    acc += dt; n++;
    if(acc < 1) return;
    q.fps = n / acc; acc = 0; n = 0;
    if(!settings.dynamicRes) return;
    if(q.fps < 38 && q.scale > 0.62){ q.scale = Math.max(0.6, q.scale - (q.fps < 26 ? 0.2 : 0.1)); calm = 0; q.apply(); }
    else if(q.fps < 24 && q.auto && q.key !== 'low'){ q.set(ORDER[ORDER.indexOf(q.key) - 1], false); calm = 0; }
    else if(q.fps > 57 && q.scale < 1){ if(++calm >= 6){ q.scale = Math.min(1, q.scale + 0.1); calm = 0; q.apply(); } }
    else calm = 0;
  };
  return q;
}
