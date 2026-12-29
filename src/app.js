// SPDX-License-Identifier: AGPL-3.0-only
import * as T from "three";
import {OrbitControls} from "three/addons/controls/OrbitControls.js";
const $=id=>document.getElementById(id), view=$("view");
const state={model:null,chosen:new Set(),mode:"chamfer",busy:false,worker:null,id:0,pending:new Map(),name:""};
function say(s,bad=false){$("status").textContent=s;$("status").toggleAttribute("data-error",bad);}
let renderer;
try {renderer=new T.WebGLRenderer({antialias:true});}catch(e){say("This browser cannot start WebGL 2.",true);throw e;}
renderer.setClearColor("#162028");renderer.setPixelRatio(Math.min(2,devicePixelRatio||1));view.prepend(renderer.domElement);
const scene=new T.Scene(),cam=new T.PerspectiveCamera(42,1,.01,100000);
cam.up.set(0,0,1);cam.position.set(42,-55,44);
const orbit=new OrbitControls(cam,renderer.domElement);orbit.enableDamping=true;
scene.add(new T.HemisphereLight("#def1ff","#434130",2.4));
const lamp=new T.DirectionalLight("#fff0cc",2.4);lamp.position.set(0,-5,7);scene.add(lamp);
const solid=new T.Mesh(new T.BufferGeometry(),new T.MeshStandardMaterial({color:"#91abcd",roughness:.62,side:T.DoubleSide}));
const outline=new T.LineSegments(new T.BufferGeometry(),new T.LineBasicMaterial({color:"#162129"}));
const selected=new T.LineSegments(new T.BufferGeometry(),new T.LineBasicMaterial({color:"#ffca76",depthTest:false}));
const hover=new T.LineSegments(new T.BufferGeometry(),new T.LineBasicMaterial({color:"#85ffec",depthTest:false}));
outline.renderOrder=1;selected.renderOrder=3;hover.renderOrder=4;
scene.add(solid,outline,selected,hover);
new ResizeObserver(()=>{
  renderer.setSize(view.clientWidth,view.clientHeight,false);cam.aspect=view.clientWidth/Math.max(1,view.clientHeight);cam.updateProjectionMatrix();
}).observe(view);
renderer.setAnimationLoop(()=>{orbit.update();renderer.render(scene,cam);});
function geometry(obj,points){
  const g=new T.BufferGeometry();g.setAttribute("position",new T.BufferAttribute(points,3));
  obj.geometry.dispose();obj.geometry=g;obj.frustumCulled=false;
}
function fit(){
  if(!state.model)return;
  solid.geometry.computeBoundingSphere();
  const s=solid.geometry.boundingSphere,r=Math.max(.1,s.radius);
  orbit.target.copy(s.center);
  cam.position.copy(s.center).add(new T.Vector3(1,-1.4,1).normalize().multiplyScalar(r*3.4));
  cam.near=r*.001;cam.far=r*1000;cam.updateProjectionMatrix();orbit.update();
}
function ui(){
  const m=state.model,b=state.busy,n=state.chosen.size;
  for(const k of ["open","demo"])$(k).disabled=b;
  for(const k of ["save","frame","all","edge-list"])$(k).disabled=b||!m;
  for(const k of ["clear","apply"])$(k).disabled=b||!n;
  $("undo").disabled=b||!m?.undo;$("redo").disabled=b||!m?.redo;
  $("count").textContent=n+" selected";
  for(const o of $("edge-list").options)o.selected=state.chosen.has(+o.value);
}
function linePoints(keys){
  const r=[];
  if(state.model)for(const g of state.model.edges)if(keys.has(g.key)){
    for(const p of state.model.lines.subarray(g.start*3,(g.start+g.count)*3))r.push(p);
  }
  return Float32Array.from(r);
}
function refresh(){geometry(selected,linePoints(state.chosen));ui();}
function display(m,reframe=false){
  state.model=m;state.chosen.clear();
  geometry(solid,m.positions);solid.geometry.setIndex(new T.BufferAttribute(m.triangles,1));
  if(m.normals.length===m.positions.length)solid.geometry.setAttribute("normal",new T.BufferAttribute(m.normals,3));
  else solid.geometry.computeVertexNormals();
  geometry(outline,m.lines);geometry(hover,new Float32Array());hover.userData.key=null;
  $("edge-list").replaceChildren(...m.edges.map(g=>new Option("Edge "+g.key,g.key)));
  $("metrics").textContent=m.edges.length+" CAD edges · "+m.volume.toLocaleString(undefined,{maximumFractionDigits:4})+" mm³";
  $("drop").hidden=true;if(reframe)fit();refresh();
}
const a=new T.Vector3(),b=new T.Vector3(),pt=new T.Vector3(),cursor=new T.Vector2(),ray=new T.Raycaster();
function pick(x,y){
  const m=state.model;if(!m||state.busy||!outline.visible)return null;
  const rect=renderer.domElement.getBoundingClientRect(),pts=m.lines;
  cursor.set(x/rect.width*2-1,1-y/rect.height*2);ray.setFromCamera(cursor,cam);
  const surface=ray.intersectObject(solid,false)[0];
  let min=64, key=null, bestDepth=Infinity;
  for(const g of m.edges)for(let i=g.start*3;i<(g.start+g.count)*3;i+=6){
    a.fromArray(pts,i).project(cam);b.fromArray(pts,i+3).project(cam);
    if(Math.abs(a.z)>1||Math.abs(b.z)>1)continue;
    const ax=(a.x+1)*rect.width/2,ay=(1-a.y)*rect.height/2;
    const dx=(b.x-a.x)*rect.width/2,dy=(a.y-b.y)*rect.height/2;
    const t=Math.max(0,Math.min(1,((x-ax)*dx+(y-ay)*dy)/Math.max(1e-7,dx*dx+dy*dy)));
    const d=(x-ax-dx*t)**2+(y-ay-dy*t)**2;if(d>min+.01)continue;
    pt.set(pts[i]+(pts[i+3]-pts[i])*t,pts[i+1]+(pts[i+4]-pts[i+1])*t,pts[i+2]+(pts[i+5]-pts[i+2])*t);
    const depth=pt.distanceTo(cam.position);
    if(surface&&depth>surface.distance*1.02)continue;
    if(d<min-.01||depth<bestDepth){min=d;key=g.key;bestDepth=depth;}
  }
  return key;
}
const canvas=renderer.domElement;
let drag;
canvas.addEventListener("pointerdown",e=>{drag=e.button===0?[e.clientX,e.clientY]:null;});
canvas.addEventListener("pointerup",e=>{
  const down=drag;drag=null;if(!down||Math.hypot(e.clientX-down[0],e.clientY-down[1])>4)return;
  const r=canvas.getBoundingClientRect(),k=pick(e.clientX-r.left,e.clientY-r.top);
  if(k===null)return;if(state.chosen.has(k))state.chosen.delete(k);else state.chosen.add(k);refresh();
});
canvas.addEventListener("pointermove",e=>{
  if(e.buttons)return;
  const r=canvas.getBoundingClientRect(),k=pick(e.clientX-r.left,e.clientY-r.top);
  if(k!==hover.userData.key){hover.userData.key=k;geometry(hover,linePoints(k===null?new Set():new Set([k])));}
});
canvas.addEventListener("pointerleave",()=>{hover.userData.key=null;geometry(hover,new Float32Array());});
function send(op,data={},transfer=[]){
  return new Promise((resolve,reject)=>{
    const id=++state.id;state.pending.set(id,{resolve,reject});
    state.worker.postMessage({id,op,data},transfer);
  });
}
async function engine(){
  if(state.worker)return;
  const source=new TextDecoder().decode(Uint8Array.from(atob($("worker-data").textContent.trim()),v=>v.charCodeAt(0)));
  const url=URL.createObjectURL(new Blob([source],{type:"text/javascript"}));
  try{
    state.worker=new Worker(url);
    state.worker.onmessage=({data})=>{
      const p=state.pending.get(data.id);if(!p)return;state.pending.delete(data.id);
      if(data.error)p.reject(Error(data.error));else p.resolve(data);
    };
    state.worker.onerror=e=>{
      e.preventDefault();console.error("STEPsculpt worker:",e.message||"Worker startup failed.");for(const p of state.pending.values())p.reject(Error("The CAD worker stopped; reopen the model."));
      state.pending.clear();state.worker?.terminate();state.worker=null;
      state.model=null;state.chosen.clear();$("edge-list").replaceChildren();$("filename").textContent="No solid";$("metrics").textContent="";$("drop").hidden=false;
      for(const o of [solid,outline,selected,hover])geometry(o,new Float32Array());
      ui();
    };
    await send("init",{wasm:$("wasm-data").textContent.trim()});
  }catch(e){state.worker?.terminate();state.worker=null;throw e;}
  finally{URL.revokeObjectURL(url);}
}
async function act(message,fn){
  if(state.busy)return;state.busy=true;ui();say(message);
  try{await fn();}catch(e){say(e?.message||"Operation failed.",true);}finally{state.busy=false;ui();}
}
function load(file){
  if(!file)return;
  if(!/\.(step|stp)$/i.test(file.name)){say("Choose a .step or .stp file.",true);return;}
  if(file.size>32*1024*1024){say("The STEP limit is 32 MiB. Export fewer parts.",true);return;}
  act("Opening STEP solid…",async()=>{
    await engine();const bytes=await file.arrayBuffer();
    const {model}=await send("open",{file:bytes},[bytes]);state.name=file.name;
    $("filename").textContent=state.name;display(model,true);say("STEP solid ready.");
  });
}
$("open").onclick=()=>$("file").click();
$("file").onchange=e=>{const f=e.target.files[0];e.target.value="";load(f);};
$("demo").onclick=()=>act("Opening demo…",async()=>{
  await engine();const {model}=await send("demo");state.name="Demo block.step";$("filename").textContent=state.name;display(model,true);say("Demo solid ready.");
});
for(const e of ["dragenter","dragover"])view.addEventListener(e,event=>{event.preventDefault();view.classList.add("drag");});
view.addEventListener("dragleave",()=>view.classList.remove("drag"));
view.addEventListener("drop",e=>{e.preventDefault();view.classList.remove("drag");load(e.dataTransfer.files[0]);});
$("edge-list").onchange=()=>{state.chosen=new Set([...$("edge-list").selectedOptions].map(o=>+o.value));refresh();};
$("all").onclick=()=>{state.chosen=new Set(state.model.edges.map(g=>g.key));refresh();};
$("clear").onclick=()=>{state.chosen.clear();refresh();};
for(const m of ["chamfer","fillet"])$(m).onclick=()=>{
  state.mode=m;$("size-label").textContent=m==="chamfer"?"Chamfer distance (mm)":"Fillet radius (mm)";
  for(const k of ["chamfer","fillet"])$(k).setAttribute("aria-pressed",String(k===m));
};
$("apply").onclick=()=>act("Finishing CAD edges…",async()=>{
  const mode=state.mode;
  const {model}=await send("edit",{mode,size:Number($("size").value),edges:[...state.chosen]});
  display(model);say(mode==="chamfer"?"Chamfer applied. CAD solid validated.":"Fillet applied. CAD solid validated.");
});
for(const k of ["undo","redo"])$(k).onclick=()=>act("Updating history…",async()=>{
  const {model}=await send(k);if(model)display(model);say(k==="undo"?"Previous solid restored.":"Edit restored.");
});
$("frame").onclick=fit;
$("edge-toggle").onclick=()=>{outline.visible=!outline.visible;$("edge-toggle").setAttribute("aria-pressed",outline.visible);};
$("save").onclick=()=>act("Writing STEP…",async()=>{
  const {file}=await send("export");const url=URL.createObjectURL(file),a=document.createElement("a");
  a.href=url;a.download=state.name.replace(/\.(step|stp)$/i,"")+"-sculpted.step";a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1500);say("Exported the edited STEP solid.");
});
window.addEventListener("keydown",e=>{
  if(e.ctrlKey||e.altKey||e.metaKey||/INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName))return;
  if(e.key.toLowerCase()==="o")$("open").click();
  if(e.key.toLowerCase()==="f")fit();
});
ui();
