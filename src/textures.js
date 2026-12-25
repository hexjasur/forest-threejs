import * as THREE from 'three';
import { rand } from './noise.js';

// textures: built from main.js in order; state comes in on `world`, exports go back on it
export async function buildTextures(world){
  const { renderer, report } = world;
  await report('Textures');
  // ================= textures =================
  function wrapDraw(g, w, h, x, y, fn){
    for(const ox of [-w,0,w]) for(const oy of [-h,0,h]) fn(x+ox, y+oy);
  }
  function makeTex(w,h,draw,repX=1,repY=1){
    const c = document.createElement('canvas'); c.width=w; c.height=h;
    draw(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repX, repY);
    t.anisotropy = renderer.capabilities.getMaxAnisotropy();
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  const barkTex = makeTex(256,256,(g,w,h)=>{
    g.fillStyle='#5b4632'; g.fillRect(0,0,w,h);
    for(let i=0;i<260;i++){
      const x=rand()*w, bw=1+rand()*4, y=rand()*h, bh=30+rand()*140;
      g.fillStyle = rand()<0.55 ? `rgba(20,12,6,${0.35+rand()*0.4})` : `rgba(160,124,88,${0.15+rand()*0.25})`;
      g.fillRect(x,y,bw,bh); g.fillRect(x,y-h,bw,bh); g.fillRect(x,y+h,bw,bh);
    }
    for(let i=0;i<120;i++){
      const x=rand()*w, y=rand()*h;
      g.strokeStyle='rgba(15,8,4,0.55)'; g.lineWidth=1+rand();
      g.beginPath(); g.moveTo(x,y); g.lineTo(x+(rand()-0.5)*12, y+6+rand()*10); g.stroke();
    }
  }, 1, 2);

  const glowTex = makeTex(128,128,(g,w,h)=>{
    const gr = g.createRadialGradient(w/2,h/2,0,w/2,h/2,w/2);
    gr.addColorStop(0,'rgba(255,255,255,1)');
    gr.addColorStop(0.3,'rgba(255,255,255,0.35)');
    gr.addColorStop(1,'rgba(255,255,255,0)');
    g.fillStyle=gr; g.fillRect(0,0,w,h);
  });

  const trunkMat = new THREE.MeshStandardMaterial({ map: barkTex, bumpMap: barkTex, bumpScale: 2.5, roughness: 0.95 });
  return { barkTex, glowTex, makeTex, trunkMat };
}
