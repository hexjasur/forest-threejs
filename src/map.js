import { SEA_Y, ISLAND_R, CAMP, TENT, BRIDGE } from './config.js';

// Mini map (heading-up, bottom-left), big map (M key) and the route to a clicked point.
// ctx: { getHeight, beachMask, vnoise, forestTrees, TENT2, people, player, getYaw, getEntered, lockPointer }
export function createMap(ctx){
  const { getHeight, beachMask, vnoise, forestTrees, TENT2, people, player, getYaw, getEntered, lockPointer, getMushrooms } = ctx;

  // ================= navigation map + big map =================
  // one world image (1 px = 1 unit) with sea, beach, grass, path and trees; the mini map and the big map draw from it
  const WM = 320, WH = WM / 2;
  const worldC = document.createElement('canvas'); worldC.width = worldC.height = WM;
  {
    const wctx = worldC.getContext('2d');
    const img = wctx.createImageData(WM, WM), d = img.data;
    for(let py=0; py<WM; py++) for(let px=0; px<WM; px++){
      const x = px - WH + 0.5, z = py - WH + 0.5;
      const h = getHeight(x, z);
      let r, g, b;
      if(h <= SEA_Y){
        r = 42; g = 106; b = 116;          // same colour as the map background (SEA_MAP)
      } else {
        const n = vnoise(x*0.06, z*0.06);
        r = 84 + n*20; g = 112 + n*26; b = 54 + n*12;
        const bk = beachMask(x, z);
        r += (241 - r)*bk; g += (227 - g)*bk; b += (194 - b)*bk;
      }
      const k = (py*WM + px)*4;
      d[k] = r; d[k+1] = g; d[k+2] = b; d[k+3] = 255;
    }
    wctx.putImageData(img, 0, 0);
    wctx.fillStyle = '#1f3d18';
    for(const t of forestTrees) wctx.fillRect(t.x + WH - 0.5, t.z + WH - 0.5, 1.6, 1.6);
    // bridge deck, plaza and the closed end (red)
    const px = x => x + WH - 0.5, pz = z => z + WH - 0.5;
    wctx.fillStyle = '#5a5f62';
    wctx.fillRect(px(BRIDGE.PLAZA_X - BRIDGE.PLAZA_HX), pz(-BRIDGE.PLAZA_HZ), BRIDGE.PLAZA_HX*2, BRIDGE.PLAZA_HZ*2);
    wctx.fillStyle = '#6f7578';
    wctx.fillRect(px(BRIDGE.X1), pz(-BRIDGE.HALF_W), BRIDGE.X0 - BRIDGE.X1, BRIDGE.HALF_W*2);
    wctx.fillStyle = '#c8282a';
    wctx.fillRect(px(BRIDGE.X1), pz(-BRIDGE.HALF_W), 2, BRIDGE.HALF_W*2);
  }

  const navEl = document.getElementById('nav');
  const navC = document.getElementById('nav-c'), nctx = navC.getContext('2d');
  const navDist = document.getElementById('nav-dist');
  const navCompass = document.getElementById('nav-compass');
  const bigEl = document.getElementById('bigmap');
  const bmC = document.getElementById('bm-canvas'), bctx = bmC.getContext('2d');
  const NAV_VIEW = 135;                // world units across the mini map (the canvas is larger than its frame)
  const PINK = '#ff3fa4';
  const SEA_MAP = '#2a6a74';
  let waypoint = null;                 // {x,z} destination set by clicking the big map
  let bigOpen = false;

  // heading-up rotation: the way the player faces points to the top of the mini map
  const headingRot = () => -Math.PI/2 - Math.atan2(-Math.cos(getYaw()), -Math.sin(getYaw()));

  // small icons, drawn in screen pixels
  function iconTent(c, x, y, k){
    c.save(); c.translate(x, y); c.scale(k, k);
    c.fillStyle = '#f3e7c4'; c.strokeStyle = '#3b2f1e'; c.lineWidth = 1.2;
    c.beginPath(); c.moveTo(-6,4); c.lineTo(6,4); c.lineTo(0,-6); c.closePath(); c.fill(); c.stroke();
    c.fillStyle = '#3b2f1e'; c.beginPath(); c.moveTo(-2,4); c.lineTo(2,4); c.lineTo(0,-1); c.closePath(); c.fill();
    c.restore();
  }
  function iconPerson(c, x, y, k){
    c.save(); c.translate(x, y); c.scale(k, k);
    c.fillStyle = '#f7d9b8'; c.beginPath(); c.arc(0,-4.2,2.4,0,Math.PI*2); c.fill();
    c.fillStyle = '#e0584a'; c.beginPath(); c.roundRect(-3,-1.4,6,6.4,2); c.fill();
    c.strokeStyle = '#1b2b22'; c.lineWidth = 1; c.stroke();
    c.restore();
  }
  function iconFire(c, x, y, k){
    c.save(); c.translate(x, y); c.scale(k, k);
    c.fillStyle = '#ff8a3a'; c.beginPath(); c.arc(0,0,3.6,0,Math.PI*2); c.fill();
    c.fillStyle = '#ffd54a'; c.beginPath(); c.arc(0,-0.4,1.8,0,Math.PI*2); c.fill();
    c.restore();
  }
  function pin(c, x, y, k){
    c.save(); c.translate(x, y); c.scale(k, k);
    c.fillStyle = PINK; c.strokeStyle = '#ffffff'; c.lineWidth = 2;
    c.beginPath(); c.moveTo(0,8); c.bezierCurveTo(-7,1, -7,-9, 0,-9); c.bezierCurveTo(7,-9, 7,1, 0,8); c.closePath();
    c.fill(); c.stroke();
    c.beginPath(); c.arc(0,-2.5,2.4,0,Math.PI*2); c.fillStyle = '#ffffff'; c.fill();
    c.restore();
  }
  // a mushroom shows up on the map once you have been near it
  const known = new Set();
  function eachMushroom(fn){ for(const m of getMushrooms()){ if(m.taken) continue; if(Math.hypot(m.x - player.x, m.z - player.z) < 24) known.add(m); if(known.has(m)) fn(m.x, m.z); } }
  function iconMushroom(c, x, y, k){ c.save(); c.translate(x, y); c.scale(k, k); c.fillStyle = '#f1e6cf'; c.fillRect(-1.2, 0, 2.4, 3.6); c.fillStyle = '#d8342a'; c.beginPath(); c.arc(0, 0.4, 3.6, Math.PI, 0); c.fill(); c.restore(); }
  function eachPerson(fn){ for(const p of people) fn(p.group.position.x, p.group.position.z); }

  function drawNav(){
    const W = navC.width, H = navC.height, s = W / NAV_VIEW;
    const cx = W/2, cy = H*0.658;                    // the player sits low, so more of the road ahead is visible
    const th = headingRot(), ct = Math.cos(th), st = Math.sin(th);
    const px = player.x, pz = player.z;
    const w2s = (x, z) => { const dx = x-px, dz = z-pz; return [cx + s*(dx*ct - dz*st), cy + s*(dx*st + dz*ct)]; };
    nctx.setTransform(1,0,0,1,0,0);
    nctx.fillStyle = SEA_MAP; nctx.fillRect(0,0,W,H);
    // world image: affine map world -> screen
    nctx.setTransform(s*ct, s*st, -s*st, s*ct, cx - s*(ct*px - st*pz), cy - s*(st*px + ct*pz));
    nctx.imageSmoothingEnabled = true;
    nctx.drawImage(worldC, -WH, -WH, WM, WM);
    // route: a pink road from the player to the destination
    if(waypoint){
      nctx.lineCap = 'round'; nctx.lineJoin = 'round';
      nctx.strokeStyle = 'rgba(0,0,0,0.25)'; nctx.lineWidth = 2.6;
      nctx.beginPath(); nctx.moveTo(px, pz); nctx.lineTo(waypoint.x, waypoint.z); nctx.stroke();
      nctx.strokeStyle = PINK; nctx.lineWidth = 1.9;
      nctx.beginPath(); nctx.moveTo(px, pz); nctx.lineTo(waypoint.x, waypoint.z); nctx.stroke();
      nctx.strokeStyle = 'rgba(255,220,240,0.7)'; nctx.lineWidth = 0.5;
      nctx.beginPath(); nctx.moveTo(px, pz); nctx.lineTo(waypoint.x, waypoint.z); nctx.stroke();
    }
    nctx.setTransform(1,0,0,1,0,0);
    // POI icons in screen space
    for(const t of [TENT, TENT2]){ const [x,y] = w2s(t.x, t.z); iconTent(nctx, x, y, 2.6); }
    eachPerson((x,z) => { const [sx,sy] = w2s(x,z); iconPerson(nctx, sx, sy, 2.1); });
    eachMushroom((x,z) => { const [sx,sy] = w2s(x,z); iconMushroom(nctx, sx, sy, 2.4); });
    { const [x,y] = w2s(CAMP.x, CAMP.z); iconFire(nctx, x, y, 2.2); }
    if(waypoint){ const [x,y] = w2s(waypoint.x, waypoint.z); pin(nctx, x, y - 6, 1.1); }
  }

  function updateNavText(){
    const fx = -Math.sin(getYaw()), fz = -Math.cos(getYaw());
    navCompass.style.transform = `rotate(${headingRot()}rad)`;
    if(waypoint){
      const d = Math.hypot(waypoint.x - player.x, waypoint.z - player.z);
      if(d < 4){ waypoint = null; navDist.textContent = 'Arrived'; }
      else navDist.textContent = Math.round(d) + ' m';
    } else navDist.textContent = '';
  }

  function drawBig(){
    const W = bmC.width, H = bmC.height, s = Math.min(W, H) / WM * 0.96, cx = W/2, cy = H/2;
    bctx.setTransform(1,0,0,1,0,0);
    bctx.fillStyle = SEA_MAP; bctx.fillRect(0,0,W,H);
    bctx.setTransform(s,0,0,s,cx,cy);                 // world (x,z) -> screen, north up
    bctx.imageSmoothingEnabled = true;
    bctx.drawImage(worldC, -WH, -WH, WM, WM);
    if(waypoint){
      bctx.lineCap = 'round';
      bctx.strokeStyle = 'rgba(0,0,0,0.3)'; bctx.lineWidth = 6/s;
      bctx.beginPath(); bctx.moveTo(player.x, player.z); bctx.lineTo(waypoint.x, waypoint.z); bctx.stroke();
      bctx.strokeStyle = PINK; bctx.lineWidth = 3.5/s;
      bctx.beginPath(); bctx.moveTo(player.x, player.z); bctx.lineTo(waypoint.x, waypoint.z); bctx.stroke();
    }
    bctx.setTransform(1,0,0,1,0,0);
    const sc = (x,z) => [cx + x*s, cy + z*s];
    for(const t of [TENT, TENT2]){ const [x,y] = sc(t.x,t.z); iconTent(bctx, x, y, 2.2); }
    eachPerson((x,z) => { const [sx,sy] = sc(x,z); iconPerson(bctx, sx, sy, 1.9); });
    eachMushroom((x,z) => { const [sx,sy] = sc(x,z); iconMushroom(bctx, sx, sy, 2); });
    { const [x,y] = sc(CAMP.x, CAMP.z); iconFire(bctx, x, y, 2.2); }
    if(waypoint){ const [x,y] = sc(waypoint.x, waypoint.z); pin(bctx, x, y - 10, 1.8); }
    // player: arrow pointing where the player faces (north is up)
    { const [x,y] = sc(player.x, player.z); const a = Math.atan2(-Math.cos(getYaw()), -Math.sin(getYaw())) + Math.PI/2;
      bctx.save(); bctx.translate(x, y); bctx.rotate(a);
      bctx.fillStyle = '#ffffff'; bctx.strokeStyle = '#ff5a5a'; bctx.lineWidth = 2;
      bctx.beginPath(); bctx.moveTo(0,-9); bctx.lineTo(7,8); bctx.lineTo(0,4); bctx.lineTo(-7,8); bctx.closePath();
      bctx.fill(); bctx.stroke(); bctx.restore(); }
  }

  // big map: click to set a destination
  bmC.addEventListener('click', e => {
    const r = bmC.getBoundingClientRect();
    const W = bmC.width, H = bmC.height, s = Math.min(W, H) / WM * 0.96;
    const px = (e.clientX - r.left) * (W / r.width), py = (e.clientY - r.top) * (H / r.height);
    let x = (px - W/2) / s, z = (py - H/2) / s;
    const d = Math.hypot(x, z), maxR = ISLAND_R - 6;
    if(d > maxR){ x *= maxR/d; z *= maxR/d; }
    waypoint = { x, z };
    drawBig();
  });
  function toggleBig(force){
    const open = force ?? !bigOpen;
    if(open === bigOpen) return;
    bigOpen = open;
    bigEl.hidden = !open;
    if(open){ if(document.pointerLockElement) document.exitPointerLock(); drawBig(); }
    else lockPointer();
  }
  document.getElementById('bm-close').addEventListener('click', () => toggleBig(false));
  document.getElementById('bm-clear').addEventListener('click', () => { waypoint = null; drawBig(); });
  navEl.addEventListener('click', () => { if(getEntered()) toggleBig(true); });

  return { drawNav, updateNavText, drawBig, toggle: toggleBig, isOpen: () => bigOpen };
}
