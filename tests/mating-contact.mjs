// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {makeBox,makeCylinder,makeCompound} from 'replicad';
import {createStepSession} from '../src/session.js';
const require=createRequire(import.meta.url),s=await createStepSession(await readFile(require.resolve('replicad-opencascadejs/wasm')));
let n=0;const eq=(a,b)=>{assert.equal(a,b);n++},near=(a,b)=>{assert.ok(Math.abs(a-b)<1e-5,a+' != '+b);n++};
const load=async p=>(await s.execute('open',{file:new Uint8Array(await (await p.blobSTEP()).arrayBuffer())})).model;
const keys=(m,z0,z1)=>[m.faces.find(f=>f.kind==='PLANE'&&f.normal[2]>.999&&Math.abs(f.planeOrigin[2]-z0)<1e-7).key,m.faces.find(f=>f.kind==='PLANE'&&f.normal[2]<-.999&&Math.abs(f.planeOrigin[2]-z1)<1e-7).key];
const req=(m,k)=>({revision:m.revision,keys:k});
async function pair(a,b,fn){const c=makeCompound([a.clone(),b.clone()]);try{await fn(await load(c));}finally{c.delete();a.delete();b.delete();}}
try{
 const stock=makeBox([0,0,0],[30,22,8]),cyl=makeCylinder(3,10,[15,11,-1]),bored=stock.cut(cyl);
 try{
  const m=await load(bored),a=(await s.execute('split',{revision:m.revision,bodyKey:m.bodies[0].key,axis:'z',offset:3})).model,k=keys(a,3,3);
  const r=await s.execute('matingContact',req(a,k));eq(r.status,'full');near(r.area,660-9*Math.PI);eq(r.patches,1);eq(r.coverage[0],1);eq(r.coverage[1],1);
  const h=await s.execute('history');eq(h.revision,a.revision);eq(h.history.currentStep,1);
  const re=await s.execute('matingContact',req(a,k.slice().reverse()));near(re.area,r.area);
  await assert.rejects(s.execute('matingContact',req(a,[k[0],k[0]])),/distinct/);n++;
  await assert.rejects(s.execute('matingContact',{revision:a.revision-1,keys:k}),/stale/);n++;
  const exp=await s.execute('export'),b=(await s.execute('open',{file:new Uint8Array(await exp.file.arrayBuffer())})).model;
  near((await s.execute('matingContact',req(b,keys(b,3,3)))).area,r.area);near(b.volume,a.volume);
 }finally{bored.delete();cyl.delete();stock.delete();}
 await pair(makeBox([0,0,0],[30,22,3]),makeBox([10,0,3],[40,22,8]),async m=>{
  const r=await s.execute('matingContact',req(m,keys(m,3,3)));eq(r.status,'partial');near(r.area,440);near(r.coverage[0],2/3);near(r.coverage[1],2/3);
 });
 await pair(makeBox([0,0,0],[30,22,3]),makeBox([30,0,3],[40,22,8]),async m=>{
  const r=await s.execute('matingContact',req(m,keys(m,3,3)));eq(r.status,'no-positive-area');near(r.area,0);eq(r.patches,0);
 });
 await pair(makeBox([0,0,0],[30,22,3]),makeBox([0,0,3.2],[30,22,8]),async m=>{
  await assert.rejects(s.execute('matingContact',req(m,keys(m,3,3.2))),/coplanar/);n++;
  const top=m.faces.filter(f=>f.kind==='PLANE'&&f.normal[2]>.999).map(f=>f.key);
  await assert.rejects(s.execute('matingContact',req(m,top)),/opposed/);n++;
 });
 await pair(makeBox([0,0,0],[30,22,3]),makeBox([31,0,3],[41,22,8]),async m=>{
  const r=await s.execute('matingContact',req(m,keys(m,3,3)));eq(r.status,'no-positive-area');near(r.area,0);
 });
 const base=makeBox([0,0,0],[30,22,3]),lug=makeBox([0,0,3],[5,5,5]),stepped=base.fuse(lug);
 try{await pair(stepped.clone(),makeBox([0,0,3],[30,22,8]),async m=>{
  await assert.rejects(s.execute('matingContact',req(m,keys(m,3,3))),/positive volume/);n++;
 });}finally{stepped.delete();lug.delete();base.delete();}
 console.log('PASS '+n+' native mating contact checks; annular full area '+(660-9*Math.PI)+' mm²; partial 440 mm²; edge touch zero area; gap and same-normal refused.');
}finally{await s.dispose();}
