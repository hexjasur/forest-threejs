import { A, applyVolume, startAudio, sfx } from './audio.js';
import { PRESETS, ORDER, save, settings } from './quality.js';
import { TIME_PRESETS } from './weather.js';
import { BRIDGE, CAMP } from './config.js';
import { inBeach, groundHeight } from './terrain.js';

// Everything on top of the scene: title, HUD, pause menu, settings. Markup is in index.html.
const $ = id => document.getElementById(id);
const PLACES = [
  { id: 'camp', name: 'Forest Camp', sub: 'Warmth, company, a free seat', at: (x, z) => Math.hypot(x - CAMP.x, z - CAMP.z) < 9 },
  { id: 'bridge', name: 'The Closed Bridge', sub: 'It ends before the horizon does', at: (x, z) => x < BRIDGE.X0 - 4 && Math.abs(z) < BRIDGE.HALF_W },
  { id: 'plaza', name: 'West Shore Plaza', sub: 'Empty stalls, nobody around', at: (x, z) => Math.abs(x - BRIDGE.PLAZA_X) < BRIDGE.PLAZA_HX && Math.abs(z) < BRIDGE.PLAZA_HZ },
  { id: 'beach', name: 'White Beach', sub: 'Mind the drifting barrels', at: (x, z) => Math.hypot(x, z) > 95 && inBeach(x, z) },
  { id: 'heights', name: 'The Heights', sub: 'Pines, and a view of the sea', at: (x, z) => groundHeight(x, z) > 13 },
];

export function createUI(world){
  const { input, root } = world, menu = $('menu'), quit = $('quit');
  const seen = new Set();
  let promptKey = '', toastT = 0, placeT = 0, resumedAt = 0;

  // ---------- pause ----------
  const isOpen = () => menu.open;
  function pause(open){
    if(open === isOpen()) return;
    if(open){ if(document.pointerLockElement) document.exitPointerLock(); input.clear(); syncAll(); menu.showModal(); }
    else { menu.close(); resumedAt = performance.now(); }
    world.paused = open; $('hud-menu').setAttribute('aria-expanded', String(open)); sfx.click();
  }
  // the browser's own Esc handling would close the dialog behind our back: do it ourselves
  menu.addEventListener('cancel', e => { e.preventDefault(); pause(false); });
  quit.addEventListener('close', () => { if(quit.returnValue === 'yes'){ window.close(); setTimeout(() => toast('Your browser keeps this tab open. Close it yourself.'), 250); } quit.returnValue = ''; });
  menu.addEventListener('click', e => { if(e.target === menu){ pause(false); input.lock(); } });
  input.on('escape', () => {
    if(isOpen() || quit.open || !world.entered) return;       // dialogs answer Esc through their cancel event
    if(world.map.isOpen()) world.map.toggle(false); else pause(true);
  });
  input.on('map', () => { if(world.entered && !isOpen()) world.map.toggle(); });
  input.on('lock', on => { if(!on && world.entered && !world.map.isOpen() && !isOpen() && performance.now() - resumedAt > 700) pause(true); });
  $('hud-menu').addEventListener('click', () => pause(true));
  $('m-resume').addEventListener('click', () => { pause(false); input.lock(); });
  $('m-map').addEventListener('click', () => { pause(false); world.map.toggle(true); });
  $('m-unstuck').addEventListener('click', () => { pause(false); world.respawn(); toast('Back at the camp'); input.lock(); });
  $('m-title').addEventListener('click', () => { pause(false); world.leave(); });
  $('m-quit').addEventListener('click', () => quit.showModal());
  const full = () => { if(document.fullscreenElement) document.exitFullscreen?.(); else root.requestFullscreen?.()?.catch?.(() => {}); };
  $('m-full').addEventListener('click', full);

  // tabs
  const tabs = [...menu.querySelectorAll('[role=tab]')];
  function select(t){ for(const o of tabs){ const on = o === t; o.setAttribute('aria-selected', String(on)); o.tabIndex = on ? 0 : -1; $(o.getAttribute('aria-controls')).hidden = !on; } }
  tabs.forEach((t, i) => {
    t.addEventListener('click', () => { select(t); sfx.click(); });
    t.addEventListener('keydown', e => { const d = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key]; if(!d) return; e.preventDefault(); const n = tabs[(i + d + tabs.length) % tabs.length]; select(n); n.focus(); });
  });

  // ---------- option widgets ----------
  const syncs = [], syncAll = () => syncs.forEach(f => f());
  function choice(id, opts, get, set){
    const box = $(id);
    for(const [v, label] of opts){
      const b = document.createElement('button'); b.type = 'button'; b.className = 'chip'; b.textContent = label;
      b.addEventListener('click', () => { set(v); sfx.click(); syncAll(); }); b.dataset.v = v; box.append(b);
    }
    syncs.push(() => { const c = String(get()); for(const b of box.children) b.setAttribute('aria-pressed', String(b.dataset.v === c)); });
  }
  function toggle(id, get, set){ const b = $(id); b.addEventListener('click', () => { set(!get()); sfx.click(); syncAll(); }); syncs.push(() => b.setAttribute('aria-checked', String(!!get()))); }
  function range(id, get, set, show){ const r = $(id), out = $(id + '-v'); r.addEventListener('input', () => { set(+r.value); syncAll(); }); syncs.push(() => { r.value = get(); out.textContent = show(get()); r.style.setProperty('--k', (r.value - r.min)/(r.max - r.min)); }); }

  const setWeather = k => { world.weatherKey = k; world.rainLevel = world.WEATHER[k].rain/100; };
  const clockText = h => { const m = Math.floor((h % 24)*60); return String(Math.floor(m/60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); };
  choice('o-weather', [['clear','Clear'],['cloudy','Cloudy'],['rain','Rain'],['storm','Storm'],['fog','Fog'],['snow','Snow']], () => world.weatherKey, setWeather);
  choice('o-time', [['dawn','Dawn'],['morning','Morning'],['noon','Noon'],['evening','Evening'],['night','Night']], () => Object.keys(TIME_PRESETS).find(k => Math.abs(TIME_PRESETS[k] - world.clock24.hour) < 0.05), k => { world.clock24.hour = TIME_PRESETS[k]; });
  range('o-hour', () => world.clock24.hour, v => { world.clock24.hour = v; }, clockText);
  range('o-rain', () => Math.round(world.rainLevel*100), v => { world.rainLevel = v/100; if(v > 0 && !['rain','storm'].includes(world.weatherKey)) world.weatherKey = 'rain'; }, v => v + '%');
  toggle('o-cycle', () => world.cycle, v => { world.cycle = settings.cycle = v; save(); });
  toggle('o-fire', () => A.fireOn, v => setFire(v));
  toggle('o-birds', () => A.birdsOn, v => { A.birdsOn = v; });
  choice('o-quality', ORDER.map(k => [k, PRESETS[k].label]), () => world.quality.key, k => world.quality.set(k));
  toggle('o-dyn', () => settings.dynamicRes, v => { settings.dynamicRes = v; if(!v){ world.quality.scale = 1; world.quality.apply(); } save(); });
  toggle('o-fps', () => settings.fps, v => { settings.fps = v; $('fps').hidden = !v; save(); });
  range('o-fov', () => settings.fov, v => { settings.fov = v; save(); }, v => v + '°');
  range('o-sens', () => settings.sensitivity, v => { settings.sensitivity = v; save(); }, v => (+v).toFixed(1) + '×');
  toggle('o-invert', () => settings.invertY, v => { settings.invertY = v; save(); });
  toggle('o-sound', () => settings.sound, v => { settings.sound = v; startAudio(); applyVolume(); save(); });
  range('o-volume', () => Math.round(settings.volume*100), v => { settings.volume = v/100; applyVolume(); save(); }, v => v + '%');
  $('fps').hidden = !settings.fps;

  function setFire(on){ A.fireOn = on; sfx.fire(on); }

  // ---------- HUD ----------
  const promptEl = $('prompt'), toastEl = $('toast'), placeEl = $('place'), stamEl = $('stamina'), stick = $('stick'), strip = $('compass-in');
  $('t-use').addEventListener('click', () => promptEl.dataset.on && input.emitUse());
  $('t-throw').addEventListener('click', () => input.emitThrow());
  input.on('stick', s => { stick.hidden = !s; if(s){ const r = root.getBoundingClientRect(); stick.style.left = s.x - r.left + 'px'; stick.style.top = s.y - r.top + 'px'; stick.firstElementChild.style.transform = `translate(${s.dx}px,${s.dy}px)`; } });
  function prompt(t){
    const k = t ? t.text + '|' + (t.alt || '') : '';
    if(k === promptKey) return; promptKey = k;
    promptEl.classList.toggle('on', !!t); if(t) promptEl.dataset.on = 1; else delete promptEl.dataset.on;
    $('t-throw').hidden = !t?.alt;
    if(!t) return;
    $('prompt-text').textContent = t.text; $('t-use').textContent = t.text;
    $('prompt-alt').hidden = !t.alt; if(t.alt) $('prompt-alt-text').textContent = t.alt;
  }
  function toast(s){ toastEl.textContent = s; toastEl.classList.add('on'); toastT = 2.4; }
  function mushroom(n, all){
    $('mush-n').textContent = n; $('mush').classList.remove('pop'); void $('mush').offsetWidth; $('mush').classList.add('pop');
    toast(n === all ? 'All mushrooms found. The forest thanks you.' : `Mushroom ${n} of ${all}`);
  }
  $('mush-all').textContent = '12';
  for(const [d, n] of [[0,'N'],[45,'NE'],[90,'E'],[135,'SE'],[180,'S'],[225,'SW'],[270,'W'],[315,'NW']]) for(const r of [-360, 0, 360]){
    const s = document.createElement('span'); s.textContent = n; s.className = n.length === 1 ? 'main' : ''; s.style.left = (d + r)*2.2 + 'px'; strip.append(s);
  }
  let fpsT = 0, lastHint = 14;
  function frame(dt, player){
    if(toastT > 0 && (toastT -= dt) <= 0) toastEl.classList.remove('on');
    if(placeT > 0 && (placeT -= dt) <= 0) placeEl.classList.remove('on');
    if(lastHint > 0 && (lastHint -= dt) <= 0) $('hints').classList.remove('on');
    const deg = ((-world.yaw*180/Math.PI) % 360 + 360) % 360;
    strip.style.transform = `translateX(${-deg*2.2}px)`;
    stamEl.style.setProperty('--k', player.stamina); stamEl.classList.toggle('on', player.stamina < 0.995); stamEl.classList.toggle('low', player.tired);
    if((fpsT += dt) > 0.5){
      fpsT = 0;
      $('hud-clock').textContent = clockText(world.clock24.hour);
      if(settings.fps) $('fps').textContent = `${Math.round(world.quality.fps)} fps · ${Math.round(world.quality.scale*100)}% · ${(world.renderer.info.render.triangles/1e6).toFixed(2)}M tris · ${world.renderer.info.render.calls} calls`;
      if(placeT <= 0) for(const p of PLACES) if(!seen.has(p.id) && p.at(player.x, player.z)){ seen.add(p.id); $('place-name').textContent = p.name; $('place-sub').textContent = p.sub; placeEl.classList.add('on'); placeT = 4.6; break; }
    }
  }
  function enter(){ $('title').classList.add('gone'); root.classList.add('in-game'); $('hints').classList.add('on'); lastHint = 14; }
  function leave(){ $('title').classList.remove('gone'); root.classList.remove('in-game'); $('enter').textContent = 'Continue'; }
  $('title-settings').addEventListener('click', () => { select($('tab-graphics')); syncAll(); menu.showModal(); });
  syncAll();
  return { enter, frame, isOpen, leave, mushroom, pause, prompt, setFire, setWeather, toast, syncAll };
}
