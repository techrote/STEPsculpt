// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {makeBox,makeCylinder,makeCompound} from 'replicad';
import {createStepSession} from '../src/session.js';
const require=createRequire(import.meta.url),s=await createStepSession(await readFile(require.resolve('replicad-opencascadejs/wasm')));
let n=0;const ok=(v,msg)=>{assert.ok(v,msg);n++},eq=(a,b)=>{assert.equal(a,b);n++},near=(a,b)=>ok(Math.abs(a-b)<1e-5,a+' != '+b);
const load=async p=>(await s.execute('open',{file:new Uint8Array(await (await p.blobSTEP()).arrayBuffer())})).model;
const open=async f=>(await s.execute('open',{file:new Uint8Array(await f.arrayBuffer())})).model;
const request=(m,bodyKey=1,axis='z',offset=3)=>({revision:m.revision,bodyKey,axis,offset});
const reject=async(d,pattern)=>{for(const op of ['previewSplit','split']){await assert.rejects(s.execute(op,d),pattern);n++;}};
const stock=makeBox([0,0,0],[30,22,8]),tool=makeCylinder(3,10,[15,11,-1]),bored=stock.cut(tool),other=makeBox([40,0,0],[50,10,8]),assembly=makeCompound([bored.clone(),other.clone()]);
try{
 const m=await load(assembly),owner=m.bodies.find(b=>b.volume>4000),sibling=m.bodies.find(b=>b.key!==owner.key),d=request(m,owner.key);
 const A=660-9*Math.PI,lower=A*3,upper=A*5;
 near(owner.volume,A*8);near(sibling.volume,800);
 const original=await s.execute('export');
 for(const bad of [{revision:m.revision-1},{revision:null},{bodyKey:0},{axis:'face'},{axis:'custom'},{offset:NaN},{offset:0},{offset:8},{offset:9},{offset:.000001}]){
  await reject({...d,...bad});eq((await s.execute('history')).history.currentStep,0);
 }
 const p=await s.execute('previewSplit',d);
 eq(p.model.revision,null);eq(p.model.undo,0);eq(p.model.bodies.length,3);near(p.model.volume,m.volume);
 near(p.splitVolumes[0],lower);near(p.splitVolumes[1],upper);near(p.interfaceArea,A);
 ok(p.model.bodies.some(b=>b.id===sibling.id));eq((await s.execute('history')).history.currentStep,0);
 // Export while a preview exists still reimports the original two bodies.
 const previewExport=await s.execute('export'),inspector=await createStepSession(await readFile(require.resolve('replicad-opencascadejs/wasm')));
 try{const b=(await inspector.execute('open',{file:new Uint8Array(await previewExport.file.arrayBuffer())})).model;eq(b.bodies.length,2);near(b.volume,m.volume);}
 finally{await inspector.dispose();}
 const split=await s.execute('split',d),a=split.model;eq(a.bodies.length,3);eq(a.undo,1);eq(a.redo,0);near(a.volume,m.volume);
 ok(a.bodies.some(b=>b.id===sibling.id));near(split.interfaceArea,A);near(split.splitVolumes[0],lower);near(split.splitVolumes[1],upper);
 const parts=a.bodies.filter(b=>b.id!==sibling.id);
 eq(parts.length,2);near(parts[0].volume+parts[1].volume,owner.volume);
 for(const b of parts){
  const section=a.faces.filter(f=>f.bodyKeys.length===1&&f.bodyKeys[0]===b.key&&f.kind==='PLANE'&&Math.abs(f.planeOrigin[2]-3)<1e-5);
  eq(section.length,1);near(section[0].area,A);eq(section[0].wires.length,2);
  const mesh=await s.execute('meshBody',{revision:a.revision,bodyKey:b.key});near(mesh.volume,b.volume);ok(mesh.mesh.triangles.length>0);
 }
 const ov=await s.execute('bodyOverlap',{revision:a.revision,keys:parts.map(b=>b.key)});eq(ov.status,'no-positive-volume');near(ov.volume,0);
 const h=a.history.operations[0];eq(h.mode,'splitbody');eq(h.target,'body');eq(h.axis,'z');near(h.requestedSize,3);near(h.splitVolumes[0],lower);near(h.interfaceArea,A);
 h.splitVolumes[0]=0;near((await s.execute('history')).history.operations[0].splitVolumes[0],lower);
 await reject(d,/stale/);eq((await s.execute('history')).history.currentStep,1);
 const undone=(await s.execute('undo')).model;eq(undone.bodies.length,2);near(undone.volume,m.volume);ok(undone.bodies.some(b=>b.id===owner.id));eq(undone.redo,1);
 const redone=(await s.execute('redo')).model;eq(redone.bodies.length,3);near(redone.volume,m.volume);
 const full=await s.execute('export');
 const separate=[];for(const b of redone.bodies.filter(b=>b.id!==sibling.id))separate.push([b.volume,(await s.execute('exportBody',{revision:redone.revision,bodyKey:b.key})).file]);
 for(const [v,file] of separate){const p=await open(file);eq(p.bodies.length,1);near(p.volume,v);ok(p.edges.some(e=>e.bore?.kind==='through'&&Math.abs(e.radius-3)<1e-5));}
 const round=await open(full.file);eq(round.bodies.length,3);near(round.volume,m.volume);
 const around=await s.execute('thickness',{revision:round.revision,origin:[5,5,0],direction:[0,0,1]});const intervals=around.parts.flatMap(p=>p.intervals).sort((a,b)=>a.start-b.start);eq(intervals.length,2);near(intervals[0].start,0);near(intervals[0].end,3);near(intervals[1].start,3);near(intervals[1].end,8);
 const center=await s.execute('thickness',{revision:round.revision,origin:[15,11,0],direction:[0,0,1]});near(center.total,0);
 const translated=stock.clone().translate([-55,7,-11]);try{const b=await load(translated),q=await s.execute('split',request(b,1,'x',-45));near(q.splitVolumes[0],1760);near(q.splitVolumes[1],3520);near(q.interfaceArea,176);eq(q.model.bodies.length,2);}finally{translated.delete();}
 const tilted=stock.clone().rotate(23,[0,0,0],[0,1,0]);try{const b=await load(tilted),q=await s.execute('split',request(b,1,'z',-2));eq(q.model.bodies.length,2);near(q.model.volume,b.volume);ok(q.interfaceArea>0);ok(q.splitVolumes.every(v=>v>0));}finally{tilted.delete();}
 const plate=makeBox([0,0,0],[30,22,1]);try{const b=await load(plate),q=await s.execute('split',request(b,1,'z',.4));near(q.splitVolumes[0],264);near(q.splitVolumes[1],396);near(q.interfaceArea,660);}finally{plate.delete();}
 // Real one-piece fork: slicing above its connecting foot would leave two
 // disconnected upper solids. Refuse rather than silently output three.
 const base=makeBox([0,0,0],[30,22,3]),left=makeBox([0,0,3],[9,22,8]),right=makeBox([21,0,3],[30,22,8]),union=base.fuse(left),fork=union.fuse(right);
 try{const b=await load(fork);eq(b.bodies.length,1);await reject(request(b,1,'z',6),/exactly one connected|interface/);eq((await s.execute('history')).history.currentStep,0);const q=await s.execute('split',request(b,1,'x',15));eq(q.model.bodies.length,2);near(q.model.volume,b.volume);near(q.interfaceArea,66);}finally{fork.delete();union.delete();right.delete();left.delete();base.delete();}
 if(process.argv[2])await writeFile(process.argv[2],new Uint8Array(await original.file.arrayBuffer()));
 console.log('PASS '+n+' native scoped split checks; annular-interface '+A+' mm², volumes '+lower+' / '+upper+' mm³, sibling 800 mm³; same-plane volume is zero common.');
}finally{await s.dispose();assembly.delete();other.delete();bored.delete();tool.delete();stock.delete();}
