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

  const groundTex = makeTex(512,512,(g,w,h)=>{
    g.fillStyle='#4d7032'; g.fillRect(0,0,w,h);
    for(let i=0;i<3500;i++){
      const x=rand()*w, y=rand()*h, r=1+rand()*5, Lk=rand();
      g.fillStyle = Lk<0.35 ? `rgba(30,55,22,${0.25+rand()*0.35})`
                  : Lk<0.75 ? `rgba(110,150,62,${0.2+rand()*0.3})`
                  : Lk<0.9  ? `rgba(92,70,42,${0.15+rand()*0.2})`
                  :           `rgba(170,160,90,${0.12+rand()*0.2})`;
      wrapDraw(g,w,h,x,y,(xx,yy)=>{ g.beginPath(); g.ellipse(xx,yy,r,r*0.6,rand()*Math.PI,0,Math.PI*2); g.fill(); });
    }
    g.lineCap='round';
    for(let i=0;i<1400;i++){
      const x=rand()*w, y=rand()*h, a=-Math.PI/2+(rand()-0.5)*0.8, Ln=4+rand()*9;
      g.strokeStyle = rand()<0.5 ? 'rgba(40,80,28,0.55)' : 'rgba(140,180,80,0.45)';
      g.lineWidth = 0.8 + rand()*0.8;
      wrapDraw(g,w,h,x,y,(xx,yy)=>{ g.beginPath(); g.moveTo(xx,yy); g.lineTo(xx+Math.cos(a)*Ln, yy+Math.sin(a)*Ln); g.stroke(); });
    }
  }, 40, 40);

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

  const leafTex = makeTex(128,128,(g,w,h)=>{
    g.clearRect(0,0,w,h);
    g.fillStyle='#ffffff';
    g.beginPath(); g.moveTo(64,4); g.quadraticCurveTo(122,46,64,124); g.quadraticCurveTo(6,46,64,4); g.fill();
    g.strokeStyle='rgba(0,0,0,0.28)'; g.lineWidth=2;
    g.beginPath(); g.moveTo(64,10); g.lineTo(64,116); g.stroke();
    g.lineWidth=1;
    for(let i=0;i<7;i++){
      const y=26+i*12;
      g.beginPath(); g.moveTo(64,y); g.lineTo(34,y-14); g.moveTo(64,y); g.lineTo(94,y-14); g.stroke();
    }
  });

  const grassTex = makeTex(64,128,(g,w,h)=>{
    g.clearRect(0,0,w,h);
    g.fillStyle='#ffffff';
    g.beginPath(); g.moveTo(4,128); g.quadraticCurveTo(20,60,32,0); g.quadraticCurveTo(44,60,60,128); g.closePath(); g.fill();
  });

  const glowTex = makeTex(128,128,(g,w,h)=>{
    const gr = g.createRadialGradient(w/2,h/2,0,w/2,h/2,w/2);
    gr.addColorStop(0,'rgba(255,255,255,1)');
    gr.addColorStop(0.3,'rgba(255,255,255,0.35)');
    gr.addColorStop(1,'rgba(255,255,255,0)');
    g.fillStyle=gr; g.fillRect(0,0,w,h);
  });

  const waterTex = makeTex(256,256,(g,w,h)=>{
    g.fillStyle='#808080'; g.fillRect(0,0,w,h);
    for(let i=0;i<700;i++){
      const x=rand()*w, y=rand()*h, r=2+rand()*14, v = rand()<0.5 ? 40 : 220;
      wrapDraw(g,w,h,x,y,(xx,yy)=>{
        const gr=g.createRadialGradient(xx,yy,0,xx,yy,r);
        gr.addColorStop(0,`rgba(${v},${v},${v},0.5)`); gr.addColorStop(1,'rgba(128,128,128,0)');
        g.fillStyle=gr; g.beginPath(); g.arc(xx,yy,r,0,Math.PI*2); g.fill();
      });
    }
  }, 10, 10);
  waterTex.colorSpace = THREE.NoColorSpace;   // bump map: keep linear

  return { barkTex, glowTex, groundTex, makeTex, waterTex };
}
