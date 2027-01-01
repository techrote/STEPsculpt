// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {makePolygon,basicFaceExtrusion,Vector,makeBox,makeCompound,makeCylinder} from 'replicad';
import {createStepSession} from '../src/session.js';
const require=createRequire(import.meta.url),s=await createStepSession(await readFile(require.resolve('replicad-opencascadejs/wasm')));
let checks=0;const ok=(x,m)=>{assert.ok(x,m);checks++},eq=(a,b)=>{assert.equal(a,b);checks++},near=(a,b)=>ok(Math.abs(a-b)<1e-5,`${a} != ${b}`);
const load=async p=>(await s.execute('open',{file:new Uint8Array(await (await p.blobSTEP()).arrayBuffer())})).model;
const extrude=pts=>{const f=makePolygon(pts.map(([x,y])=>[x,y,0])),v=new Vector([0,0,8]);try{return basicFaceExtrusion(f,v);}finally{v.delete();f.delete();}};
const stock=extrude([[0,0],[30,0],[30,20],[10,20],[0,10]]);
const compound=makeCompound([stock.clone(),makeBox([50,0,0],[60,10,8])]);
const cutArea=26*16-(6+2*Math.SQRT2)**2/2;
const pick=m=>m.faces.find(f=>f.polygonRecess&&f.normal[2]>.99);
const req=(m,f)=>({revision:m.revision,edges:[f.key],mode:'recess',target:'face',size:2,depth:2,bodyKey:f.bodyKeys[0]});
const loss=(m,n)=>near(m.volume-n.volume,cutArea*2);
const refuse=async(d,re)=>{await assert.rejects(s.execute('edit',d),re);checks++;};
try{
 const m=await load(compound),f=pick(m),other=m.bodies.find(b=>b.key!==f.bodyKeys[0]);ok(f);near(f.area,550);eq(f.polygonRecess.points.length,5);near(f.polygonRecess.area,550);
 eq(m.faces.filter(g=>g.polygonRecess).length,2);
 const d=req(m,f);
 for(const bad of [{target:'edge'},{edges:[f.key,f.key]},{revision:m.revision-1},{size:0},{size:11},{size:100},{depth:0},{depth:-1},{depth:8},{depth:9},{bodyKey:other.key}])await refuse({...d,...bad});
 const p=await s.execute('preview',d);eq(p.model.revision,null);eq(p.model.undo,0);near(p.usedDepth,2);loss(m,p.model);eq(p.model.bodies.length,2);ok(p.model.bodies.some(b=>b.id===other.id));
 const floor=p.model.faces.find(g=>g.polygonRecess&&g.normal[2]>.99&&g.polygonRecess.points.every(a=>Math.abs(a[2]-6)<1e-7));
 ok(floor);near(floor.area,cutArea);near(floor.polygonRecess.area,cutArea);eq(floor.polygonRecess.points.length,5);
 const rim=p.model.faces.find(g=>g.kind==='PLANE'&&g.normal[2]>.99&&g.wires.length===2&&Math.abs(g.area-(550-cutArea))<1e-6);
 ok(rim);ok(rim.wires.every(w=>w.edges.length===5&&w.complete));ok(!rim.polygonRecess);
 // Every offset corner must be exactly 2 mm from its two adjacent original support lines.
 const expected=[[2,2],[28,2],[28,18],[18-10+2*Math.SQRT2,18],[2,12-2*Math.SQRT2]];
 for(const p of expected)ok(floor.polygonRecess.points.some(q=>Math.hypot(p[0]-q[0],p[1]-q[1])<1e-6));
 const c=(await s.execute('edit',d)).model;eq(c.undo,1);loss(m,c);near(c.volume,p.model.volume);
 const undo=(await s.execute('undo')).model;near(undo.volume,m.volume);eq(undo.undo,0);
 await refuse(d,/stale|revision/);
 const redo=(await s.execute('redo')).model;near(redo.volume,c.volume);
 const exp=await s.execute('export'),r=(await s.execute('open',{file:new Uint8Array(await exp.file.arrayBuffer())})).model;
 near(r.volume,c.volume);eq(r.bodies.length,2);ok(r.faces.some(g=>g.polygonRecess&&Math.abs(g.area-cutArea)<1e-6&&g.polygonRecess.points.every(a=>Math.abs(a[2]-6)<1e-7)));
 const rot=stock.clone().rotate(31,[0,0,0],[0,1,0]);
 try{const b=await load(rot),f=b.faces.find(g=>g.polygonRecess&&g.normal[2]>.8&&g.normal[0]>.4);ok(f);loss(b,(await s.execute('edit',req(b,f))).model);}finally{rot.delete();}
 const b=await load(stock),bottom=b.faces.find(g=>g.polygonRecess&&g.normal[2]<-.99);ok(bottom);
 const e=await s.execute('edit',req(b,bottom));loss(b,e.model);ok(e.model.faces.some(g=>g.polygonRecess&&g.normal[2]<-.99&&g.polygonRecess.points.every(a=>Math.abs(a[2]-2)<1e-7)));
 const cutter=makeCylinder(3,7,[18,8,-1]),voided=stock.cut(cutter);
 try{const v=await load(voided),f=pick(v);ok(f);await refuse({...req(v,f),depth:3},/intersects/);
 const bad=v.faces.find(g=>g.kind==='PLANE'&&g.normal[2]<-.99&&g.wires.length===2);ok(bad&&!bad.polygonRecess);await refuse(req(v,bad),/hole-free/);
 eq((await s.execute('edit',{...req(v,f),depth:1})).model.undo,1);
 }finally{voided.delete();cutter.delete();}
 const concave=extrude([[0,0],[30,0],[30,10],[10,10],[10,20],[0,20]]);
 try{const m=await load(concave),f=m.faces.find(g=>g.normal?.[2]>.99);ok(f&&!f.polygonRecess&&!f.recess);await refuse(req(m,f),/hole-free/);}finally{concave.delete();}
 // Genuine 3-edge right triangle: inradius 4, unit border gives 3/4
 // linear scale, floor area 96*(3/4)^2=54 mm2.
 const triangular=extrude([[0,0],[12,0],[0,16]]);
 try{const m=await load(triangular),f=pick(m);ok(f);eq(f.polygonRecess.points.length,3);near(f.area,96);
 const c=(await s.execute('edit',{...req(m,f),size:1})).model;near(m.volume-c.volume,108);
 ok(c.faces.some(g=>g.polygonRecess&&g.polygonRecess.points.length===3&&Math.abs(g.area-54)<1e-6));}
 finally{triangular.delete();}
 // Narrow clipped corner disappears before the main polygon would collapse.
 const clip=extrude([[0,0],[30,0],[30,20],[0.5,20],[0,19.5]]);
 try{const m=await load(clip),f=pick(m);ok(f);await refuse({...req(m,f),size:2},/collapses or changes/);}finally{clip.delete();}
 if(process.argv[2])await writeFile(process.argv[2],new Uint8Array(await (await compound.blobSTEP()).arrayBuffer()));
 console.log(`PASS ${checks} native convex polygon recess checks`);
}finally{await s.dispose();compound.delete();stock.delete();}

