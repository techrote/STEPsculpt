// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {makeBox,makeCylinder,makeCompound} from 'replicad';
import {createStepSession} from '../src/session.js';
import {rectanglePocketFrame} from '../src/planar-pocket.js';
import {capturePreset,serializePreset,parsePreset} from '../src/presets.js';
const require=createRequire(import.meta.url),s=await createStepSession(await readFile(require.resolve('replicad-opencascadejs/wasm')));
let checks=0;const ok=(x,m)=>{assert.ok(x,m);checks++},eq=(a,b)=>{assert.equal(a,b);checks++},near=(a,b)=>ok(Math.abs(a-b)<1e-5,a+' != '+b),vec=(a,b)=>a.forEach((v,i)=>near(v,b[i]));
const load=async p=>(await s.execute('open',{file:new Uint8Array(await (await p.blobSTEP()).arrayBuffer())})).model;
const box=makeBox([0,0,0],[30,22,8]),other=makeBox([40,0,0],[50,10,8]),compound=makeCompound([box.clone(),other.clone()]);
const pick=m=>m.faces.find(f=>f.recess&&f.normal[2]>.99&&Math.abs(f.recess.center[0]-15)<1e-6);
const req=(m,f)=>({mode:'rectthrough',target:'face',revision:m.revision,bodyKey:f.bodyKeys[0],edges:[f.key],size:8,pocketHeight:6,offsetU:5,offsetV:-3});
const reject=async(d,re)=>{await assert.rejects(s.execute('edit',d),re);checks++;};
const rim=(m,c,n,w=8,h=6)=>m.faces.find(f=>f.normal&&f.normal.reduce((v,x,i)=>v+x*n[i],0)>.999999&&f.wires?.some(wire=>{
 if(wire.outer||wire.edges.length!==4||!wire.complete)return false;
 const edges=wire.edges.map(k=>m.edges.find(e=>e.key===k));
 const lengths=edges.map(e=>e.length).sort((a,b)=>a-b),expected=[w,w,h,h].sort((a,b)=>a-b);
 if(lengths.some((x,i)=>Math.abs(x-expected[i])>1e-6))return false;
 const center=edges.flatMap(e=>e.tips.map(t=>t.point)).reduce((p,t)=>p.map((x,i)=>x+t[i]/8),[0,0,0]);
 return center.every((x,i)=>Math.abs(x-c[i])<1e-6);
}));
try{
 const m=await load(compound),f=pick(m);ok(f);const frame=rectanglePocketFrame(f.recess,f.normal);vec(frame.u,[1,0,0]);vec(frame.v,[0,1,0]);near(frame.width,30);near(frame.height,22);
 const d=req(m,f),sibling=m.bodies.find(b=>b.key!==d.bodyKey);
 for(const bad of [{target:'edge'},{edges:[f.key,f.key]},{revision:undefined},{revision:m.revision-1},{size:0},{pocketHeight:0},{offsetU:NaN},{offsetV:undefined},{offsetU:11},{offsetV:-8},{depth:2},{bodyKey:sibling.key}])await reject({...d,...bad});
 eq((await s.execute('history')).history.currentStep,0);
 const p=await s.execute('preview',d);near(p.usedDepth,8);near(m.volume-p.model.volume,384);eq(p.model.revision,null);eq(p.model.undo,0);eq(p.model.bodies.length,2);ok(p.model.bodies.some(b=>b.id===sibling.id));ok(rim(p.model,[20,8,8],[0,0,1]));ok(rim(p.model,[20,8,0],[0,0,-1]));
 const a=(await s.execute('edit',d)).model;near(a.volume,p.model.volume);eq(a.undo,1);eq(a.history.operations[0].mode,'rectthrough');eq(a.history.operations[0].pocketHeight,6);eq(a.history.operations[0].offsetU,5);eq(a.history.operations[0].offsetV,-3);eq(a.history.operations[0].usedDepth,8);eq(a.history.operations[0].requestedDepth,undefined);ok(a.bodies.some(b=>b.id===sibling.id));ok(rim(a,[20,8,8],[0,0,1]));ok(rim(a,[20,8,0],[0,0,-1]));
 near((await s.execute('undo')).model.volume,m.volume);near((await s.execute('redo')).model.volume,a.volume);
 const e=await s.execute('export'),round=(await s.execute('open',{file:new Uint8Array(await e.file.arrayBuffer())})).model;near(round.volume,a.volume);eq(round.bodies.length,2);ok(rim(round,[20,8,8],[0,0,1]));ok(rim(round,[20,8,0],[0,0,-1]));
 const voidProbe=await s.execute('thickness',{revision:round.revision,origin:[20,8,8],direction:[0,0,-1]});eq(voidProbe.parts.flatMap(p=>p.intervals).length,0);
 const nearProbe=await s.execute('thickness',{revision:round.revision,origin:[25,8,8],direction:[0,0,-1]});near(nearProbe.parts.flatMap(p=>p.intervals)[0].end,8);
 const rotated=box.clone().rotate(45,[0,0,0],[0,0,1]).rotate(31,[0,0,0],[0,1,0]);try{
  const b=await load(rotated),g=b.faces.find(f=>f.recess&&f.normal[2]>.8&&f.normal[0]>.4&&Math.abs(f.area-660)<1e-5);ok(g);
  const cf=rectanglePocketFrame(g.recess,g.normal),r=await s.execute('edit',req(b,g));near(b.volume-r.model.volume,384);near(r.usedDepth,8);
  const c=cf.center.map((x,i)=>x+5*cf.u[i]-3*cf.v[i]),exit=c.map((x,i)=>x-8*g.normal[i]);ok(rim(r.model,c,g.normal));ok(rim(r.model,exit,g.normal.map(x=>-x)));
 }finally{rotated.delete();}
 // Hidden center and off-axis voids, the latter do not intersect the centerline.
 for(const [a,b] of [[[18,6,3],[22,10,5]],[[16.2,5.1,3],[17,6,5]]]){
  const cav=makeBox(a,b),hollow=box.cut(cav);try{const m=await load(hollow),g=pick(m);ok(g);await reject(req(m,g),/uninterrupted|intersects a void/);eq((await s.execute('history')).history.currentStep,0);}finally{hollow.delete();cav.delete();}
 }
 // Opposite surface step creates a non-prismatic, partial exit.
 const step=makeBox([16,5,0],[18,7,2]),stepped=box.cut(step);try{const m=await load(stepped),g=pick(m);ok(g);await reject(req(m,g),/intersects a void|opposite planar exit/);eq((await s.execute('history')).history.currentStep,0);}finally{stepped.delete();step.delete();}
 const below=makeBox([18,6,-2],[22,10,0]),stack=makeCompound([box.clone(),below.clone()]);try{const m=await load(stack),g=pick(m);ok(g);await reject(req(m,g),/touches another body/);eq((await s.execute('history')).history.currentStep,0);}finally{stack.delete();below.delete();}
 const cyl=makeCylinder(10,6,[0,0,0]);try{const m=await load(cyl),g=m.faces.find(g=>g.circularRecess&&g.normal[2]>.99);ok(g);await reject(req(m,g),/rectangular planar face/);}finally{cyl.delete();}
 // Thin printed backplate: dimensions are in millimetres, no user thickness.
 const plate=makeBox([0,0,0],[30,22,1]);try{const m=await load(plate),g=pick(m),r=await s.execute('edit',req(m,g));near(r.usedDepth,1);near(m.volume-r.model.volume,48);ok(rim(r.model,[20,8,1],[0,0,1]));ok(rim(r.model,[20,8,0],[0,0,-1]));eq(r.model.bodies.length,1);}finally{plate.delete();}
 // Offset port on the lower face: V is reversed relative to the upper face.
 const lower=await load(box),bottom=lower.faces.find(f=>f.recess&&f.normal[2]<-.99&&Math.abs(f.area-660)<1e-6);
 const low=await s.execute('edit',req(lower,bottom));near(low.usedDepth,8);ok(rim(low.model,[20,14,0],[0,0,-1]));ok(rim(low.model,[20,14,8],[0,0,1]));
 // Off-aperture blind hole in opposite face remains a separate native rim.
 const oldBore=makeCylinder(1,2,[6,6,0],[0,0,1]),existing=box.cut(oldBore);try{const m=await load(existing),g=pick(m),r=await s.execute('edit',req(m,g));near(m.volume-r.model.volume,384);ok(rim(r.model,[20,8,0],[0,0,-1]));ok(r.model.edges.some(e=>e.kind==='CIRCLE'&&e.radius===1&&e.bore?.kind==='blind'));}finally{existing.delete();oldBore.delete();}
 // Edge-only contact at the exit is still not clearance.
 const tangent=makeBox([24,7,-2],[26,9,0]),pair=makeCompound([box.clone(),tangent.clone()]);try{const m=await load(pair),g=pick(m);await reject(req(m,g),/touches another body/);eq((await s.execute('history')).history.currentStep,0);}finally{pair.delete();tangent.delete();}
 const pset=capturePreset('USB slot','face','rectthrough',{size:8,pocketHeight:6,offsetU:5,offsetV:-3,depth:99});assert.deepEqual(parsePreset(serializePreset(pset)).params,{size:8,pocketHeight:6,offsetU:5,offsetV:-3});checks++;
 assert.throws(()=>capturePreset('Bad','edge','rectthrough',d));checks++;
 assert.throws(()=>parsePreset(JSON.stringify({...pset,params:{...pset.params,depth:8}})));checks++;
 if(process.argv[2])await writeFile(process.argv[2],new Uint8Array(await (await compound.blobSTEP()).arrayBuffer()));
 console.log('PASS '+checks+' native rectangular through opening checks');
}finally{await s.dispose();compound.delete();other.delete();box.delete();}

