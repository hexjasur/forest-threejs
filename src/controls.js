import { A, rainVolume, startAudio } from './audio.js';
import * as THREE from 'three';

// controls: built from main.js in order; state comes in on `world`, exports go back on it
export async function buildControls(world){
  const { WEATHER, refreshTargets, renderer, report, root } = world;
  await report('Controls');
  // ================= input =================
  const keys = {};
  addEventListener('keydown', e => {
    if(e.code === 'Space'){ e.preventDefault(); if(!e.repeat) world.jumpQueued = true; }
    if(e.code === 'Escape' && !e.repeat) onEscape();
    keys[e.code] = true;
  });
  addEventListener('keyup', e => { keys[e.code] = false; });

  // Esc: close a dialog, else close the map, else pause (or resume if already paused)
  function onEscape(){
    if(!confirmEl.hidden){ closeConfirm(); return; }
    if(!world.entered) return;
    if(world.map.isOpen()){ world.map.toggle(false); return; }
    // resume without re-locking: a lock request right after Esc can bounce straight back into the pause menu
    if(menu.classList.contains('rf-open')){ world.resumedAt = performance.now(); toggleMenu(false); return; }
    toggleMenu(true);
  }

  const joy = {x:0, y:0};
  const ptrs = new Map();
  const canvas = renderer.domElement;

  canvas.addEventListener('pointerdown', e => {
    const side = (e.pointerType === 'mouse' || e.clientX >= root.clientWidth/2) ? 'R' : 'L';
    ptrs.set(e.pointerId, {x:e.clientX, y:e.clientY, ox:e.clientX, oy:e.clientY, side});
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', e => {
    if(document.pointerLockElement === canvas){
      world.yaw -= e.movementX * 0.0045;
      world.pitch = THREE.MathUtils.clamp(world.pitch - e.movementY * 0.0045, -1.4, 1.4);
      return;
    }
    const p = ptrs.get(e.pointerId); if(!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX; p.y = e.clientY;
    if(p.side === 'R'){
      world.yaw -= dx * 0.0045;
      world.pitch = THREE.MathUtils.clamp(world.pitch - dy * 0.0045, -1.4, 1.4);
    } else {
      joy.x = THREE.MathUtils.clamp((e.clientX - p.ox)/60, -1, 1);
      joy.y = THREE.MathUtils.clamp((e.clientY - p.oy)/60, -1, 1);
    }
  });
  function endPtr(e){
    const p = ptrs.get(e.pointerId);
    if(p && p.side === 'L'){ joy.x = 0; joy.y = 0; }
    ptrs.delete(e.pointerId);
  }
  canvas.addEventListener('pointerup', endPtr);
  canvas.addEventListener('pointercancel', endPtr);

  const jumpBtn = document.getElementById('rf-jump');
  const crouchBtn = document.getElementById('rf-crouch');
  jumpBtn.addEventListener('pointerdown', e => { e.stopPropagation(); world.jumpQueued = true; });
  crouchBtn.addEventListener('pointerdown', e => { e.stopPropagation(); world.touchCrouch = true; });
  ['pointerup','pointercancel','pointerleave'].forEach(ev => crouchBtn.addEventListener(ev, () => world.touchCrouch = false));

  await report('Menu');
  // ================= menu =================
  const menu = document.getElementById('rf-menu');
  const toggleBtn = document.getElementById('rf-toggle');
  const confirmEl = document.getElementById('rf-confirm');
  const confirmNote = document.getElementById('rf-confirm-note');
  const startEl = document.getElementById('rf-start');
  const rainInput = document.getElementById('rf-rain');
  const rainVal = document.getElementById('rf-rain-val');
  const soundBtn = document.getElementById('rf-sound');
  const weatherSel = document.getElementById('rf-weather');
  const timeSel = document.getElementById('rf-time');
  const fireBtn = document.getElementById('rf-fire');
  const birdsBtn = document.getElementById('rf-birds');

  // pause: the menu opens over the frozen scene (world.paused stops time, movement and rain)
  function toggleMenu(force){
    const open = force ?? !menu.classList.contains('rf-open');
    if(open && document.pointerLockElement) document.exitPointerLock();
    menu.classList.toggle('rf-open', open);
    world.paused = open && world.entered;
    root.classList.toggle('rf-paused', world.paused);
    toggleBtn.setAttribute('aria-expanded', String(open));
    toggleBtn.textContent = 'ESC';
  }
  toggleBtn.addEventListener('click', () => toggleMenu());
  document.getElementById('rf-resume').addEventListener('click', () => { toggleMenu(false); lockPointer(); });
  document.getElementById('rf-map').addEventListener('click', () => { toggleMenu(false); world.map.toggle(true); });
  // main menu: back to the start screen (the scene is kept; Start resumes where you were)
  document.getElementById('rf-home').addEventListener('click', () => {
    world.entered = false;
    toggleMenu(false);
    if(document.pointerLockElement) document.exitPointerLock();
    startEl.classList.remove('rf-hidden');
  });

  // quit: confirm first; Yes tries to close the tab (browsers only allow this for tabs opened by a script)
  function openConfirm(){ confirmNote.hidden = true; confirmEl.hidden = false; document.getElementById('rf-quit-no').focus(); }
  function closeConfirm(){ confirmEl.hidden = true; }
  document.getElementById('rf-quit').addEventListener('click', openConfirm);
  document.getElementById('rf-quit-no').addEventListener('click', closeConfirm);
  document.getElementById('rf-quit-yes').addEventListener('click', () => {
    window.close();
    setTimeout(() => { if(!window.closed) confirmNote.hidden = false; }, 200);
  });
  confirmEl.addEventListener('click', e => { if(e.target === confirmEl) closeConfirm(); });

  // mouse lock: the cursor disappears inside the scene; Esc releases it and opens the menu
  const coarse = matchMedia('(pointer:coarse)').matches;
  function lockPointer(){
    if(coarse || !world.entered || menu.classList.contains('rf-open') || document.pointerLockElement === canvas) return;
    try { const p = canvas.requestPointerLock(); if(p && p.catch) p.catch(() => {}); } catch(err) {}
  }
  document.addEventListener('pointerlockchange', () => {
    const locked = document.pointerLockElement === canvas;
    root.classList.toggle('rf-locked', locked);
    const justResumed = performance.now() - (world.resumedAt || 0) < 600;
    if(!locked && world.entered && !world.map.isOpen() && !justResumed) toggleMenu(true);
  });
  canvas.addEventListener('click', () => lockPointer());

  // option chips instead of plain dropdowns (the selects stay as the source of truth)
  function buildChips(sel){
    const wrap = document.createElement('div'); wrap.className = 'rf-chips';
    const sync = () => { for(const c of wrap.children) c.classList.toggle('rf-on', c.dataset.v === sel.value); };
    for(const o of sel.options){
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'rf-chip'; b.textContent = o.text; b.dataset.v = o.value;
      b.addEventListener('click', () => { sel.value = o.value; sel.dispatchEvent(new Event('change')); sync(); });
      wrap.appendChild(b);
    }
    sel.after(wrap); sel.hidden = true;
    sel.addEventListener('change', sync); sync();
  }
  buildChips(document.getElementById('rf-weather'));
  buildChips(document.getElementById('rf-time'));

  function setRainFromSlider(){
    world.rainLevel = Number(rainInput.value)/100;
    rainVal.textContent = rainInput.value + '%';
    if(A.rainGainNode) A.rainGainNode.gain.value = rainVolume();
  }
  rainInput.addEventListener('input', setRainFromSlider);

  weatherSel.addEventListener('change', () => {
    world.weatherKey = weatherSel.value;
    const W = WEATHER[world.weatherKey];
    rainInput.value = W.rain;
    setRainFromSlider();
    refreshTargets();
  });
  timeSel.addEventListener('change', () => { world.timeKey = timeSel.value; refreshTargets(); });

  function setSound(on){
    A.soundOn = on;
    soundBtn.textContent = 'Sound: ' + (on ? 'on' : 'off');
    if(!A.ac) startAudio();
    if(A.master) A.master.gain.value = on ? 0.9 : 0;
  }
  soundBtn.addEventListener('click', () => setSound(!A.soundOn));
  fireBtn.addEventListener('click', () => {
    A.fireOn = !A.fireOn;
    fireBtn.textContent = 'Fire: ' + (A.fireOn ? 'on' : 'off');
    fireBtn.classList.toggle('rf-on', A.fireOn);
  });
  birdsBtn.addEventListener('click', () => {
    A.birdsOn = !A.birdsOn;
    birdsBtn.textContent = 'Birds: ' + (A.birdsOn ? 'on' : 'off');
    birdsBtn.classList.toggle('rf-on', A.birdsOn);
  });

  document.getElementById('rf-fs').addEventListener('click', () => {
    if(document.fullscreenElement) document.exitFullscreen?.();
    else root.requestFullscreen?.();
  });

  // sync initial menu state
  setRainFromSlider();

  return { joy, keys, lockPointer, startEl, toggleMenu };
}
