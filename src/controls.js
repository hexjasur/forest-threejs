import { settings } from './quality.js';

// Input only: keyboard, mouse (pointer lock) and touch become one `input` object. Menus live in ui.js.
export function createInput(world){
  const { renderer, root } = world, canvas = renderer.domElement;
  const keys = {}, subs = {}, joy = { x: 0, y: 0 }, ptrs = new Map();
  let jump = false, touchJump = false, touchCrouch = false, touchRun = false, crouchToggle = false;
  const emit = (n, v) => { for(const f of subs[n] || []) f(v); };
  const live = () => world.entered && !world.frozen;
  const down = (...c) => c.some(k => keys[k]);

  const input = {
    on(n, f){ (subs[n] ||= []).push(f); },
    get x(){ return live() ? Math.max(-1, Math.min(1, joy.x + down('KeyD','ArrowRight') - down('KeyA','ArrowLeft'))) : 0; },
    get z(){ return live() ? Math.max(-1, Math.min(1, joy.y + down('KeyS','ArrowDown') - down('KeyW','ArrowUp'))) : 0; },
    get sprint(){ return down('ShiftLeft','ShiftRight') || touchRun || Math.hypot(joy.x, joy.y) > 0.97; },
    get crouch(){ return down('KeyC','ControlLeft','ControlRight') || touchCrouch || crouchToggle; },
    get jumpHeld(){ return down('Space') || touchJump; },
    takeJump(){ const j = jump; jump = false; return j && live(); },
    clear(){ for(const k in keys) keys[k] = false; joy.x = joy.y = 0; jump = false; ptrs.clear(); },
    lock(){
      if(matchMedia('(pointer:coarse)').matches || !live() || document.pointerLockElement === canvas) return;
      try { canvas.requestPointerLock()?.catch?.(() => {}); } catch { /* not allowed right now: dragging still works */ }
    },
    emitUse(){ if(live()) emit('use'); }, emitThrow(){ if(live()) emit('throw'); },
    get locked(){ return document.pointerLockElement === canvas; },
  };

  const ACT = { KeyE: 'use', KeyV: 'view', KeyG: 'wave', KeyF: 'throw', KeyM: 'map', Escape: 'escape' };
  addEventListener('keydown', e => {
    if(e.target instanceof HTMLElement && e.target.matches('input, select, textarea') && e.code !== 'Escape' && e.code !== 'KeyM') return;
    if(live() && ['Space','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.code)) e.preventDefault();
    if(!e.repeat){
      if(e.code === 'Space') jump = true;
      const a = ACT[e.code];
      if(a === 'escape' && !document.querySelector('dialog[open]')) e.preventDefault();   // or the same key press closes the menu it opened
      if(a === 'escape' || a === 'map') emit(a); else if(a && live()) emit(a);
    }
    keys[e.code] = true;
  });
  addEventListener('keyup', e => { keys[e.code] = false; });
  addEventListener('blur', () => input.clear());

  const look = (dx, dy, k) => {
    world.yaw -= dx*k*settings.sensitivity;
    world.pitch = Math.max(-1.25, Math.min(1.1, world.pitch - dy*k*settings.sensitivity*(settings.invertY ? -1 : 1)));
  };
  let moved = 0;
  canvas.addEventListener('pointerdown', e => {
    if(!live()) return;
    if(input.locked){ if(e.button === 0) emit('throw'); return; }
    const side = (e.pointerType === 'mouse' || e.clientX - root.getBoundingClientRect().left >= root.clientWidth*0.45) ? 'R' : 'L';
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY, ox: e.clientX, oy: e.clientY, side }); moved = 0;
    try { canvas.setPointerCapture(e.pointerId); } catch { /* synthetic event */ }
    if(side === 'L') emit('stick', { x: e.clientX, y: e.clientY, dx: 0, dy: 0 });
  });
  canvas.addEventListener('pointermove', e => {
    if(!live()) return;
    if(input.locked){ if(Math.abs(e.movementX) < 400) look(e.movementX, e.movementY, 0.0024); return; }
    const p = ptrs.get(e.pointerId); if(!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY; moved += Math.abs(dx) + Math.abs(dy);
    if(p.side === 'R') look(dx, dy, 0.0048);
    else {
      const vx = (e.clientX - p.ox)/56, vy = (e.clientY - p.oy)/56, l = Math.max(1, Math.hypot(vx, vy));
      joy.x = vx/l; joy.y = vy/l; emit('stick', { x: p.ox, y: p.oy, dx: joy.x*42, dy: joy.y*42 });
    }
  });
  const end = e => { const p = ptrs.get(e.pointerId); if(p?.side === 'L'){ joy.x = joy.y = 0; emit('stick', null); } ptrs.delete(e.pointerId); };
  canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end);
  canvas.addEventListener('click', () => { if(moved < 6) input.lock(); });
  canvas.addEventListener('contextmenu', e => e.preventDefault());
  canvas.addEventListener('wheel', e => { if(live()){ e.preventDefault(); emit('zoom', Math.sign(e.deltaY)*0.45); } }, { passive: false });
  document.addEventListener('pointerlockchange', () => { root.classList.toggle('is-locked', input.locked); emit('lock', input.locked); });

  // touch buttons
  const hold = (id, on, off) => { const b = document.getElementById(id); b.addEventListener('pointerdown', e => { e.preventDefault(); on(); }); for(const n of ['pointerup','pointercancel','pointerleave']) b.addEventListener(n, off); };
  hold('t-jump', () => { jump = touchJump = true; }, () => { touchJump = false; });
  hold('t-crouch', () => { crouchToggle = !crouchToggle; document.getElementById('t-crouch').classList.toggle('on', crouchToggle); }, () => {});
  hold('t-run', () => { touchRun = !touchRun; document.getElementById('t-run').classList.toggle('on', touchRun); }, () => {});
  return input;
}
