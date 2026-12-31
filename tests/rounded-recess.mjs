// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {makeBox,makeCylinder,makeCompound} from 'replicad';
import {createStepSession} from '../src/session.js';
const require=createRequire(import.meta.url),s=await createStepSession(await readFile(require.resolve('replicad-opencascadejs/wasm')));
let checks=0;
const ok=(x,m)=>{assert.ok(x,m);checks++},eq=(a,b)=>{assert.equal(a,b);checks++},near=(a,b)=>ok(Math.abs(a-b)<1e-5,`${a} != ${b}`);
const load=async p=>(await s.execute('open',{file:new Uint8Array(await (await p.blobSTEP()).arrayBuffer())})).model;
const box=makeBox([0,0,0],[30,22,8]),
 stock=box.fillet(e=>Math.abs(e.length-8)<1e-7?5:null),
 compound=makeCompound([stock.clone(),makeBox([40,0,0],[50,10,8])]);
const stockArea=30*22-(4-Math.PI)*25,innerArea=26*18-(4-Math.PI)*9;
const pick=m=>m.faces.find(f=>f.roundedRecess&&f.normal[2]>.99);
const req=(m,f)=>({revision:m.revision,edges:[f.key],mode:'recess',target:'face',size:2,depth:2,bodyKey:f.bodyKeys[0]});
const loss=(m,n)=>near(m.volume-n.volume,innerArea*2);
const refuse=async(d,re)=>{await assert.rejects(s.execute('edit',d),re);checks++;};
const dims=(f,w,h,r)=>{ok(f);const rr=f.roundedRecess;ok(rr);near(rr.radius,r);near(Math.min(rr.width,rr.height),Math.min(w,h));near(Math.max(rr.width,rr.height),Math.max(w,h));};
try{
 const m=await load(compound),f=pick(m);ok(f,'native rounded rectangle must be eligible');
 const other=m.bodies.find(b=>b.key!==f.bodyKeys[0]);eq(m.faces.filter(g=>g.roundedRecess).length,2);
 dims(f,30,22,5);near(f.area,stockArea);eq(f.wires[0].edges.length,8);
 const d=req(m,f);
 for(const bad of [{target:'edge'},{edges:[f.key,f.key]},{revision:m.revision-1},{revision:undefined},{size:0},{size:5},{size:6},{depth:0},{depth:-1},{depth:8},{depth:9},{bodyKey:other.key}])await refuse({...d,...bad});
 const p=await s.execute('preview',d);eq(p.model.revision,null);eq(p.model.undo,0);near(p.usedDepth,2);loss(m,p.model);eq(p.model.bodies.length,2);ok(p.model.bodies.some(b=>b.id===other.id));
 const floor=p.model.faces.find(g=>g.roundedRecess&&g.normal[2]>.99&&Math.abs(g.roundedRecess.center[2]-6)<1e-7);
 dims(floor,26,18,3);near(floor.area,innerArea);
 const rim=p.model.faces.find(g=>g.kind==='PLANE'&&g.normal[2]>.99&&g.wires.length===2&&Math.abs(g.area-(stockArea-innerArea))<1e-6);
 ok(rim);eq(rim.wires.every(w=>w.edges.length===8&&w.complete),true);ok(!rim.roundedRecess);
 const c=(await s.execute('edit',d)).model;eq(c.undo,1);loss(m,c);near(c.volume,p.model.volume);
 const undo=(await s.execute('undo')).model;near(undo.volume,m.volume);eq(undo.undo,0);
 const redo=(await s.execute('redo')).model;near(redo.volume,c.volume);
 const exp=await s.execute('export'),r=(await s.execute('open',{file:new Uint8Array(await exp.file.arrayBuffer())})).model;
 near(r.volume,c.volume);eq(r.bodies.length,2);dims(r.faces.find(g=>g.roundedRecess&&Math.abs(g.roundedRecess.center[2]-6)<1e-7),26,18,3);
 const rot=stock.clone().rotate(31,[0,0,0],[0,1,0]).rotate(25,[0,0,0],[0,0,1]);
 try{const b=await load(rot),f=b.faces.find(g=>g.roundedRecess&&g.normal[2]>.8&&g.normal[0]>.4);dims(f,30,22,5);loss(b,(await s.execute('edit',req(b,f))).model);}finally{rot.delete();}
 const b=await load(stock),bottom=b.faces.find(g=>g.roundedRecess&&g.normal[2]<-.99);
 dims(bottom,30,22,5);const e=await s.execute('edit',req(b,bottom));loss(b,e.model);dims(e.model.faces.find(g=>g.roundedRecess&&g.normal[2]<-.99&&Math.abs(g.roundedRecess.center[2]-2)<1e-7),26,18,3);
 const tool=makeCylinder(3,7,[15,11,-1]),voided=stock.cut(tool);
 try{const v=await load(voided),f=pick(v);ok(f);await refuse({...req(v,f),depth:3},/intersects/);
 const bad=v.faces.find(g=>g.kind==='PLANE'&&g.normal[2]<-.99&&g.wires.length===2);ok(bad&&!bad.roundedRecess);await refuse(req(v,bad),/hole-free/);
 const side=v.faces.find(g=>g.kind==='CYLINDRE');ok(side&&!side.roundedRecess);await refuse(req(v,side),/hole-free/);
 const good=await s.execute('edit',{...req(v,f),depth:1});eq(good.model.undo,1);
 }finally{voided.delete();tool.delete();}
 // Distinct radius on one native corner: same edge count, not same family.
 const unequal=box.fillet(e=>{if(Math.abs(e.length-8)>=1e-7)return null;const p=e.startPoint;try{const [x,y]=p.toTuple();return x<1e-6&&y<1e-6?3:5;}finally{p.delete();}});
 try{const m=await load(unequal),f=m.faces.find(g=>g.normal?.[2]>.99);ok(f);eq(f.wires[0].edges.length,8);ok(!f.roundedRecess&&!f.recess&&!f.circularRecess);await refuse(req(m,f),/hole-free/);}
 finally{unequal.delete();}
 if(process.argv[2])await writeFile(process.argv[2],new Uint8Array(await (await compound.blobSTEP()).arrayBuffer()));
 console.log(`PASS ${checks} native rounded-rectangle recess checks`);
}finally{await s.dispose();compound.delete();stock.delete();box.delete();}
