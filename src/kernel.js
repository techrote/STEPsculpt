// SPDX-License-Identifier: AGPL-3.0-only
import init from "replicad-opencascadejs";
import {setOC,importSTEP,isShape3D,measureVolume,makeBox,iterTopo} from "replicad";
let oc,shape,ids=new Map();
const past=[],future=[],options={tolerance:.04,angularTolerance:.2};
function clear(a){for(const s of a.splice(0))s.delete();}
function validate(s){
  if(!isShape3D(s)||s.isNull)throw Error("No CAD solid was found.");
  const iter=iterTopo(s.wrapped,"solid"), first=iter.next();
  if(first.done)throw Error("Open surfaces and wire sketches are not editable solids.");
  first.value.delete();iter.return?.();
  const check=new oc.BRepCheck_Analyzer(s.wrapped,true,false,false);
  try{if(!check.IsValid())throw Error("The CAD kernel found invalid topology.");}finally{check.delete();}
}
function read(s){
  const m=s.mesh(options),e=s.meshEdges(options);
  if(!m.triangles.length||m.triangles.length>1500000||e.edgeGroups.length>16000)throw Error("The display mesh is empty or too large. Export fewer bodies.");
  return {positions:Float32Array.from(m.vertices),normals:Float32Array.from(m.normals),
    triangles:Uint32Array.from(m.triangles),lines:Float32Array.from(e.lines),
    edges:e.edgeGroups.map((g,i)=>({...g,key:i+1})),volume:Math.abs(measureVolume(s))};
}
function select(s,m){shape=s;ids=new Map(m.edges.map(g=>[g.key,g.edgeId]));return{model:m};}
async function run(op,d){
  if(op==="init"){
    const z=Uint8Array.from(atob(d.wasm),c=>c.charCodeAt(0));
    const stream=new Blob([z]).stream().pipeThrough(new DecompressionStream("gzip"));
    const module=new WebAssembly.Module(await new Response(stream).arrayBuffer());
    oc=await init({instantiateWasm(imports, ready){const instance=new WebAssembly.Instance(module,imports);ready(instance,module);return instance.exports;},print:()=>{},printErr:()=>{}});
    setOC(oc);return {};
  }
  if(!oc)throw Error("The CAD kernel is not ready.");
  if(op==="open"||op==="demo"){
    if(op==="open"){
      const h=new TextDecoder().decode(d.file.slice(0,4096));
      if(!/^\s*ISO-10303-21\s*;/i.test(h))throw Error("Not a plain-text STEP Part 21 file.");
    }
    const s=op==="demo"?makeBox([0,0,0],[30,22,15]):await importSTEP(new Blob([d.file]));
    let m;
    try{validate(s);m=read(s);}catch(e){s.delete();throw e;}
    shape?.delete();clear(past);clear(future);return select(s,m);
  }
  if(!shape)throw Error("Open a STEP solid first.");
  if(op==="edit"){
    if(!["chamfer","fillet"].includes(d.mode)||!Number.isFinite(d.size)||d.size<=0)throw Error("Enter a positive size in millimeters.");
    const chosen=new Set(d.edges.map(k=>ids.get(k)).filter(x=>x!==undefined));
    if(!chosen.size)throw Error("Select at least one solid edge.");
    let s,m;
    try{
      s=shape[d.mode](e=>chosen.has(e.hashCode)?d.size:null);
      if(s.isSame(shape))throw Error("No change");
      validate(s);m=read(s);
    }catch(e){s?.delete();throw Error("No valid "+d.mode+" at that size. Try a smaller value or fewer edges.");}
    past.push(shape);if(past.length>20)past.shift().delete();
    clear(future);return select(s,m);
  }
  if(op==="undo"||op==="redo"){
    const from=op==="undo"?past:future,to=op==="undo"?future:past,s=from.at(-1);
    if(!s)return{};
    const m=read(s);from.pop();to.push(shape);return select(s,m);
  }
  if(op==="export")return{file:await shape.blobSTEP()};
  throw Error("Unknown command.");
}
self.onmessage=async({data:{id,op,data}})=>{
  try{
    const result=await run(op,data),m=result.model;
    if(m){m.undo=past.length;m.redo=future.length;}
    self.postMessage({id,...result},m?[m.positions.buffer,m.normals.buffer,m.triangles.buffer,m.lines.buffer]:[]);
  }catch(e){self.postMessage({id,error:e instanceof Error?e.message:"The CAD kernel could not complete that request."});}
};
