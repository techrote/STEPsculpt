// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import {readFile,writeFile} from "node:fs/promises";
import {createRequire} from "node:module";
import {makeBox,makeCylinder,makeCompound} from "replicad";
import {createStepSession} from "../src/session.js";
const require=createRequire(import.meta.url),wasm=await readFile(require.resolve("replicad-opencascadejs/wasm"));
const cad=await createStepSession(wasm),other=await createStepSession(wasm);
let checks=0;
const equal=(a,b)=>{assert.deepEqual(a,b);checks++;};
const ok=(x)=>{assert.ok(x);checks++;};
const near=(a,b)=>ok(Math.abs(a-b)<1e-6);
const bytes=async blob=>new Uint8Array(await blob.arrayBuffer());
const stock=makeBox([0,0,0],[20,16,5]),drill=makeCylinder(3,7,[8,8,-1],[0,0,1]),bored=stock.cut(drill),
  detached=makeCylinder(4,7,[30,8,0],[0,0,1]),assembly=makeCompound([bored,detached]);
try{
  const fixture=await bytes(await assembly.blobSTEP());
  if(process.env.EXPORT_BODY_FIXTURE)await writeFile(process.env.EXPORT_BODY_FIXTURE,fixture);
  const m=(await cad.execute("open",{file:fixture})).model;
  equal(m.bodies.length,2);
  const a=m.bodies.find(b=>Math.abs(b.volume-(1600-45*Math.PI))<1e-6),
    b=m.bodies.find(b=>Math.abs(b.volume-112*Math.PI)<1e-6);
  ok(a&&b);
  for(const bad of [{},{bodyKey:a.key},{revision:m.revision,bodyKey:999},{revision:null,bodyKey:a.key}]){
    await assert.rejects(cad.execute("exportBody",bad),/stale|ambiguous/);checks++;
  }
  const checkOne=async (model,body,expectedKind,centerX)=>{
    const result=await cad.execute("exportBody",{revision:model.revision,bodyKey:body.key});
    equal(result.revision,model.revision);equal(result.bodyKey,body.key);near(result.volume,body.volume);
    const imported=(await other.execute("open",{file:await bytes(result.file)})).model;
    equal(imported.bodies.length,1);near(imported.volume,body.volume);
    ok(imported.faces.some(f=>f.kind===expectedKind));
    ok(imported.edges.some(e=>e.kind==="CIRCLE"&&Math.abs(e.center[0]-centerX)<1e-6));
    return imported;
  };
  await checkOne(m,a,"CYLINDRE",8);await checkOne(m,b,"CYLINDRE",30);
  const top=m.edges.find(e=>e.bodyKeys[0]===a.key&&e.kind==="CIRCLE"&&e.center[2]>4.9);
  ok(top);
  const req={mode:"chamfer",size:.4,target:"edge",edges:[top.key],revision:m.revision,bodyKey:a.key};
  const preview=(await cad.execute("preview",req)).model;equal(preview.revision,null);
  await assert.rejects(cad.execute("exportBody",{revision:preview.revision,bodyKey:a.key}),/stale/);checks++;
  await checkOne(m,a,"CYLINDRE",8);
  const finished=(await cad.execute("edit",req)).model;
  equal(finished.undo,1);
  const newA=finished.bodies.find(x=>x.id!==b.id),newB=finished.bodies.find(x=>x.id===b.id);
  ok(newA&&newB);
  const hist=await cad.execute("history");
  const one=await checkOne(finished,newA,"CONE",8);
  near(one.volume,newA.volume);await checkOne(finished,newB,"CYLINDRE",30);
  equal(await cad.execute("history"),hist);
  await assert.rejects(cad.execute("exportBody",{revision:m.revision,bodyKey:a.key}),/stale/);checks++;
  const all=(await other.execute("open",{file:await bytes((await cad.execute("export")).file)})).model;
  equal(all.bodies.length,2);near(all.volume,finished.volume);
  const undo=(await cad.execute("undo")).model;near(undo.volume,m.volume);equal(undo.redo,1);
  const original=undo.bodies.find(x=>Math.abs(x.volume-a.volume)<1e-6);
  ok(original);await checkOne(undo,original,"CYLINDRE",8);
  equal((await cad.execute("history")).history.currentStep,0);
  const remesh=(await cad.execute("remesh",{tolerance:.01})).model;
  await assert.rejects(cad.execute("exportBody",{revision:undo.revision,bodyKey:original.key}),/stale/);checks++;
  await checkOne(remesh,remesh.bodies.find(x=>x.id===original.id),"CYLINDRE",8);
  console.log("Scoped native export: "+checks+" checks; both bodies, edited conical finish, placement, stale/preview rejection, full export and history.");
}finally{
  assembly.delete();detached.delete();bored.delete();drill.delete();stock.delete();
  await other.dispose();await cad.dispose();
}
