// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {makeBox,makeCylinder,makeCompound} from 'replicad';
import {createStepSession} from '../src/session.js';
const require=createRequire(import.meta.url),s=await createStepSession(await readFile(require.resolve('replicad-opencascadejs/wasm')));
let checks=0;const ok=(x,m)=>{assert.ok(x,m);checks++},eq=(a,b)=>{assert.equal(a,b);checks++},near=(a,b)=>ok(Math.abs(a-b)<1e-5,`${a} != ${b}`);
const load=async p=>(await s.execute('open',{file:new Uint8Array(await (await p.blobSTEP()).arrayBuffer())})).model;
const box=makeBox([0,0,0],[30,22,8]),compound=makeCompound([box.clone(),makeCylinder(4,9,[45,8,-1])]);
const pick=m=>m.faces.find(f=>f.recess&&f.normal[2]>.99&&f.recess.center[2]>7.99);
const request=(m,f)=>({revision:m.revision,edges:[f.key],mode:'recess',target:'face',size:3,depth:2,bodyKey:f.bodyKeys[0]});
const loss=(m,n)=>near(m.volume-n.volume,24*16*2);
try{
 const m=await load(compound),face=pick(m),independent=m.bodies.find(b=>b.key!==face.bodyKeys[0]);ok(face);eq(m.faces.filter(f=>f.recess).length,6);near(face.area,660);
 const req=request(m,face);
 for(const invalid of [{target:'edge'},{edges:[face.key,face.key]},{revision:m.revision-1},{revision:undefined},{size:0},{size:11},{size:12},{depth:0},{depth:-1},{depth:8},{depth:9},{bodyKey:independent.key}]){
  await assert.rejects(s.execute('edit',{...req,...invalid}));checks++;
 }
 const p=await s.execute('preview',req);eq(p.model.revision,null);eq(p.model.undo,0);near(p.usedDepth,2);loss(m,p.model);eq(p.model.bodies.length,2);ok(p.model.bodies.some(b=>b.id===independent.id));
 const floor=p.model.faces.find(f=>f.recess&&f.normal[2]>.99&&Math.abs(f.recess.center[2]-6)<1e-7);
 ok(floor);near(floor.area,384);ok(p.model.faces.some(f=>f.kind==='PLANE'&&f.normal[2]>.99&&f.wires.length===2&&Math.abs(f.area-276)<1e-6));
 const c=(await s.execute('edit',req)).model;eq(c.undo,1);loss(m,c);near(c.volume,p.model.volume);
 const undo=(await s.execute('undo')).model;near(undo.volume,m.volume);eq(undo.undo,0);const redo=(await s.execute('redo')).model;near(redo.volume,c.volume);
 const exp=await s.execute('export'),r=(await s.execute('open',{file:new Uint8Array(await exp.file.arrayBuffer())})).model;
 near(r.volume,c.volume);eq(r.bodies.length,2);ok(r.faces.some(f=>f.recess&&Math.abs(f.area-384)<1e-6&&Math.abs(f.recess.center[2]-6)<1e-7));
 // Rotated local face, not the world Z axis.
 const rot=box.clone().rotate(31,[0,0,0],[0,1,0]);
 try{const b=await load(rot),f=b.faces.find(g=>g.recess&&g.normal[2]>.8&&g.normal[0]>.4);ok(f);const e=await s.execute('edit',request(b,f));loss(b,e.model);eq(e.model.bodies.length,1);}finally{rot.delete();}
 // Opposite side opens inward in the opposite direction.
 const b=await load(box),f=b.faces.find(g=>g.recess&&g.normal[2]<-.99);ok(f);const e=await s.execute('edit',request(b,f));loss(b,e.model);ok(e.model.faces.some(g=>g.recess&&g.normal[2]<-.99&&Math.abs(g.recess.center[2]-2)<1e-7));
 // A hidden bore approaching the selected face from below: exact cutter volume must fail.
 const tool=makeCylinder(3,7,[15,11,-1]),pocketVoid=box.cut(tool);
 try{const v=await load(pocketVoid),f=pick(v);ok(f);await assert.rejects(s.execute('edit',{...request(v,f),depth:3}),/intersects/);checks++;
 const bottom=v.faces.find(g=>g.kind==='PLANE'&&g.normal[2]<-.99&&g.wires.length===2);ok(bottom&&!bottom.recess);await assert.rejects(s.execute('edit',request(v,bottom)),/hole-free/);checks++;
 const good=await s.execute('edit',{...request(v,f),depth:1});eq(good.model.undo,1);
 }finally{pocketVoid.delete();tool.delete();}
 if(process.argv[2])await writeFile(process.argv[2],new Uint8Array(await (await compound.blobSTEP()).arrayBuffer()));
 console.log(`PASS ${checks} native recess checks`);
}finally{await s.dispose();compound.delete();box.delete();}
