// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {makeCylinder,makeBox,makeCompound,makeEllipse,makeThreePointArc,assembleWire,makeFace,basicFaceExtrusion,Vector} from 'replicad';
import {createStepSession} from '../src/session.js';
const require=createRequire(import.meta.url),s=await createStepSession(await readFile(require.resolve('replicad-opencascadejs/wasm')));
let checks=0;const ok=(x,m)=>{assert.ok(x,m);checks++},eq=(a,b)=>{assert.equal(a,b);checks++},near=(a,b)=>ok(Math.abs(a-b)<1e-5,`${a} != ${b}`);
const load=async p=>(await s.execute('open',{file:new Uint8Array(await (await p.blobSTEP()).arrayBuffer())})).model;
const stock=makeCylinder(12,8,[0,0,0]),compound=makeCompound([stock.clone(),makeBox([30,0,0],[40,10,8])]);
const pick=m=>m.faces.find(f=>f.circularRecess?.radius===12&&f.normal[2]>.99);
const req=(m,f)=>({revision:m.revision,edges:[f.key],mode:'recess',target:'face',size:3,depth:2,bodyKey:f.bodyKeys[0]});
const loss=(m,n)=>near(m.volume-n.volume,Math.PI*81*2);
const rejects=async(d,re)=>{await assert.rejects(s.execute('edit',d),re);checks++;};
try{
 const m=await load(compound),f=pick(m),other=m.bodies.find(b=>b.key!==f.bodyKeys[0]);ok(f);eq(m.faces.filter(f=>f.circularRecess).length,2);near(f.area,Math.PI*144);
 const d=req(m,f);
 for(const bad of [{target:'edge'},{edges:[f.key,f.key]},{revision:m.revision-1},{size:0},{size:12},{size:13},{depth:0},{depth:-1},{depth:8},{depth:9},{bodyKey:other.key}])await rejects({...d,...bad});
 const p=await s.execute('preview',d);eq(p.model.revision,null);eq(p.model.undo,0);near(p.usedDepth,2);loss(m,p.model);eq(p.model.bodies.length,2);ok(p.model.bodies.some(b=>b.id===other.id));
 const floor=p.model.faces.find(g=>g.circularRecess&&g.normal[2]>.99&&Math.abs(g.circularRecess.center[2]-6)<1e-7);
 ok(floor);near(floor.circularRecess.radius,9);near(floor.area,Math.PI*81);
 ok(p.model.faces.some(g=>g.kind==='PLANE'&&g.normal[2]>.99&&g.wires.length===2&&Math.abs(g.area-Math.PI*63)<1e-6&&!g.circularRecess));
 const c=(await s.execute('edit',d)).model;eq(c.undo,1);loss(m,c);near(c.volume,p.model.volume);
 const undo=(await s.execute('undo')).model;near(undo.volume,m.volume);eq(undo.undo,0);
 const redo=(await s.execute('redo')).model;near(redo.volume,c.volume);
 const exp=await s.execute('export'),r=(await s.execute('open',{file:new Uint8Array(await exp.file.arrayBuffer())})).model;
 near(r.volume,c.volume);eq(r.bodies.length,2);ok(r.faces.some(g=>g.circularRecess&&Math.abs(g.circularRecess.radius-9)<1e-7&&Math.abs(g.circularRecess.center[2]-6)<1e-7));
 const rot=stock.clone().rotate(31,[0,0,0],[0,1,0]);
 try{const b=await load(rot),f=b.faces.find(g=>g.circularRecess&&g.normal[2]>.8&&g.normal[0]>.4);ok(f);loss(b,(await s.execute('edit',req(b,f))).model);}finally{rot.delete();}
 const b=await load(stock),bottom=b.faces.find(g=>g.circularRecess&&g.normal[2]<-.99);ok(bottom);
 const e=await s.execute('edit',req(b,bottom));loss(b,e.model);ok(e.model.faces.some(g=>g.circularRecess&&g.normal[2]<-.99&&Math.abs(g.circularRecess.center[2]-2)<1e-7));
 const cutter=makeCylinder(3,7,[0,0,-1]),voided=stock.cut(cutter);
 try{const v=await load(voided),f=pick(v);ok(f);
 await rejects({...req(v,f),depth:3},/intersects/);
 const bad=v.faces.find(g=>g.kind==='PLANE'&&g.normal[2]<-.99&&g.wires.length===2);ok(bad&&!bad.circularRecess);await rejects(req(v,bad),/hole-free/);
 const side=v.faces.find(g=>g.kind==='CYLINDRE');ok(side&&!side.circularRecess);await rejects(req(v,side),/hole-free/);
 const good=await s.execute('edit',{...req(v,f),depth:1});eq(good.model.undo,1);
 }finally{voided.delete();cutter.delete();}
 // Elliptical outline is not a circle, even though it is closed and planar.
 const ellipse=makeEllipse(12,9),arcs=[makeThreePointArc([12,0,0],[0,12,0],[-12,0,0]),makeThreePointArc([-12,0,0],[0,-12,0],[12,0,0])];
 try{
 for(const [edges,expectedEdges] of [[[ellipse],1],[arcs,2]]){
   const w=assembleWire(edges),face=makeFace(w),dir=new Vector([0,0,8]),shape=basicFaceExtrusion(face,dir);
   try{const m=await load(shape),f=m.faces.find(g=>g.normal?.[2]>.99);ok(f);eq(f.wires[0].edges.length,expectedEdges);ok(!f.circularRecess&&!f.recess);await rejects(req(m,f),/hole-free/);}
   finally{shape.delete();dir.delete();face.delete();w.delete();}
 }
 }finally{ellipse.delete();arcs.forEach(e=>e.delete());}
 if(process.argv[2])await writeFile(process.argv[2],new Uint8Array(await (await compound.blobSTEP()).arrayBuffer()));
 console.log(`PASS ${checks} native circular recess checks`);
}finally{await s.dispose();compound.delete();stock.delete();}
