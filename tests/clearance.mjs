// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {createRequire} from "node:module";
import {makeBox,makeCylinder,makeCompound} from "replicad";
import {createStepSession} from "../src/session.js";
const require=createRequire(import.meta.url);
const c=await createStepSession(await readFile(require.resolve("replicad-opencascadejs/wasm")));
let checks=0;
function eq(a,b){assert.equal(a,b);checks++;}
function near(a,b){assert.ok(Math.abs(a-b)<1e-6,`${a} != ${b}`);checks++;}
try{
  const a=makeBox([0,0,0],[4,4,4]),b=makeBox([7,0,0],[11,4,4]),compound=makeCompound([a,b]);
  const file=await compound.blobSTEP();a.delete();b.delete();compound.delete();
  const m=(await c.execute("open",{file:await file.arrayBuffer()})).model;
  const top=m.faces.filter(f=>f.normal?.[2]>0.99);
  eq(top.length,2);
  const req={revision:m.revision,target:"face",keys:top.map(f=>f.key)};
  const r=await c.execute("measure",req);
  near(r.distance,3);near(r.points[0][2],4);near(r.points[1][2],4);
  near(Math.hypot(...r.points[0].map((x,i)=>x-r.points[1][i])),3);
  eq(r.revision,m.revision);assert.ok(r.solutions>=1);checks++;
  const reversed=await c.execute("measure",{...req,keys:req.keys.slice().reverse()});near(reversed.distance,3);
  await assert.rejects(c.execute("measure",{...req,bodyKey:top[0].bodyKeys[0]}),/exclusive/);checks++;
  await assert.rejects(c.execute("measure",{...req,keys:[top[0].key,99999]}),/unknown/);checks++;
  await assert.rejects(c.execute("measure",{...req,keys:[top[0].key,top[0].key]}),/distinct/);checks++;
  await assert.rejects(c.execute("measure",{...req,revision:null}),/stale/);checks++;
  const vertices=m.vertices.filter(v=>v.point[1]===0&&v.point[2]===0&&[4,7].includes(v.point[0]));
  eq(vertices.length,2);near((await c.execute("measure",{revision:m.revision,target:"vertex",keys:vertices.map(v=>v.key)})).distance,3);
  const edgePair=m.edges.filter(e=>e.tips?.length===2&&e.tips.every(t=>t.point[1]===0&&t.point[2]===0));
  eq(edgePair.length,2);near((await c.execute("measure",{revision:m.revision,target:"edge",keys:edgePair.map(e=>e.key)})).distance,3);
  const side=m.faces.find(f=>f.bodyKeys[0]===top[0].bodyKeys[0]&&Math.abs(f.normal?.[0])>0.99);
  near((await c.execute("measure",{...req,keys:[top[0].key,side.key],bodyKey:top[0].bodyKeys[0]})).distance,0);
  eq((await c.execute("undo")).model,undefined);eq((await c.execute("redo")).model,undefined);
  const remesh=(await c.execute("remesh",{tolerance:.15})).model;near(remesh.volume,m.volume);eq(remesh.undo,0);
  await assert.rejects(c.execute("measure",req),/stale/);checks++;
  const again=remesh.faces.filter(f=>f.normal?.[2]>0.99);near((await c.execute("measure",{revision:remesh.revision,target:"face",keys:again.map(f=>f.key)})).distance,3);
  const exported=(await c.execute("export")).file;
  const reload=(await c.execute("open",{file:await exported.arrayBuffer()})).model;near(reload.volume,m.volume);eq(reload.bodies.length,2);
  const cylinder=makeCylinder(3,8),cyFile=await cylinder.blobSTEP();cylinder.delete();
  const cy=(await c.execute("open",{file:await cyFile.arrayBuffer()})).model;
  const rims=cy.edges.filter(e=>e.kind==="CIRCLE"&&Math.abs(e.radius-3)<1e-6);eq(rims.length,2);
  near((await c.execute("measure",{revision:cy.revision,target:"edge",keys:rims.map(e=>e.key)})).distance,8);
  console.log(`Native trimmed clearance: ${checks} checks passed`);
}finally{await c.dispose();}
