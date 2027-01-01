// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {makeBox,makeCylinder,makeCompound} from 'replicad';
import {createStepSession} from '../src/session.js';
const require=createRequire(import.meta.url),s=await createStepSession(await readFile(require.resolve('replicad-opencascadejs/wasm')));
let checks=0;
const eq=(a,b)=>{assert.equal(a,b);checks++},near=(a,b,t=1e-5)=>{assert.ok(Math.abs(a-b)<t,`${a} != ${b}`);checks++};
const open=async p=>{try{return (await s.execute('open',{file:await (await p.blobSTEP()).arrayBuffer()})).model;}finally{p.delete();}};
const probe=(m,origin,direction)=>s.execute('thickness',{revision:m.revision,origin,direction});
function spans(r,expected){
 eq(r.parts.length,expected.length);
 const actual=r.parts.map(p=>p.intervals.map(i=>[i.start,i.end])).sort((a,b)=>(a[0]?.[0]??Infinity)-(b[0]?.[0]??Infinity));
 for(let k=0;k<expected.length;k++){eq(actual[k].length,expected[k].length);for(let i=0;i<actual[k].length;i++){near(actual[k][i][0],expected[k][i][0]);near(actual[k][i][1],expected[k][i][1]);}}
 near(r.total,expected.flat().reduce((s,[a,b])=>s+b-a,0));
 for(const p of r.parts)near(p.total,p.intervals.reduce((s,v)=>s+v.length,0));
}
async function reject(job,re){await assert.rejects(job,re);checks++;}
try{
 const stock=makeBox([-10,-5,-4],[10,5,4]),hole=makeCylinder(2,10,[0,0,-5]),part=stock.cut(hole);stock.delete();hole.delete();
 if(process.env.STEP_THICKNESS_FILE)await writeFile(process.env.STEP_THICKNESS_FILE,new Uint8Array(await (await part.blobSTEP()).arrayBuffer()));
 const m=await open(part.clone());
 spans(await probe(m,[0,0,0],[1,0,0]),[[[-10,-2],[2,10]]]);
 spans(await probe(m,[0,0,0],[0,0,1]),[[]]);
 spans(await probe(m,[4,0,0],[0,0,1]),[[[-4,4]]]);
 spans(await probe(m,[4,0,0],[0,0,-2]),[[[-4,4]]]);
 spans(await probe(m,[21,0,0],[0,0,1]),[[]]);
 await reject(probe(m,[0,5,0],[1,0,0]),/native boundary/);
 await reject(probe(m,[2,0,0],[0,0,1]),/native boundary/);
 await reject(probe(m,[0,0,4],[1,0,0]),/native boundary/);
 await reject(probe(m,[0,0,0],[0,0,0]),/direction/);
 await reject(probe(m,[0,NaN,0],[1,0,0]),/finite/);
 await reject(probe(m,[1e10,0,0],[1,0,0]),/finite/);
 await reject(probe({...m,revision:m.revision-1},[0,0,0],[1,0,0]),/stale/);
 // Queue arguments must be copied, not read from later caller mutations.
 const origin=[1,0,0],direction=[2,0,0],pending=probe(m,origin,direction);
 origin[0]=100;direction[0]=0;direction[2]=1;
 spans(await pending,[[[-11,-3],[1,9]]]);
 spans(await probe(m,[1,0,0],[-2,0,0]),[[[-9,-1],[3,11]]]);
 const h=await s.execute('history');eq(h.revision,m.revision);eq(h.history.operations.length,0);
 const exp=await s.execute('export'),again=(await s.execute('open',{file:await exp.file.arrayBuffer()})).model;
 near(m.volume,again.volume);eq(m.bodies.length,again.bodies.length);
 spans(await probe(again,[0,0,0],[1,0,0]),[[[-10,-2],[2,10]]]);
 const tilted=part.rotate(35,[0,0,0],[0,1,0]),t=tilted.translate([100,-20,35]);tilted.delete();part.delete();
 const tm=await open(t),r=35*Math.PI/180;
 spans(await probe(tm,[100,-20,35],[Math.cos(r),0,-Math.sin(r)]),[[[-10,-2],[2,10]]]);
 const a=makeBox([0,0,0],[4,4,4]),b=makeBox([7,0,0],[11,4,4]),c=makeBox([20,0,5],[24,4,9]);
 const compound=makeCompound([a,b,c]);a.delete();b.delete();c.delete();const multi=await open(compound);
 spans(await probe(multi,[0,2,2],[1,0,0]),[[[0,4]],[[7,11]],[]]);
 const overlapping=[makeBox([0,0,0],[4,4,4]),makeBox([2,0,0],[6,4,4])],ov=makeCompound(overlapping);overlapping.forEach(x=>x.delete());
 const om=await open(ov);spans(await probe(om,[0,2,2],[1,0,0]),[[[0,4]],[[2,6]]]);
 const cylinder=await open(makeCylinder(2,4,[0,0,-2]));
 const chord=Math.sqrt(4-1.5**2);
 spans(await probe(cylinder,[0,1.5,0],[1,0,0]),[[[-chord,chord]]]);
 spans(await probe(cylinder,[0,2,0],[1,0,0]),[[]]);
 const many=Array.from({length:33},(_,i)=>makeBox([i*2,0,0],[i*2+1,1,1])),mc=makeCompound(many);many.forEach(x=>x.delete());
 const lm=await open(mc);await reject(probe(lm,[0,.5,.5],[1,0,0]),/32 native bodies/);
 console.log(`PASS ${checks} actual native line-material interval checks`);
}finally{await s.dispose();}
