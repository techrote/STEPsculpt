// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {createRequire} from "node:module";
import {makeBox,makeCylinder,makeCompound} from "replicad";
import {createStepSession} from "../src/session.js";
const require=createRequire(import.meta.url),c=await createStepSession(await readFile(require.resolve("replicad-opencascadejs/wasm")));
let checks=0;
function eq(a,b){assert.equal(a,b);checks++;}
function near(a,b,tol=1e-5){assert(Math.abs(a-b)<tol,`${a} != ${b}`);checks++;}
async function open(s){try{return (await c.execute("open",{file:await (await s.blobSTEP()).arrayBuffer()})).model;}finally{s.delete();}}
try {
  // A 12x8x4 part with a bore parallel to the chosen plane; the diagonal
  // section x=z has a 4sqrt(2) by 8 exterior rectangle and central 4-wide void.
  const box=makeBox([-6,-4,-2],[6,4,2]),hole=makeCylinder(2,10,[0,-5,0],[0,1,0]);
  const part=box.cut(hole);box.delete();hole.delete();
  const m=await open(part),req={revision:m.revision,axis:"custom",normal:[1,0,-1],offset:0};
  const r=await c.execute("section",req);
  near(r.normal[0],Math.SQRT1_2);near(r.normal[2],-Math.SQRT1_2);eq(r.normal[1],0);
  near(r.coordinate,0);eq(r.region.status,"measured");
  // two disjoint material rectangles, each (2sqrt(2)-2) x 8.
  near(r.region.total,16*(2*Math.SQRT2-2));eq(r.region.parts.length,2);eq(r.region.parts.every(p=>p.faces===1),true);
  near(r.length,4*(2*Math.SQRT2-2)+32);
  const pts=r.segments;for(let i=0;i<pts.length;i+=3)assert(Math.abs((pts[i]-pts[i+2])*Math.SQRT1_2)<1e-5);checks++;
  const scaled=await c.execute("section",{...req,normal:[10,0,-10]});
  near(scaled.region.total,r.region.total);near(scaled.length,r.length);
  const rev=await c.execute("section",{...req,normal:[-1,0,1]});
  near(rev.region.total,r.region.total);near(rev.length,r.length);
  const axis=await c.execute("section",{...req,normal:[0,0,1],offset:1});
  const z=await c.execute("section",{revision:m.revision,axis:"z",offset:1});
  near(axis.length,z.length);near(axis.region.total,z.region.total);
  const shifted=await c.execute("section",{...req,offset:1});
  const reversed=await c.execute("section",{...req,normal:[-1,0,1],offset:-1});
  near(shifted.region.total,reversed.region.total);near(shifted.length,reversed.length);
  const off=await c.execute("section",{...req,offset:20});
  eq(off.edges.length,0);near(off.region.total,0);
  for(const normal of [[0,0,0],[NaN,0,1],[Infinity,1,0],[1,2],[1,2,3,4],["1",0,0],[1e-15,0,0],[1e10,0,0]]) {
    await assert.rejects(c.execute("section",{...req,normal}),/normal/);checks++;
  }
  await assert.rejects(c.execute("section",{...req,faceKey:1}),/reference/);checks++;
  await assert.rejects(c.execute("section",{...req,axis:"z"}),/normal/);checks++;
  await assert.rejects(c.execute("section",{...req,offset:Infinity}),/finite/);checks++;
  await assert.rejects(c.execute("section",{...req,revision:0}),/stale/);checks++;
  eq((await c.execute("undo")).model,undefined);eq((await c.execute("redo")).model,undefined);
  const f=await c.execute("export"),reload=(await c.execute("open",{file:await f.file.arrayBuffer()})).model;
  near(reload.volume,m.volume);eq(reload.bodies.length,m.bodies.length);
  await assert.rejects(c.execute("section",req),/stale/);checks++;
  const rr=await c.execute("section",{...req,revision:reload.revision});near(rr.region.total,r.region.total);
  // independently counted bodies with an oblique diagonal cut.
  const a=makeBox([-2,-2,-2],[2,2,2]),b=makeBox([-2,6,-2],[2,10,2]),comp=makeCompound([a,b]);a.delete();b.delete();
  const multi=await open(comp),s=await c.execute("section",{revision:multi.revision,axis:"custom",normal:[1,0,-1],offset:0});
  eq(s.region.status,"measured");eq(s.region.parts.length,2);near(s.region.total,32*Math.SQRT2);near(s.length,16*(Math.SQRT2+1));
  console.log(`Native oblique section: ${checks} checks passed`);
} finally{await c.dispose();}
