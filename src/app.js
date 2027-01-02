// SPDX-License-Identifier: AGPL-3.0-only
import * as T from "three";
import {OrbitControls} from "three/addons/controls/OrbitControls.js";
import {STLExporter} from "three/addons/exporters/STLExporter.js";
import {LineSegments2} from "three/addons/lines/LineSegments2.js";
import {LineSegmentsGeometry} from "three/addons/lines/LineSegmentsGeometry.js";
import {LineMaterial} from "three/addons/lines/LineMaterial.js";
import {traceChainDetailed,traceVertexChainDetailed} from "./chains.js";
import {boundaryKeys,selectionFacts,inBody,clearanceDisplay,matchingBoreKeys} from "./inspection.js";
import {rectanglePocketFrame} from "./planar-pocket.js";
import {capturePreset,parsePreset,serializePreset,addPreset,maxPresetBytes} from "./presets.js";
import {isolateBodyDisplay} from "./body-view.js";
const $=id=>document.getElementById(id), view=$("view");
const originalApp="<!doctype html>\n"+document.documentElement.outerHTML;
const modes=["chamfer","fillet","chamfillet","flatillet","countersink","counterbore","counterseat","ream","reduce","deepen","shallow","recess","drill","pad","throughdrill","rectpocket","rectthrough","placedthroughdrill","placeddrill"];
const boreMode=m=>["countersink","counterbore","counterseat","ream","reduce","deepen","shallow"].includes(m);
const state={model:null,chosen:new Set(),target:"edge",bodyKey:null,mode:"chamfer",busy:false,worker:null,id:0,pending:new Map(),name:""};
const presetBank=new Map();
function say(s,bad=false){$("status").textContent=s;$("status").toggleAttribute("data-error",bad);}
let renderer;
try {renderer=new T.WebGLRenderer({antialias:true});}catch(e){say("This browser cannot start WebGL 2.",true);throw e;}
renderer.localClippingEnabled=true;renderer.setClearColor("#162028");renderer.setPixelRatio(Math.min(2,devicePixelRatio||1));view.prepend(renderer.domElement);
const scene=new T.Scene(),perspective=new T.PerspectiveCamera(42,1,.01,100000),orthographic=new T.OrthographicCamera(-1,1,1,-1,.01,100000);
let cam=perspective,orbit,viewDirection=null,viewSpan=1,bodyView=null,visibleFaces=[];
cam.up.set(0,0,1);cam.position.set(42,-55,44);
function attachOrbit(target){
  orbit?.dispose();orbit=new OrbitControls(cam,renderer.domElement);orbit.enableDamping=true;
  orbit.enableRotate=cam===perspective;if(target)orbit.target.copy(target);orbit.update();
}
attachOrbit();
// Exact axis/planar normal views are parallel projections; they remain fixed
// while panning and zooming. All camera state is display-only.
const axisViews={top:[0,0,1],bottom:[0,0,-1],front:[0,-1,0],back:[0,1,0],right:[1,0,0],left:[-1,0,0]};
function viewUp(direction){return Math.abs(direction.z)>.999?new T.Vector3(0,1,0):new T.Vector3(0,0,1);}
function faceViewNormal(){
  if(state.target!=="face"||state.chosen.size!==1||state.preview)return null;
  const f=state.model?.faces.find(f=>state.chosen.has(f.key));
  return f?.kind==="PLANE"&&f.normal?.length===3&&f.normal.every(Number.isFinite)&&Math.hypot(...f.normal)>.99?new T.Vector3(...f.normal).normalize():null;
}
function projection(){
  const aspect=view.clientWidth/Math.max(1,view.clientHeight);
  if(cam===perspective)cam.aspect=aspect;
  else{const half=viewSpan/2/Math.min(1,aspect);cam.left=-half*aspect;cam.right=half*aspect;cam.top=half;cam.bottom=-half;}
  cam.updateProjectionMatrix();
}
function chooseView(kind,normal=null){
  if(!state.model)return;
  if(kind==="face"&&!normal)return;
  const oldTarget=orbit.target.clone();
  if(kind==="perspective"){
    cam=perspective;viewDirection=null;attachOrbit(oldTarget);fit();
  }else{
    viewDirection=normal??new T.Vector3(...axisViews[kind]);cam=orthographic;
    cam.up.copy(viewUp(viewDirection));cam.position.copy(oldTarget).addScaledVector(viewDirection,10);
    attachOrbit(oldTarget);fit();
  }
  $("view-direction").value=kind;$("view-mode").textContent=kind==="perspective"?"Perspective · orbit":"Orthographic · pan and zoom";
}
scene.add(new T.HemisphereLight("#def1ff","#434130",2.4));
const lamp=new T.DirectionalLight("#fff0cc",2.4);lamp.position.set(0,-5,7);scene.add(lamp);
const solid=new T.Mesh(new T.BufferGeometry(),new T.MeshStandardMaterial({color:"#91abcd",roughness:.62,side:T.DoubleSide}));
const faceHighlight=new T.Mesh(new T.BufferGeometry(),new T.MeshBasicMaterial({color:"#e7bc55",transparent:true,opacity:.48,side:T.DoubleSide,polygonOffset:true,polygonOffsetFactor:-1,depthWrite:false}));
faceHighlight.renderOrder=2;faceHighlight.visible=false;
const outline=new T.LineSegments(new T.BufferGeometry(),new T.LineBasicMaterial({color:"#162129"}));
function emphasis(color,width,order){
  const group=new T.Group(),g=new LineSegmentsGeometry();
  g.setPositions(new Float32Array(0));group.userData.isEmphasis=true;
  for(const [lineColor,lineWidth,i] of [["#090e13",width+5,0],[color,width,1]]){
    const line=new LineSegments2(g,new LineMaterial({color:lineColor,linewidth:lineWidth,depthTest:false,depthWrite:false}));
    line.renderOrder=order+i;line.frustumCulled=false;group.add(line);
  }
  group.visible=false;return group;
}
const selected=emphasis("#ffca76",8,3);
const sectionContour=emphasis("#7ceefc",3,11),thicknessLine=emphasis("#f8b66d",4,13);
const probeInputs=["probe-x","probe-y","probe-z"];
function clearProbe(){thicknessLine.visible=false;$("probe-facts").textContent="";}
function clearSection(){
  state.section=null;sectionContour.visible=false;clearProbe();
  solid.material.clippingPlanes=[];outline.material.clippingPlanes=[];
  $("section-facts").textContent="";
}
function sectionClip(){
  if(!state.section)return;
  const sign=$("section-flip").checked?1:-1;
  const plane=new T.Plane(new T.Vector3(...state.section.normal).multiplyScalar(sign),-sign*state.section.coordinate);
  solid.material.clippingPlanes=[plane];outline.material.clippingPlanes=[plane];
}
function selectedSectionFace(){
  const normal=faceViewNormal();
  if(!normal)return null;
  const f=state.model.faces.find(f=>state.chosen.has(f.key));
  if(f.planeOrigin?.length!==3||!f.planeOrigin.every(Number.isFinite))return null;
  return {revision:state.model.revision,key:f.key,normal:normal.toArray(),origin:f.planeOrigin.slice()};
}
function sectionReference(){
  return state.sectionReference?.revision===state.model?.revision?state.sectionReference:null;
}
function clearSectionReference(){
  state.sectionReference=null;
  if($("section-axis").value==="face")$("section-axis").value="z";
}
const customNormalInputs=["section-normal-x","section-normal-y","section-normal-z"];
function customSectionNormal(){
  const values=customNormalInputs.map(k=>$(k).value.trim());
  const n=values.map(Number),len=Math.hypot(...n);
  return values.every(Boolean)&&n.every(Number.isFinite)&&Number.isFinite(len)&&len>=1e-12&&len<=1e9
    ?n.map(v=>v/len):null;
}
function sectionOffset(){
  if(!state.model)return;
  const axis=$("section-axis").value,ref=sectionReference();
  let lo=Infinity,hi=-Infinity;
  if(axis==="face"&&ref){
    const [nx,ny,nz]=ref.normal,base=nx*ref.origin[0]+ny*ref.origin[1]+nz*ref.origin[2],p=state.model.positions;
    for(let i=0;i<p.length;i+=3){
      const d=nx*p[i]+ny*p[i+1]+nz*p[i+2]-base;
      lo=Math.min(lo,d);hi=Math.max(hi,d);
    }
    $("section-range").textContent="Approx. display bounds from face: "+lo.toFixed(2)+" … "+hi.toFixed(2)+" mm";
    $("section-reference").textContent="Face "+ref.key+" reference snapshot · signed offset along face normal · section uses all bodies.";
    $("section-offset-label").textContent="Offset from face (mm)";
  }else if(axis==="custom"){
    const n=customSectionNormal(),p=state.model.positions;
    $("section-offset-label").textContent="Signed distance from origin (mm)";
    $("section-reference").textContent=n?"Custom normal is normalized; sign selects the positive side. All bodies included.":"Enter three finite components for a nonzero normal.";
    if(n)for(let i=0;i<p.length;i+=3){
      const d=n[0]*p[i]+n[1]*p[i+1]+n[2]*p[i+2];lo=Math.min(lo,d);hi=Math.max(hi,d);
    }
    $("section-range").textContent=n?"Approx. display bounds along normal: "+lo.toFixed(2)+" .. "+hi.toFixed(2)+" mm":"";
  }else{
    solid.geometry.computeBoundingBox();
    const i=["x","y","z"].indexOf(axis),box=solid.geometry.boundingBox;
    lo=box.min.getComponent(i);hi=box.max.getComponent(i);
    $("section-range").textContent="Model bounds: "+lo.toFixed(2)+" … "+hi.toFixed(2)+" mm";
    $("section-reference").textContent="";$("section-offset-label").textContent="Plane coordinate (mm)";
  }
  $("section-offset").value=Number.isFinite(lo+hi)?String(Number(((lo+hi)/2).toFixed(6))):"0";
}
function showSection(receipt){
  const axis=$("section-axis").value,ref=sectionReference();
  const n=receipt.normal,coordinate=receipt.coordinate;
  const custom=axis==="custom"?customSectionNormal():null;
  if(receipt.revision!==state.model?.revision||receipt.axis!==axis||
    (axis==="face"&&(!ref||receipt.faceKey!==ref.key))||
    (axis==="custom"&&(!custom||!Array.isArray(n)||n.some((v,i)=>Math.abs(v-custom[i])>1e-7)||coordinate!==Number($("section-offset").value)))||
    receipt.offset!==Number($("section-offset").value)||!Number.isFinite(receipt.length)||receipt.length<0||
    n?.length!==3||!n.every(Number.isFinite)||Math.abs(Math.hypot(...n)-1)>1e-7||
    !Number.isFinite(coordinate)||!receipt.segments.every(Number.isFinite))throw Error("Stale or invalid section receipt.");
  const region=receipt.region;
  let areaFacts="";
  if(region?.status==="measured"){
    const parts=region.parts,current=state.model.bodies??[];
    if(!Number.isFinite(region.total)||region.total<0||!Array.isArray(parts)||parts.length!==current.length||
      new Set(parts.map(p=>p.bodyKey)).size!==parts.length||
      parts.some(p=>!current.some(b=>b.key===p.bodyKey)||!Number.isFinite(p.area)||p.area<0||
        !Number.isInteger(p.faces)||p.faces<0||(p.area===0)!==(p.faces===0))||
      Math.abs(parts.reduce((sum,p)=>sum+p.area,0)-region.total)>1e-7*Math.max(1,region.total))
      throw Error("Invalid native section area receipt.");
    const present=parts.filter(p=>p.faces>0);
    areaFacts=" · "+region.total.toFixed(4)+" mm² native plane intersection area";
    if(parts.length>1){
      areaFacts+=" (sum of body areas; overlap counts separately)";
      if(present.length)areaFacts+=" · "+present.slice(0,6).map(p=>"Body "+p.bodyKey+": "+p.area.toFixed(4)+" mm²").join(", ")+
        (present.length>6?", +"+(present.length-6)+" bodies":"");
    }
    areaFacts+="; coplanar surface contact may have area, not thickness";
  }else if(region?.status==="unavailable"&&typeof region.reason==="string")areaFacts=" · Area unavailable: "+region.reason;
  else throw Error("Invalid native section area receipt.");
  // Section receipts describe all bodies; restore full visibility before
  // clipping and never imply that a global receipt describes only one body.
  if(state.isolate){state.isolate=false;drawModel(state.model);fit();}
  state.section=receipt;
  geometry(sectionContour,receipt.segments);sectionClip();
  solid.geometry.computeBoundingBox();const center=solid.geometry.boundingBox.getCenter(new T.Vector3()).toArray();
  const shift=coordinate-center.reduce((sum,x,i)=>sum+x*n[i],0);
  probeInputs.forEach((id,i)=>$(id).value=String(Number((center[i]+shift*n[i]).toFixed(6))));
  $("section-facts").textContent=receipt.edges.length+" native section edges · "+receipt.length.toFixed(4)+
    " mm total curve length"+(receipt.edges.length===0?" · no section curves at this plane":"")+
    (axis==="face"?" · from Face "+ref.key+" at signed "+receipt.offset+" mm":"")+areaFacts+". Cyan curves approximate native geometry for display; no new CAD edges are selectable.";
}
// A view-only overlay of native witness points; never attach to the CAD mesh,
// pick candidates, or STL export. A contrasting outline remains visible over
// both the highlighted selection and the solid.
const clearanceLine=emphasis("#ed94ff",4,7);
const clearanceEnds=new T.Group();
for(const [color,size,order] of [["#090e13",14,9],["#ed94ff",8,10]]){
  const points=new T.Points(new T.BufferGeometry(),new T.PointsMaterial({color,size,sizeAttenuation:false,depthTest:false,depthWrite:false}));
  points.renderOrder=order;clearanceEnds.add(points);
}
clearanceEnds.visible=false;
const clearanceLabel=$("clearance-label"),clearanceProjection=new T.Vector3();
let clearanceCenter=null;
function drawClearanceLabel(){
  if(!clearanceCenter){clearanceLabel.hidden=true;return;}
  clearanceProjection.fromArray(clearanceCenter).project(cam);
  const {x,y,z}=clearanceProjection;
  clearanceLabel.hidden=![x,y,z].every(Number.isFinite)||Math.abs(x)>1||Math.abs(y)>1||Math.abs(z)>1;
  if(!clearanceLabel.hidden){
    clearanceLabel.style.left=((x+1)*50)+"%";
    clearanceLabel.style.top=((1-y)*50)+"%";
  }
}
function clearClearance(){
  $("clearance-facts").textContent="";$("mating-facts").textContent="";
  clearanceLine.visible=clearanceEnds.visible=false;clearanceCenter=null;
  clearanceLabel.hidden=true;clearanceLabel.textContent="";
}
function showClearance(receipt){
  const presentation=clearanceDisplay(receipt,state.model?.revision);
  const segment=Float32Array.from(presentation.segment);
  if(!segment.every(Number.isFinite))throw Error("Witness is outside display coordinate range.");
  const coincident=segment[0]===segment[3]&&segment[1]===segment[4]&&segment[2]===segment[5];
  geometry(clearanceLine,coincident?new Float32Array():segment);
  for(const point of clearanceEnds.children)geometry(point,segment);
  clearanceEnds.visible=true;clearanceCenter=presentation.center;
  $("clearance-facts").textContent=presentation.text;
  clearanceLabel.textContent=presentation.label;drawClearanceLabel();
}
const hover=emphasis("#85ffec",7,5);
const marker=new T.Points(new T.BufferGeometry(),new T.PointsMaterial({color:"#b8e2ff",size:6,sizeAttenuation:false}));
const pickedMarker=new T.Points(new T.BufferGeometry(),new T.PointsMaterial({color:"#ffca76",size:10,sizeAttenuation:false,depthTest:false}));
pickedMarker.renderOrder=5;
outline.renderOrder=1;selected.renderOrder=3;hover.renderOrder=4;
scene.add(solid,faceHighlight,outline,selected,hover,marker,pickedMarker,clearanceLine,clearanceEnds,sectionContour,thicknessLine);
new ResizeObserver(()=>{
  renderer.setSize(view.clientWidth,view.clientHeight,false);projection();
}).observe(view);
renderer.setAnimationLoop(()=>{orbit.update();renderer.render(scene,cam);drawClearanceLabel();});
function geometry(obj,points){
  if(obj.userData.isEmphasis){
    obj.visible=points.length>0;if(!obj.visible)return;
    const g=new LineSegmentsGeometry();g.setPositions(points);obj.children[0].geometry.dispose();
    for(const child of obj.children)child.geometry=g;
    return;
  }
  const g=new T.BufferGeometry();g.setAttribute("position",new T.BufferAttribute(points,3));
  obj.geometry.dispose();obj.geometry=g;obj.frustumCulled=false;
}
function fit(){
  if(!state.model)return;
  // Flush residual OrbitControls pan/rotation before resetting the frame.
  // Otherwise damping can keep moving the target after an immediate Fit.
  orbit.enableDamping=false;orbit.update();orbit.enableDamping=true;
  solid.geometry.computeBoundingSphere();
  const s=bodyView?new T.Box3(new T.Vector3(...bodyView.min),new T.Vector3(...bodyView.max)).getBoundingSphere(new T.Sphere()):solid.geometry.boundingSphere,r=Math.max(.1,s.radius);
  orbit.target.copy(s.center);
  if(cam===perspective)cam.position.copy(s.center).add(new T.Vector3(1,-1.4,1).normalize().multiplyScalar(r*3.4));
  else{viewSpan=r*2.3;cam.zoom=1;cam.position.copy(s.center).addScaledVector(viewDirection,r*3.4);}
  cam.near=r*.001;cam.far=r*1000;projection();orbit.update();cam.updateMatrixWorld();
}
function historyFacts(){
  const h=state.model?.history, select=$("history-step"), step=Number(select.value);
  const summary=$("history-facts"),receipt=h?.operations.find(o=>o.step===step);
  if(!h){summary.textContent="";return;}
  if(!receipt){summary.textContent=h.firstStep?"Earliest retained native checkpoint; earlier edits were retired.":"Original loaded native solid.";return;}
  const n=x=>x.toLocaleString(undefined,{maximumFractionDigits:4});
  const sizeLabel=receipt.mode==="splitbody"?receipt.axis.toUpperCase()+" coordinate":receipt.mode==="rectthrough"?"Opening U width":receipt.mode==="rectpocket"?"Pocket U width":["deepen","shallow"].includes(receipt.mode)?"Final blind depth":boreMode(receipt.mode)?"Diameter":["recess","pad"].includes(receipt.mode)?"Border":["drill","throughdrill","placedthroughdrill","placeddrill"].includes(receipt.mode)?"Diameter":"Size";
  summary.textContent=[receipt.mode+" · "+receipt.count+" "+receipt.target+(receipt.count===1?"":"s"),
    sizeLabel+": "+n(receipt.requestedSize)+" mm"+(receipt.usedSize!==receipt.requestedSize?" → "+n(receipt.usedSize)+" mm used":""),
    ["rectpocket","rectthrough","placedthroughdrill","placeddrill"].includes(receipt.mode)?(["placedthroughdrill","placeddrill"].includes(receipt.mode)?"":"V length "+n(receipt.pocketHeight)+" mm; ")+"center offsets U "+n(receipt.offsetU)+", V "+n(receipt.offsetV)+" mm":"",
    receipt.usedRadius!==undefined?"Radius "+n(receipt.requestedRadius)+" mm"+(receipt.usedRadius!==receipt.requestedRadius?" → "+n(receipt.usedRadius)+" mm used":""):"",
    receipt.usedDepth!==undefined&&!["deepen","shallow"].includes(receipt.mode)?(["rectthrough","placedthroughdrill"].includes(receipt.mode)?"Thickness ":receipt.mode==="pad"?"Height ":receipt.mode==="counterseat"?"Total depth ":"Depth ")+n(receipt.usedDepth)+" mm"+(receipt.mode==="counterseat"?" (straight recess "+n(receipt.requestedDepth)+" mm)":""):"",
    receipt.angle!==undefined?"Angle "+n(receipt.angle)+"°"+(receipt.side!==undefined?" / face "+(receipt.side?"B":"A"):""):"",
    receipt.mode==="splitbody"?"Halves "+receipt.splitVolumes.map(n).join(" / ")+" mm³; matching interface "+n(receipt.interfaceArea)+" mm²":"",
    receipt.bodyKey!==undefined?"Historical body "+receipt.bodyKey:"",
    "Volume "+n(receipt.beforeVolume)+" → "+n(receipt.afterVolume)+" mm³"].filter(Boolean).join(" · ");
}
function updateHistory(){
  const m=state.model,h=m?.history,select=$("history-step");
  if(state.historyRevision!==m?.revision){
    state.historyRevision=m?.revision;
    select.replaceChildren();
    if(h){
      const base=document.createElement("option");base.value=h.firstStep;base.textContent=h.firstStep?"Earliest retained #"+h.firstStep:"Original solid";select.append(base);
      for(const o of h.operations){
        const item=document.createElement("option");item.value=o.step;
        item.textContent="#"+o.step+" "+o.mode+" ("+o.count+")"+(o.step>h.currentStep?" · redo":"");select.append(item);
      }
      select.value=String(h.currentStep);
    }
  }
  select.disabled=state.busy||!h;
  $("history-restore").disabled=state.busy||!h||state.preview||!!state.section||Number(select.value)===h.currentStep;
  $("history-position").textContent=h?"Current #"+h.currentStep+" · "+m.undo+" undo / "+m.redo+" redo":"No solid loaded.";
  historyFacts();
}
function ui(){
  const m=state.model,b=state.busy,n=state.chosen.size;
  for(const k of ["open","demo","sample"])$(k).disabled=b;
  for(const k of ["save","frame","all","edge-list","stl","detail","body-filter","view-direction"])$(k).disabled=b||!m;
  for(const id of ["export-body","stl-body"])$(id).disabled=b||!m||state.bodyKey===null||!!state.preview||!!state.section;
  const overlapUnavailable=b||!m||m.bodies.length<2||!!state.preview||!!state.section;
  for(const k of ["overlap-a","overlap-b"])$(k).disabled=overlapUnavailable;
  const oa=$("overlap-a").value,ob=$("overlap-b").value;
  $("overlap-run").disabled=overlapUnavailable||!oa||!ob||oa===ob;
  $("overlap-facts").hidden=!!state.preview||!!state.section;
  $("body-isolate").disabled=b||!m||m.bodies.length<2||state.bodyKey===null||!!state.preview||!!state.section;
  $("body-isolate").setAttribute("aria-pressed",!!state.isolate);
  $("body-isolate").textContent=state.isolate?"Show all bodies":"Isolate scoped body";
  bodyFacts();
  $("matching-bores").disabled=b||!m||!!state.preview||!!state.section||state.target!=="edge"||n!==1||matchingBoreKeys(m,[...state.chosen][0],state.bodyKey).length<2;
  $("clear").disabled=b||!n;$("face-view").disabled=b||!faceViewNormal();
  for(const k of ["apply","preview","extend"])$(k).disabled=b||!n||state.target==="face";
  const face=state.target==="face";
  if(["recess","drill","pad","throughdrill","rectpocket","rectthrough","placedthroughdrill","placeddrill"].includes(state.mode)){const eligible=face&&n===1&&m?.faces.some(f=>state.chosen.has(f.key)&&(f.recess||f.circularRecess||(state.mode!=="pad"&&f.roundedRecess)||(state.mode==="recess"&&f.polygonRecess))&&(!["rectpocket","rectthrough","placedthroughdrill","placeddrill"].includes(state.mode)||f.recess&&f.bodyKeys.length===1));for(const k of ["preview","apply"])$(k).disabled=b||!eligible;}
  if(boreMode(state.mode)){
    const picked=m?.edges.filter(e=>state.chosen.has(e.key))??[],first=picked[0];
    const eligible=state.target==="edge"&&n>=1&&n<=16&&picked.length===n&&first?.bore&&
      picked.every(e=>e.bore&&(!["deepen","shallow"].includes(state.mode)||e.bore.kind==="blind")&&e.bodyKeys.length===1&&e.bodyKeys[0]===first.bodyKeys[0]&&Math.abs(e.radius-first.radius)<=1e-6);
    for(const k of ["preview","apply"])$(k).disabled=b||!eligible;
  }
  $("face-tools").hidden=!face;
  for(const [k,kind] of [["outer-boundary","outer"],["inner-boundary","inner"],["patch-boundary","patch"]])$(k).disabled=b||!m||!face||!scopedBoundary(kind).length;
  const pinned=!!state.measureRef&&state.measureRef.revision===m?.revision;
  const distinct=pinned&&n===1&&!(state.measureRef.target===state.target&&state.chosen.has(state.measureRef.key));
  $("clearance").disabled=b||!m||!!state.preview||!(pinned?distinct:n===2);
  const mating=m?.faces.filter(f=>state.target==="face"&&state.chosen.has(f.key))??[];
  $("mating-contact").disabled=b||!m||!!state.preview||!!state.section||state.bodyKey!==null||mating.length!==2||mating.some(f=>f.kind!=="PLANE"||f.bodyKeys.length!==1)||mating[0].bodyKeys[0]===mating[1].bodyKeys[0];

  $("clearance-pin").disabled=b||!m||n!==1||!!state.preview;
  $("clearance-unpin").disabled=b||!pinned;
  $("clearance-reference").textContent=pinned?"First: "+state.measureRef.target+" "+state.measureRef.key+"; select one second entity.":"Select two of one kind, or pin one then choose another kind.";
  $("selection-facts").textContent=selectionFacts(m,state.chosen,state.target).join(" · ");
  const selectedRectangle=["rectpocket","rectthrough","placedthroughdrill","placeddrill"].includes(state.mode)&&face&&n===1?m?.faces.find(f=>state.chosen.has(f.key)&&f.recess):null;
  const frame=selectedRectangle&&rectanglePocketFrame(selectedRectangle.recess,selectedRectangle.normal);
  $("pocket-frame").hidden=!["rectpocket","rectthrough","placedthroughdrill","placeddrill"].includes(state.mode);
  $("pocket-frame").textContent=frame?"Face local frame: "+frame.width.toFixed(3)+" x "+frame.height.toFixed(3)+" mm; center ("+frame.center.map(x=>x.toFixed(3)).join(", ")+"); U ("+frame.u.map(x=>x.toFixed(3)).join(", ")+"); V ("+frame.v.map(x=>x.toFixed(3)).join(", ")+"). Offsets measured from center.":"Select one hole-free rectangular face to see its local axes.";
  $("mode-help").hidden=face&&!["recess","drill","pad","throughdrill","rectpocket","rectthrough","placedthroughdrill","placeddrill"].includes(state.mode);
  $("preview").textContent=state.preview?"Cancel preview":"Preview";
  $("undo").disabled=b||!m?.undo;$("redo").disabled=b||!m?.redo;
  updateHistory();
  const sliced=!!state.section;
  for(const k of ["section-axis","section-offset","section-run",...customNormalInputs])$(k).disabled=b||!m||!!state.preview;
  const customAxis=$("section-axis").value==="custom";
  $("section-normal-options").hidden=!customAxis;
  if(customAxis&&!customSectionNormal())$("section-run").disabled=true;
  $("section-exit").disabled=b||!sliced;$("section-flip").disabled=b||!sliced;
  $("section-export").disabled=b||!sliced||state.section.edges.length===0||state.section.edges.length>1024;
  $("probe-run").disabled=b||!sliced;for(const id of probeInputs)$(id).disabled=b||!sliced;
  $("section-use-face").disabled=b||sliced||!selectedSectionFace();
  $("section-axis").querySelector('option[value="face"]').disabled=!sectionReference();
  for(const k of ["select-edge","select-vertex","select-face"])$(k).disabled=b||sliced;
  if(sliced)for(const k of ["edge-list","all","clear","extend","body-filter","apply","preview","clearance","clearance-pin","clearance-unpin","outer-boundary","inner-boundary","patch-boundary","face-view"])$(k).disabled=true;
  const splitScope=m&&(state.bodyKey!==null?state.bodyKey:m.bodies.length===1?m.bodies[0].key:null);
  const pendingSplit=!!state.splitPreview;
  for(const id of ["split-axis","split-coordinate"])$(id).disabled=b||!m||sliced||!!state.preview;
  $("split-preview").disabled=b||!m||sliced||(!!state.preview&&!pendingSplit)||(!pendingSplit&&(splitScope===null||!$("split-coordinate").value.trim()||!Number.isFinite(Number($("split-coordinate").value))));
  $("split-preview").textContent=pendingSplit?"Cancel split preview":"Preview split";
  $("split-apply").disabled=b||!pendingSplit||state.splitPreview.revision!==m?.revision||state.splitPreview.bodyKey!==splitScope;
  if(pendingSplit){$("apply").disabled=true;$("preview").disabled=true;}
    const presetBlocked=b||!!state.preview||sliced;
  $("preset-save").disabled=presetBlocked||!m;
  $("preset-import").disabled=presetBlocked;
  for(const k of ["preset-stage","preset-export","preset-delete"])$(k).disabled=presetBlocked||!presetBank.has($("preset-list").value);
  $("preset-list").disabled=presetBlocked||!presetBank.size;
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
function drawModel(m){
  // A preview may have different native topology. Never reuse committed face
  // keys to hide its bodies; its complete mesh is always shown.
  bodyView=m===state.model&&state.isolate?isolateBodyDisplay(m,state.bodyKey):null;
  visibleFaces=bodyView?.faces??m.faces;
  geometry(solid,m.positions);solid.geometry.setIndex(new T.BufferAttribute(bodyView?.triangles??m.triangles,1));
  solid.material.flatShading=!$("smooth").checked;solid.material.needsUpdate=true;
  if(m.normals.length===m.positions.length)solid.geometry.setAttribute("normal",new T.BufferAttribute(m.normals,3));
  else solid.geometry.computeVertexNormals();
  geometry(outline,bodyView?.lines??m.lines);geometry(hover,new Float32Array());hover.userData.key=null;
}
function unpreview(){
  if(!state.preview)return;state.preview=false;state.splitPreview=null;$("split-facts").textContent="";drawModel(state.model);updatePalette();if(state.isolate)fit();
}
const inScope=e=>inBody(e,state.bodyKey);
const collection=()=> (state.target==="vertex"?state.model?.vertices:state.target==="face"?state.model?.faces:state.model?.edges)?.filter(inScope);
function scopedBoundary(kind){
  const m=state.model,keys=boundaryKeys(m,state.chosen,kind);
  const allowed=new Set(m?.edges.filter(inScope).map(e=>e.key));
  return keys.every(k=>allowed.has(k))?keys:[];
}
function updateBodySelector(){
  const m=state.model;
  $("body-filter").replaceChildren(new Option("All bodies",""),...(m?.bodies??[]).map(b=>
    new Option("Body "+b.key+" · "+b.volume.toLocaleString(undefined,{maximumFractionDigits:2})+" mm³",b.key)));
  $("body-filter").value=state.bodyKey??"";
  // Current revision only. Never carry pair selections across remesh/edit/open.
  for(const id of ["overlap-a","overlap-b"]){
    const previous=$(id).dataset.revision;
    if(previous!==String(m?.revision??"")){
      $(id).replaceChildren(new Option("Choose body",""),...(m?.bodies??[]).map(b=>new Option("Body "+b.key+" ("+b.volume.toFixed(3)+" mm3)",b.key)));
      $(id).dataset.revision=String(m?.revision??"");
      $("overlap-facts").textContent="";
    }
  }
  bodyFacts();
}
function bodyFacts(){
  const m=state.model,shared=m?[...m.edges,...m.faces,...m.vertices].filter(e=>e.bodyKeys?.length!==1).length:0;
  $("body-facts").textContent=m?m.bodies.length+" solid "+(m.bodies.length===1?"body":"bodies")+
    (shared?" · "+shared+" shared/unclassified entities available globally":"")+
    (state.bodyKey!==null?" · Exclusive selection; "+(bodyView?"only scoped body visible; full exports include all bodies.":state.isolate&&state.preview?"preview shows all bodies; scope isolation resumes on cancel.":"all bodies remain visible/exportable."):""):"";
}
function clearChainDiagnostics(){$("chain-diagnostics").textContent="";}
function describeChains(results){
  const names={seam:"seed is a parametric seam", "seam-blocked":"parametric seam excluded", "closed-edge":"closed analytic ring (whole edge)",
    "closed-loop":"closed topological loop",branch:"multiple eligible continuations",tie:"equally straight continuations",
    "vertex-branch":"vertex has no unique travel direction",limit:"edge limit reached",reach:"reach limit reached",
    "angle-or-crease":"turn or crease filter stopped the trace",end:"end of chain","unsupported-endpoint":"endpoint topology unavailable","unknown-seed":"unknown seed"};
  $("chain-diagnostics").textContent=[...new Set(results.flatMap(r=>r.stops.map(t=>(names[t.reason]??t.reason)+
    (["branch","tie","vertex-branch"].includes(t.reason)&&t.candidates?.length?" (edges "+t.candidates.join(", ")+")":""))))].join(" · ");
}
function relist(){
  const vertex=state.target==="vertex",face=state.target==="face";
  document.querySelector('label[for="edge-list"]').textContent=vertex?"Vertex selection":face?"Face selection":"Edge selection";
  $("edge-list").replaceChildren(...(collection()??[]).map(g=>new Option(vertex?"Vertex "+g.key+" · "+g.point.map(x=>x.toFixed(2)).join(", "):face?"Face "+g.key+" · "+(g.kind==="CYLINDRE"?"CYLINDER":g.kind??"unknown")+(Number.isFinite(g.area)?" · "+g.area.toFixed(2)+" mm²":"")+" · Body "+g.bodyKeys.join("/")+(g.kind==="PLANE"&&g.normal?" · n ("+g.normal.map(v=>v.toFixed(2)).join(", ")+")":"")+(g.recess?" · rectangular recess":g.circularRecess?" · circular recess":g.roundedRecess?" · rounded-rectangle recess":g.polygonRecess?" · convex polygon recess":""):"Edge "+g.key+(Number.isFinite(g.length)?" · "+g.length.toFixed(2)+" mm"+(g.crease===undefined?"":" · "+g.crease.toFixed(0)+"°"):"")+(g.closed?" · closed":"")+(g.seam?" · seam":"")+(g.bore?" · bore Ø"+g.bore.diameter.toFixed(2):""),g.key)));
}
function refresh(){
  clearClearance();
  unpreview();
  const vertex=state.target==="vertex",face=state.target==="face",v=(state.model?.vertices??[]).filter(inScope);
  geometry(selected,vertex?new Float32Array():linePoints(face?new Set(boundaryKeys(state.model,state.chosen,"all")):state.chosen));
  faceHighlight.visible=face&&state.chosen.size>0;
  if(faceHighlight.visible){
    const m=state.model,indices=[];
    for(const f of m.faces)if(state.chosen.has(f.key))
      for(const i of m.triangles.subarray(f.start,f.start+f.count))indices.push(i);
    geometry(faceHighlight,m.positions);faceHighlight.geometry.setIndex(new T.BufferAttribute(Uint32Array.from(indices),1));
  }
  geometry(marker,new Float32Array(vertex?v.flatMap(x=>x.point):[]));
  geometry(pickedMarker,new Float32Array(vertex?v.filter(x=>state.chosen.has(x.key)).flatMap(x=>x.point):[]));
  ui();
}
function display(m,reframe=false){
  clearSection();clearSectionReference();unpreview();state.measureRef=null;state.model=m;state.bodyKey=null;state.isolate=false;state.chosen.clear();drawModel(m);sectionOffset();
  clearChainDiagnostics();updateBodySelector();relist();
  $("metrics").textContent=m.edges.length+" CAD edges · "+m.volume.toLocaleString(undefined,{maximumFractionDigits:4})+" mm³ · "+m.bodies.length+(m.bodies.length===1?" body":" bodies");
  solid.geometry.computeBoundingBox();const s=solid.geometry.boundingBox.getSize(new T.Vector3()).toArray();
  $("measure").textContent=s.map(n=>n.toFixed(2)).join(" × ")+" mm · "+m.area.toLocaleString(undefined,{maximumFractionDigits:2})+" mm² surface";
  $("drop").hidden=true;if(reframe)fit();refresh();
}
const a=new T.Vector3(),b=new T.Vector3(),pt=new T.Vector3(),cursor=new T.Vector2(),ray=new T.Raycaster(),depthVector=new T.Vector3();
// Raycaster distances are along a parallel view ray in orthographic mode.
// Euclidean distance from the central camera incorrectly occludes off-axis vertices.
const pickDepth=p=>cam===perspective?p.distanceTo(cam.position):depthVector.copy(p).sub(ray.ray.origin).dot(ray.ray.direction);
function pick(x,y){
  const m=state.model,vertex=state.target==="vertex",face=state.target==="face";if(!m||state.busy||state.preview||state.section||(!outline.visible&&!vertex&&!face))return null;
  const rect=renderer.domElement.getBoundingClientRect(),pts=m.lines;
  cursor.set(x/rect.width*2-1,1-y/rect.height*2);ray.setFromCamera(cursor,cam);
  if(face){
    if(!solid.visible)return null;
    const hit=ray.intersectObject(solid,false)[0];
    if(!hit)return null;
    const offset=hit.faceIndex*3;
    const visible=visibleFaces.find(f=>offset>=f.start&&offset<f.start+f.count);
    return m.faces.find(f=>f.key===visible?.key&&inScope(f))?.key??null;
  }
  const surface=solid.visible&&$("xray").getAttribute("aria-pressed")!=="true"?ray.intersectObject(solid,false)[0]:null;
  let min=Math.max(2,Math.min(30,+$("pick-radius").value||8))**2, key=null, bestDepth=Infinity;
  if(vertex){
    for(const v of m.vertices.filter(inScope)){
      pt.fromArray(v.point);const depth=pickDepth(pt);a.copy(pt).project(cam);
      if(Math.abs(a.z)>1||surface&&depth>surface.distance*1.02)continue;
      const d=(x-(a.x+1)*rect.width/2)**2+(y-(1-a.y)*rect.height/2)**2;
      if(d<=min&&(d<min-.01||depth<bestDepth)){min=d;bestDepth=depth;key=v.key;}
    }
    return key;
  }
  for(const g of m.edges.filter(inScope))for(let i=g.start*3;i<(g.start+g.count)*3;i+=6){
    a.fromArray(pts,i).project(cam);b.fromArray(pts,i+3).project(cam);
    if(Math.abs(a.z)>1||Math.abs(b.z)>1)continue;
    const ax=(a.x+1)*rect.width/2,ay=(1-a.y)*rect.height/2;
    const dx=(b.x-a.x)*rect.width/2,dy=(a.y-b.y)*rect.height/2;
    const t=Math.max(0,Math.min(1,((x-ax)*dx+(y-ay)*dy)/Math.max(1e-7,dx*dx+dy*dy)));
    const d=(x-ax-dx*t)**2+(y-ay-dy*t)**2;if(d>min+.01)continue;
    pt.set(pts[i]+(pts[i+3]-pts[i])*t,pts[i+1]+(pts[i+4]-pts[i+1])*t,pts[i+2]+(pts[i+5]-pts[i+2])*t);
    const depth=pickDepth(pt);
    if(surface&&depth>surface.distance*1.02)continue;
    if(d<min-.01||depth<bestDepth){min=d;key=g.key;bestDepth=depth;}
  }
  return key;
}
const canvas=renderer.domElement;
function chain(k){
  const options={turn:Math.max(0,Math.min(180,Number($("turn").value))),
    limit:Math.floor(Math.max(1,Math.min(16000,+$("limit").value||128))),reach:Math.max(0,+$("reach").value||0),both:$("both").checked,
    branch:$("branch").checked,crease:Math.max(0,Math.min(180,+$("crease").value||0))};
  const edges=state.model.edges.filter(inScope),vertices=state.model.vertices.filter(inScope);
  return state.target==="vertex"?traceVertexChainDetailed(edges,vertices,k,options):traceChainDetailed(edges,k,options);
}
let drag;
canvas.addEventListener("pointerdown",e=>{drag=e.button===0?[e.clientX,e.clientY]:null;});
canvas.addEventListener("pointerup",e=>{
  const down=drag;drag=null;if(!down||Math.hypot(e.clientX-down[0],e.clientY-down[1])>4)return;
  const r=canvas.getBoundingClientRect(),k=pick(e.clientX-r.left,e.clientY-r.top);
  if(k===null)return;
  if(e.altKey&&state.target!=="face"){const result=chain(k),keys=result.keys;if(!e.ctrlKey&&!e.metaKey)state.chosen.clear();for(const key of keys)state.chosen.add(key);describeChains([result]);say("Selected "+keys.length+(state.target==="vertex"?" connected CAD vertex/vertices.":" connected CAD edge(s)."));}
  else if(e.shiftKey){clearChainDiagnostics();state.chosen.delete(k);}
  else {clearChainDiagnostics();if(!e.ctrlKey&&!e.metaKey)state.chosen.clear();state.chosen.add(k);}
  refresh();
});
canvas.addEventListener("pointermove",e=>{
  if(e.buttons||state.target!=="edge")return;
  const r=canvas.getBoundingClientRect(),k=pick(e.clientX-r.left,e.clientY-r.top);
  const tag=k===null?null:k+":"+e.altKey;
  if(tag!==hover.userData.key){hover.userData.key=tag;geometry(hover,linePoints(k===null?new Set():new Set(e.altKey?chain(k).keys:[k])));}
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
      clearSection();clearSectionReference();clearClearance();state.measureRef=null;state.model=null;state.preview=false;state.splitPreview=null;$("split-facts").textContent="";state.bodyKey=null;state.isolate=false;bodyView=null;visibleFaces=[];state.chosen.clear();clearChainDiagnostics();updateBodySelector();$("edge-list").replaceChildren();$("filename").textContent="No solid";$("metrics").textContent="";$("drop").hidden=false;
      faceHighlight.visible=false;
      for(const o of [solid,outline,selected,hover,marker,pickedMarker])geometry(o,new Float32Array());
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
$("sample").onclick=()=>act("Opening test plate.",async()=>{
  await engine();const {model}=await send("sample");state.name="Test plate.step";$("filename").textContent=state.name;display(model,true);
  say("Test plate ready. Try tracing the three angled rim segments, or finish the hole.");
});
for(const e of ["dragenter","dragover"])view.addEventListener(e,event=>{event.preventDefault();view.classList.add("drag");});
view.addEventListener("dragleave",()=>view.classList.remove("drag"));
view.addEventListener("drop",e=>{e.preventDefault();view.classList.remove("drag");load(e.dataTransfer.files[0]);});
$("body-filter").onchange=()=>{
  if(!state.model||state.busy)return;
  const wasIsolated=!!state.isolate;
  unpreview();state.measureRef=null;state.bodyKey=$("body-filter").value?Number($("body-filter").value):null;
  state.chosen.clear();clearChainDiagnostics();
  if(state.bodyKey===null)state.isolate=false;
  let issue=null;
  if(wasIsolated)try{drawModel(state.model);}catch(error){state.isolate=false;drawModel(state.model);issue=error.message;}
  else{hover.userData.key=null;geometry(hover,new Float32Array());}
  updateBodySelector();relist();refresh();if(wasIsolated)fit();
  say(issue??(state.bodyKey===null?"Global selection scope.":"Selecting exclusive topology of Body "+state.bodyKey+(state.isolate?". Scoped body isolated.":". All bodies remain visible.")),!!issue);
};
$("body-isolate").onclick=()=>{
  if($("body-isolate").disabled)return;
  const before=!!state.isolate;state.isolate=!before;
  try{drawModel(state.model);}catch(error){state.isolate=before;drawModel(state.model);say(error.message,true);ui();return;}
  state.measureRef=null;refresh();fit();
  say(state.isolate?"Scoped body isolated for viewing only. Full CAD and STL exports retain all bodies.":"All bodies visible. CAD geometry unchanged.");
};
$("edge-list").onchange=()=>{clearChainDiagnostics();state.chosen=new Set([...$("edge-list").selectedOptions].map(o=>+o.value));refresh();};
$("all").onclick=()=>{clearChainDiagnostics();state.chosen=new Set(collection().map(g=>g.key));refresh();};
$("matching-bores").onclick=()=>{
  if(state.busy||state.preview||state.section||state.target!=="edge"||state.chosen.size!==1)return;
  const keys=matchingBoreKeys(state.model,[...state.chosen][0],state.bodyKey);
  if(keys.length<2)return;
  clearChainDiagnostics();state.chosen=new Set(keys);refresh();
  say(keys.length+" matching bore openings selected on the same CAD face."+
    (keys.length>16?" Deselect to 16 or fewer before batch bore finishing.":" Review selection, then preview your finish."));
};
$("clear").onclick=()=>{clearChainDiagnostics();state.chosen.clear();refresh();};
$("extend").onclick=()=>{const results=[...state.chosen].map(chain);for(const r of results)for(const edge of r.keys)state.chosen.add(edge);describeChains(results);refresh();say("Selection extended to "+state.chosen.size+" CAD "+(state.target==="vertex"?"vertices.":"edges."));};
for(const m of modes)$(m).onclick=()=>{
  state.mode=m;$("size-label").textContent=m==="rectthrough"?"Opening U width (mm)":m==="rectpocket"?"Pocket U width (mm)":["drill","throughdrill","placedthroughdrill","placeddrill"].includes(m)?"Bore diameter (mm)":["recess","pad"].includes(m)?"Retained border (mm)":(m==="ream"||m==="reduce")?"Final bore diameter (mm)":["deepen","shallow"].includes(m)?"Final blind depth (mm)":boreMode(m)?"Outside diameter (mm)":m==="fillet"?"Fillet radius (mm)":state.target==="vertex"&&(m==="chamfer"||m==="flatillet")?"Corner setback (mm)":"Chamfer distance (mm)";
  $("pocket-height").hidden=$("pocket-height-label").hidden=!["rectpocket","rectthrough"].includes(m);
  for(const k of ["pocket-u","pocket-v"])$(k).hidden=$(k+"-label").hidden=!["rectpocket","rectthrough","placedthroughdrill","placeddrill"].includes(m);
  $("pocket-height-label").textContent=m==="rectthrough"?"Opening V length (mm)":"Pocket V length (mm)";
  $("radius").hidden=$("radius-label").hidden=!["chamfillet","flatillet"].includes(m);
  $("bore-depth").hidden=$("bore-depth-label").hidden=!["counterbore","counterseat","recess","drill","pad","rectpocket","placeddrill"].includes(m);
  $("bore-depth-label").textContent=m==="pad"?"Height (mm)":m==="counterseat"?"Straight recess (mm)":"Depth (mm)";
  $("bore-angle").hidden=$("bore-angle-label").hidden=!["countersink","counterseat"].includes(m);
  $("operation-options").hidden=boreMode(m)||["recess","drill","pad","throughdrill","rectpocket","rectthrough","placedthroughdrill","placeddrill"].includes(m);
  $("mode-help").textContent=m==="placeddrill"?"Cut a flat-bottom blind circular pocket normal to one hole-free rectangular face. Enter diameter, depth and signed U/V offsets. Native cylinder and positive full-floor material margin are verified; breakthrough, hidden voids and other-body contact are refused.":m==="placedthroughdrill"?"Cut a placed circular through opening normal to one hole-free rectangular face. Enter diameter and signed U/V offsets. Native uninterrupted thickness, full cylinder containment and complete opposed rims are verified; hidden voids and other-body contact are refused.":m==="rectthrough"?"Cut a dimensioned rectangular through opening on one hole-free rectangular face. Set U width, V length and signed offsets. Native uninterrupted wall thickness, complete opposite rim and four walls are proved; hidden voids, side breaches and other-body contact are refused.":m==="rectpocket"?"Cut a dimensioned blind rectangular pocket on one hole-free rectangular face. U width, V length and signed center offsets set the native profile. Keep positive borders; hidden voids, breakthrough and other-body contact are refused.":m==="pad"?"Add an equal-border raised pad outward from one hole-free rectangular or circular planar face. Enter border and height; preview before applying. Other-body contact and overlap are refused.":m==="throughdrill"?"Drill a centered through bore normal to one hole-free rectangular, circular or equal-radius rounded-rectangle face. Enter diameter only. The native uninterrupted material thickness and opposite circular exit are proved; hidden voids or other-body contact are refused.":m==="drill"?"Drill a centered flat-bottom blind bore normal to one hole-free rectangular, circular or equal-radius rounded-rectangle face. Enter final diameter and depth; preview before applying. Breakthrough or hidden voids are refused.":m==="recess"?"Cut an inset pocket into one hole-free rectangular, circular, equal-radius rounded-rectangle or strict convex polygonal planar face. Rounded border must be smaller than the corner radius; polygon borders must retain every corner. Retains an equal border and a flat floor; refuses breakthrough or hidden voids.":boreMode(m)?(m==="shallow"?"Shallow one or more matching straight flat-bottom blind bores to an absolute smaller positive depth, retaining their diameters. The native bottom fill must not touch another body. Select the opening rim; through-holes are refused.":m==="deepen"?"Deepen one or more matching straight flat-bottom blind bores to an absolute final depth, retaining their diameters. Through-holes, breakthrough and void intersections are refused. Select the opening rim, not the floor.":m==="reduce"?"Reduce matching straight through or flat-bottom blind bores to a smaller final diameter by adding a native solid annulus. Retains original depths and surrounding bodies; selection is one rim per bore.":m==="ream"?"Enlarge matching straight through or flat-bottom blind bores to a larger diameter at their original full depth. Select one rim per bore; preserves the original termination and rejects wall or void breaches.":m==="counterseat"?"A straight cylindrical recess followed by a conical seat, in one edit. Preview reports total depth. Select up to 16 matching bore openings on one body (one opening per bore).":"Select up to 16 marked straight bore openings of equal diameter on one body (one opening per bore). Each end determines its inward direction. All or none; preview before committing."):state.target!=="vertex"?"":({chamfer:"Cuts a flat face across a three-edge corner.",flatillet:"Cuts a flat corner face, then rounds its rim.",fillet:"Rounds the incident CAD edges together at the chosen corner.",chamfillet:"Bevels the incident edges and rounds their new shoulders."})[m];
  for(const k of modes)$(k).setAttribute("aria-pressed",String(k===m));refresh();
};
for(const t of ["edge","vertex","face"])$("select-"+t).onclick=()=>{
  if(state.busy)return;state.target=t;state.chosen.clear();clearChainDiagnostics();
  geometry(hover,new Float32Array());hover.userData.key=null;
  for(const m of ["chamfer","fillet","chamfillet"])$(m).hidden=t==="face";$("recess").hidden=$("drill").hidden=$("pad").hidden=$("throughdrill").hidden=$("rectpocket").hidden=$("rectthrough").hidden=$("placedthroughdrill").hidden=$("placeddrill").hidden=t!=="face";$("flatillet").hidden=t!=="vertex";for(const m of ["countersink","counterbore","counterseat","ream","reduce","deepen","shallow"])$(m).hidden=t!=="edge";
  for(const k of ["edge","vertex","face"])$("select-"+k).setAttribute("aria-pressed",String(k===t));
  relist();$(t==="face"?"recess":(["recess","drill","pad","throughdrill","rectpocket","rectthrough","placedthroughdrill","placeddrill"].includes(state.mode)||state.mode==="flatillet"&&t!=="vertex"||boreMode(state.mode)&&t!=="edge")?"chamfer":state.mode).click();
};
for(const [id,kind] of [["outer-boundary","outer"],["inner-boundary","inner"],["patch-boundary","patch"]])$(id).onclick=()=>{
  const keys=scopedBoundary(kind);
  if(!keys.length)return;
  $("select-edge").click();state.chosen=new Set(keys);refresh();
  say("Selected "+keys.length+" "+(kind==="outer"?"outer boundary":kind==="patch"?"patch perimeter":"inner rim")+" CAD edge(s).");
};
$("section-axis").onchange=()=>{clearSection();sectionOffset();ui();};
$("section-use-face").onclick=()=>{
  const face=selectedSectionFace();if(!face)return;
  clearSection();state.sectionReference=face;
  $("section-axis").querySelector('option[value="face"]').disabled=false;$("section-axis").value="face";
  sectionOffset();ui();say("Native plane referenced from Face "+face.key+". Set signed offset, then Inspect section.");
};
for(const k of customNormalInputs)$(k).oninput=()=>{clearSection();sectionOffset();ui();};
$("section-offset").oninput=()=>{clearSection();ui();};
$("section-flip").onchange=sectionClip;
$("section-exit").onclick=()=>{clearSection();refresh();say("Section closed. Full solid restored.");};
$("section-run").onclick=()=>act("Computing native section…",async()=>{
  clearSection();clearClearance();
  if(!$("section-offset").value.trim())throw Error("Enter a section offset in millimeters.");
  const axis=$("section-axis").value,ref=sectionReference();
  if(axis==="face"&&!ref)throw Error("Reference a current planar face first.");
  const normal=axis==="custom"?customSectionNormal():null;
  if(axis==="custom"&&!normal)throw Error("Enter a finite nonzero custom normal.");
  const receipt=await send("section",{revision:state.model.revision,axis,offset:Number($("section-offset").value),...(axis==="face"?{faceKey:ref.key}:axis==="custom"?{normal}:{})});
  state.chosen.clear();clearChainDiagnostics();refresh();
  showSection(receipt);say("Native section ready. Inspection only; solid unchanged.");
});
$("section-export").onclick=()=>act("Writing native STEP contours…",async()=>{
  const inspected=state.section,revision=state.model?.revision;
  if(!inspected||inspected.revision!==revision||!inspected.edges.length||inspected.edges.length>1024)
    throw Error("Inspect a current section with 1–1024 native edges first.");
  const {axis,offset,faceKey,normal}=inspected;
  const r=await send("exportSection",{revision,axis,offset,...(axis==="face"?{faceKey}:axis==="custom"?{normal}:{})});
  if(state.section!==inspected||state.model.revision!==revision||r.revision!==revision||r.axis!==axis||
    r.offset!==offset||r.faceKey!==faceKey||r.edgeCount!==inspected.edges.length||
    !Number.isFinite(r.coordinate)||!Number.isFinite(r.length)||Math.abs(r.coordinate-inspected.coordinate)>1e-6||Math.abs(r.length-inspected.length)>1e-6+1e-9*inspected.length||
    !Array.isArray(r.normal)||r.normal.length!==3||r.normal.some((v,i)=>!Number.isFinite(v)||Math.abs(v-normal[i])>1e-7)||
    !(r.file instanceof Blob)||r.file.size===0)throw Error("Section export result is stale or invalid.");
  download(r.file,state.name.replace(/\.(step|stp)$/i,"")+"-section-curves.step");
  say("Exported native STEP contour curves only; full solid unchanged.");
});
for(const id of ["split-axis","split-coordinate"])$(id).oninput=()=>{if(state.splitPreview)refresh();ui();};
$("split-preview").onclick=()=>{
  if(state.splitPreview){refresh();say("Split preview cancelled. Committed body unchanged.");return;}
  act("Computing native body split…",async()=>{
    const m=state.model,bodyKey=state.bodyKey??(m.bodies.length===1?m.bodies[0].key:null);
    if(state.preview||state.section||bodyKey===null||!$("split-coordinate").value.trim())throw Error("Choose one current body and a split coordinate.");
    const request={revision:m.revision,bodyKey,axis:$("split-axis").value,offset:Number($("split-coordinate").value)};
    const r=await send("previewSplit",request);
    if(state.model!==m||r.model.revision!==null||r.model.bodies.length!==m.bodies.length+1)throw Error("Split preview is stale or invalid.");
    drawModel(r.model);clearClearance();state.preview=true;state.splitPreview=request;updatePalette();if(state.isolate)fit();
    for(const o of [selected,marker,pickedMarker])geometry(o,new Float32Array());faceHighlight.visible=false;
    $("split-facts").textContent="Preview: "+r.splitVolumes.map(x=>x.toFixed(4)).join(" / ")+" mm³; matching cut-face area "+r.interfaceArea.toFixed(4)+" mm². Original material volume retained.";
    say("Native split preview only. Apply split to commit the two solids.");
  });
};
$("split-apply").onclick=()=>act("Applying native body split…",async()=>{
  const d=state.splitPreview;if(!d||d.revision!==state.model?.revision)throw Error("Preview the current native split before applying.");
  const r=await send("split",d);
  display(r.model);say("Native body split applied. Select either half to export separately.");
});
for(const id of probeInputs)$(id).oninput=clearProbe;
$("probe-run").onclick=()=>act("Measuring material intervals along native section normal…",async()=>{
  clearProbe();const section=state.section;
  if(!section||section.revision!==state.model.revision)throw Error("Inspect a committed section first.");
  const values=probeInputs.map(id=>$(id).value.trim()),origin=values.map(Number);
  if(!values.every(Boolean)||!origin.every(Number.isFinite))throw Error("Enter three finite model coordinates.");
  const r=await send("thickness",{revision:section.revision,origin,direction:section.normal});
  const validPair=(v,w)=>Array.isArray(v)&&v.length===3&&v.every((x,i)=>Number.isFinite(x)&&Math.abs(x-w[i])<1e-7);
  if(r.revision!==section.revision||!validPair(r.origin,origin)||!validPair(r.direction,section.normal)||
    !Array.isArray(r.parts)||r.parts.length!==state.model.bodies.length||new Set(r.parts.map(p=>p.bodyKey)).size!==r.parts.length||
    !Number.isFinite(r.total)||r.total<0)throw Error("Invalid native thickness receipt.");
  const points=[],facts=[];let total=0,count=0;
  const fmt=x=>x.toFixed(4);
  for(const p of r.parts){
    if(!state.model.bodies.some(b=>b.key===p.bodyKey)||!Array.isArray(p.intervals)||!Number.isFinite(p.total)||p.total<0)
      throw Error("Invalid native body thickness receipt.");
    let sum=0,previous=-Infinity;
    for(const v of p.intervals){
      if(![v.start,v.end,v.length].every(Number.isFinite)||v.end<=v.start||v.start<previous-1e-5||Math.abs(v.end-v.start-v.length)>1e-6*Math.max(1,v.length))
        throw Error("Invalid native material interval.");
      previous=v.end;sum+=v.length;count++;
      if(count>4096)throw Error("Too many native material intervals.");
      for(const t of [v.start,v.end])points.push(...origin.map((x,i)=>x+t*r.direction[i]));
    }
    if(Math.abs(sum-p.total)>1e-6*Math.max(1,sum))throw Error("Invalid native material length subtotal.");
    total+=sum;
    const shown=p.intervals.slice(0,8).map(v=>fmt(v.length)+" mm ["+fmt(v.start)+", "+fmt(v.end)+"]");
    facts.push("Body "+p.bodyKey+": "+fmt(sum)+" mm"+(shown.length?" — "+shown.join("; ")+(p.intervals.length>8?"; +"+(p.intervals.length-8)+" more":""):" — no material"));
  }
  if(Math.abs(total-r.total)>1e-6*Math.max(1,total))throw Error("Invalid native material length total.");
  geometry(thicknessLine,Float32Array.from(points));
  $("probe-facts").textContent=fmt(total)+" mm total native material length · "+count+" interval(s) · "+facts.join(" | ")+". Signed endpoint distances from probe point along the section normal. Separate bodies may overlap; sum is not an assembly union or minimum wall thickness.";
  say("Native material probe ready. Solid unchanged.");
});
$("clearance-pin").onclick=()=>{
  if(!state.model||state.chosen.size!==1||state.preview||state.section)return;
  state.measureRef={revision:state.model.revision,target:state.target,key:[...state.chosen][0]};
  clearClearance();ui();
  say("First reference pinned. Choose a second CAD entity.");
};
$("clearance-unpin").onclick=()=>{state.measureRef=null;clearClearance();ui();};
$("clearance").onclick=()=>act("Measuring native clearance…",async()=>{
  clearClearance();
  const refs=state.measureRef?[{target:state.measureRef.target,key:state.measureRef.key},{target:state.target,key:[...state.chosen][0]}]:undefined;
  const receipt=await send("measure",{revision:state.model.revision,...(refs?{refs}:{target:state.target,keys:[...state.chosen]}),...(state.bodyKey===null?{}:{bodyKey:state.bodyKey})});
  showClearance(receipt);
  say("Native clearance measured. Solid unchanged.");
});
$("mating-contact").onclick=()=>act("Measuring native mating contact…",async()=>{
  clearClearance();
  const revision=state.model.revision,keys=[...state.chosen];
  const r=await send("matingContact",{revision,keys});
  if(r.revision!==revision||!Array.isArray(r.keys)||r.keys.some((k,i)=>k!==keys[i])||!["full","partial","no-positive-area"].includes(r.status)||!Number.isFinite(r.area)||r.area<0||!Array.isArray(r.coverage)||r.coverage.length!==2||r.coverage.some(v=>!Number.isFinite(v)||v<0||v>1))throw Error("Invalid native mating contact receipt.");
  $("mating-facts").textContent=r.status+" · "+r.area.toFixed(4)+" mm² shared area · "+r.coverage.map(v=>(v*100).toFixed(2)+"%").join(" / ")+" face coverage · "+r.patches+" patch(es). Zero solid overlap. Not a tolerance or mechanical fit certificate.";
  say("Native mating contact measured. Solid unchanged.");
});
function editData(){return{revision:state.model.revision,...(state.bodyKey===null?{}:{bodyKey:state.bodyKey}),target:state.target,mode:state.mode,size:Number($("size").value),radius:Number($("radius").value),edges:[...state.chosen],
  ...(["rectpocket","rectthrough"].includes(state.mode)?{pocketHeight:Number($("pocket-height").value)}:{}),
  ...(["rectpocket","rectthrough","placedthroughdrill","placeddrill"].includes(state.mode)?{offsetU:Number($("pocket-u").value),offsetV:Number($("pocket-v").value)}:{}),
  angle:Number($(["countersink","counterseat"].includes(state.mode)?"bore-angle":"angle").value),...(["rectthrough","placedthroughdrill"].includes(state.mode)?{}:{depth:Number($("bore-depth").value)}),side:Number($("side").value),clamp:!boreMode(state.mode)&&!["recess","drill","pad","throughdrill","rectpocket","rectthrough","placedthroughdrill","placeddrill"].includes(state.mode)&&$("clamp").checked};}
// Preset operations only stage UI parameters; deliberate current topology
// selection and native preview/apply remain separate user actions.
function refreshPresets(name=""){
  $("preset-list").replaceChildren(new Option("Choose saved preset",""),...[...presetBank.values()].map(p=>new Option(p.name,p.name)));
  $("preset-list").value=name;
  ui();
}
function presetAction(fn){
  if(state.busy||state.preview||state.section)return;
  try{fn();}catch(e){say(e.message,true);}
}
$("preset-list").onchange=ui;
$("preset-save").onclick=()=>presetAction(()=>{
  if(!state.model)return;
  const p=addPreset(presetBank,capturePreset($("preset-name").value,state.target,state.mode,editData()));
  $("preset-name").value="";
  refreshPresets(p.name);say("Preset saved: "+p.name+". Solid unchanged.");
});
$("preset-stage").onclick=()=>presetAction(()=>{
  const p=presetBank.get($("preset-list").value);if(!p)return;
  state.measureRef=null;
  $("select-"+p.target).click();$(p.mode).click();
  const v=p.params;
  // Reset irrelevant controls too, so the session never receives a hidden
  // malformed value left over from a different operation.
  $("size").value=v.size;$("radius").value=v.radius??.2;
  $("angle").value=!boreMode(p.mode)?v.angle??45:45;
  $("bore-angle").value=boreMode(p.mode)?v.angle??90:90;
  $("pocket-height").value=v.pocketHeight??5;$("pocket-u").value=v.offsetU??0;$("pocket-v").value=v.offsetV??0;
  $("bore-depth").value=v.depth??1;$("side").value=v.side??0;
  $("clamp").checked=v.clamp??false;
  refresh();say("Preset staged: "+p.name+". Select fresh CAD geometry, then preview or apply.");
});
$("preset-delete").onclick=()=>presetAction(()=>{
  const name=$("preset-list").value;
  if(presetBank.delete(name)){refreshPresets();say("Preset removed from this session. Solid unchanged.");}
});
$("preset-export").onclick=()=>presetAction(()=>{
  const p=presetBank.get($("preset-list").value);if(!p)return;
  download(new Blob([serializePreset(p)],{type:"application/json"}),"stepsculpt-finish.json");
  say("Exported finish preset. No CAD geometry or selection included.");
});
$("preset-import").onclick=()=>presetAction(()=>$("preset-file").click());
$("preset-file").onchange=async()=>{
  const file=$("preset-file").files[0];$("preset-file").value="";
  if(!file||state.busy||state.preview||state.section)return;
  if(file.size>maxPresetBytes){say("Finish preset is too large.",true);return;}
  await act("Reading finish preset…",async()=>{
    const p=addPreset(presetBank,parsePreset(await file.text()));
    refreshPresets(p.name);say("Imported finish preset: "+p.name+". Use Stage to load parameters.");
  });
};
for(const k of ["crease","turn","limit","reach","both","branch"])$(k).oninput=()=>{
  clearChainDiagnostics();hover.userData.key=null;geometry(hover,new Float32Array());
};
for(const k of ["size","radius","angle","side","clamp","bore-depth","bore-angle","pocket-height","pocket-u","pocket-v"])$(k).oninput=()=>{if(state.preview){refresh();say("Parameters changed. Preview again or apply.");}};
$("preview").onclick=()=>{
  if(state.preview){refresh();say("Preview dismissed. Solid unchanged.");return;}
  act("Building CAD preview.",async()=>{
    const data=editData(),{model,usedSize,usedDepth}=await send("preview",data);drawModel(model);clearClearance();state.preview=true;updatePalette();if(state.isolate)fit();
    for(const o of [selected,marker,pickedMarker])geometry(o,new Float32Array());
    faceHighlight.visible=false;
    const delta=model.volume-state.model.volume;
    say("Preview only. "+(boreMode(data.mode)&&data.edges.length>1?data.edges.length+" bore openings. ":"")+(usedSize<data.size?"Size limited to "+usedSize.toFixed(3)+" mm. ":"")+
      (usedDepth!==undefined?(["rectthrough","placedthroughdrill"].includes(data.mode)?"Thickness: ":data.mode==="pad"?"Height: ":"Depth: ")+usedDepth.toFixed(3)+" mm. ":"")+"Volume change: "+(delta>0?"+":"")+delta.toFixed(4)+" mm³. Apply to commit.");
  });
};
$("apply").onclick=()=>act("Finishing CAD solid…",async()=>{
  const mode=state.mode;
  const data=editData(),{model,usedSize}=await send("edit",data);
  display(model);say((mode==="placeddrill"?"Placed circular pocket":mode==="placedthroughdrill"?"Placed circular opening":mode==="rectthrough"?"Placed rectangle opening":mode==="rectpocket"?"Placed rectangle pocket":mode==="throughdrill"?"Through bore":mode[0].toUpperCase()+mode.slice(1))+" applied. "+(boreMode(mode)&&data.edges.length>1?data.edges.length+" bore openings. ":"")+"CAD solid validated." +
    (usedSize<data.size?" Size limited to "+usedSize.toFixed(3)+" mm.":""));
});
for(const k of ["undo","redo"])$(k).onclick=()=>act("Updating history…",async()=>{
  const {model}=await send(k);if(model)display(model);say(k==="undo"?"Previous solid restored.":"Edit restored.");
});
$("history-step").onchange=updateHistory;
$("history-restore").onclick=()=>act("Restoring native checkpoint.",async()=>{
  const {model}=await send("restore",{revision:state.model.revision,step:Number($("history-step").value)});
  if(model)display(model);
  say("Native checkpoint restored. Later edits remain available for redo until a new edit.");
});
$("frame").onclick=fit;
$("view-direction").onchange=()=>chooseView($("view-direction").value);
$("face-view").onclick=()=>{const n=faceViewNormal();if(n)chooseView("face",n);};
$("edge-toggle").onclick=()=>{outline.visible=!outline.visible;$("edge-toggle").setAttribute("aria-pressed",outline.visible);};
function toggle(id,fn){$(id).onclick=()=>{const on=$(id).getAttribute("aria-pressed")!=="true";$(id).setAttribute("aria-pressed",on);fn(on);};}
toggle("solid-toggle",on=>{solid.visible=on;});
toggle("xray",on=>{outline.material.depthTest=!on;marker.material.depthTest=!on;});
const palettes={steel:["#162028","#91abcd","#162129"],paper:["#e7edf2","#6087aa","#172c3c"],graphite:["#252529","#bdbbc4","#16161a"],clay:["#272329","#dbb097","#322121"]};
function updatePalette(){
  const [bg,part,edge]=palettes[$("palette").value]??palettes.steel;
  renderer.setClearColor(bg);solid.material.color.set(state.preview?"#96cbb5":part);outline.material.color.set(edge);
}
function preference(key,value){
  try{if(value!==undefined)localStorage.setItem("stepsculpt."+key,value);else return localStorage.getItem("stepsculpt."+key);}catch{/* file: storage is optional */}
}
for(const id of ["theme","palette"]){
  const value=preference(id);if([...$(id).options].some(o=>o.value===value))$(id).value=value;
  $(id).onchange=()=>{preference(id,$(id).value);document.body.dataset.theme=$("theme").value;updatePalette();};
}
document.body.dataset.theme=$("theme").value;updatePalette();
const helps={
  "crease":"Ignore candidate chain edges below this angle between neighboring faces. A value of 0 disables this filter.",
  "turn":"Maximum change in travel direction between connected CAD edges. Straight is 0°; a square turn is 90°.",
  "limit":"Maximum edges included in a trace, including its seed.",
  "reach":"Maximum length along a chain measured from the middle of the seed. Zero means unlimited.",
  "pick-radius":"Screen-space distance within which a click can pick an edge or vertex. Does not change highlight width.",
  "both":"Trace away from both endpoints of the seed instead of following just its forward end.",
  "branch":"Stop rather than choosing between multiple eligible continuations. Ties, parametric seams and undirected vertex forks always stop.",
  "size":"Millimeters: use a bevel distance, fillet radius, corner setback or retained border as labeled.",
  "bore-depth":"Depth below the selected planar rim or face, or height above the face for Raised pad. A cut must retain its required bore or pocket floor.",
  "bore-angle":"Full included cone angle; 90° is the standard example. Depth is calculated from bore and outside diameters.",
  "radius":"Independent radius applied along the newly created bevel shoulders or corner rim.",
  "angle":"45° is equal-distance bevel mode. Other angles are measured from the chosen reference face.",
  "side":"Choose the first or second adjacent CAD face for angle measurement. Preview to see which side is deeper.",
  "clamp":"Limit the requested size to 45% of the shortest selected edge. The kernel can still reject a tight blend.",
  "detail":"Controls display mesh and STL export precision, not the analytic STEP model.",
  "smooth":"Smooth shading over mesh triangles. Has no effect on exported STEP or STL geometry.",
  "stl-encoding":"Binary is compact. ASCII is inspectable and uses the decimal precision below.",
  "stl-precision":"Number of decimal places used for ASCII vertex coordinates. Does not apply to binary STL or STEP."
};
for(const [id,desc] of Object.entries(helps)){
  const input=$(id),label=document.querySelector('label[for="'+id+'"]')??input.closest("label");
  if(!label)continue;
  const tip=document.createElement("span");tip.className="info-tip";tip.tabIndex=0;tip.textContent="?";tip.title=desc;
  tip.setAttribute("aria-label",desc);input.title=desc;
  tip.addEventListener("click",e=>e.preventDefault());
  label.append(" ",tip);
}
function download(file,name){
  const url=URL.createObjectURL(file),a=document.createElement("a");a.href=url;a.download=name;a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1500);
}
$("save-app").onclick=()=>download(new Blob([originalApp],{type:"text/html"}),"stepsculpt.html");
$("smooth").onchange=()=>{solid.material.flatShading=!$("smooth").checked;solid.material.needsUpdate=true;};
$("detail").onchange=()=>act("Refreshing display mesh.",async()=>{
  const field=state.target==="face"?"faceId":state.target==="vertex"?"id":"edgeId";
  const identities=new Set(collection().filter(g=>state.chosen.has(g.key)).map(g=>g[field]));
  const bodyId=state.model.bodies.find(b=>b.key===state.bodyKey)?.id,wasIsolated=!!state.isolate;
  const {model}=await send("remesh",{tolerance:Number($("detail").value)});display(model);
  state.bodyKey=model.bodies.find(b=>b.id===bodyId)?.key??null;
  state.isolate=wasIsolated&&state.bodyKey!==null;
  try{drawModel(model);}catch{state.isolate=false;drawModel(model);}
  updateBodySelector();relist();
  state.chosen=new Set(collection().filter(g=>identities.has(g[field])).map(g=>g.key));refresh();
  say("Display detail updated. CAD geometry unchanged.");
});
function stlBlob(mesh){
  const binary=$("stl-encoding").value==="binary";
  const full=new T.BufferGeometry();full.setAttribute("position",new T.BufferAttribute(mesh.positions,3));
  full.setIndex(new T.BufferAttribute(mesh.triangles,1));
  let result;
  try{result=new STLExporter().parse(new T.Mesh(full,solid.material),{binary});}finally{full.dispose();}
  if(!binary){
    const dp=Math.max(3,Math.min(12,Math.floor(Number($("stl-precision").value)||7)));
    result=result.replace(/(vertex )([^\n]+)/g,(_,a,b)=>a+b.trim().split(/\s+/).map(x=>Number(x).toFixed(dp)).join(" "));
  }
  return new Blob([result],{type:"model/stl"});
}
$("stl").onclick=()=>{
  refresh();
  // Ordinary full export includes every committed solid even while isolated.
  download(stlBlob(state.model),state.name.replace(/\.(step|stp)$/i,"")+"-mesh.stl");say("Exported a tessellated copy. STEP solid unchanged.");
};
$("stl-body").onclick=()=>act("Tessellating scoped native solid.",async()=>{
  const bodyKey=state.bodyKey,revision=state.model.revision;
  const r=await send("meshBody",{revision,bodyKey});
  if(r.revision!==revision||state.model.revision!==revision||r.bodyKey!==bodyKey||state.bodyKey!==bodyKey)
    throw Error("Scoped mesh result is stale.");
  download(stlBlob(r.mesh),state.name.replace(/\.(step|stp)$/i,"")+"-body-"+bodyKey+".stl");
  say("Exported tessellated Body "+bodyKey+" only. Full STEP and STL remain unchanged.");
});
for(const id of ["overlap-a","overlap-b"])$(id).onchange=()=>{$("overlap-facts").textContent="";ui();};
$("overlap-run").onclick=()=>act("Checking native material overlap.",async()=>{
  $("overlap-facts").textContent="";
  const keys=["overlap-a","overlap-b"].map(k=>Number($(k).value)),revision=state.model.revision;
  const r=await send("bodyOverlap",{revision,keys});
  if(r.revision!==revision||state.model.revision!==revision||r.keys.some((k,i)=>k!==keys[i]))throw Error("Body overlap result is stale.");
  const volume=r.volume.toLocaleString(undefined,{maximumFractionDigits:9});
  $("overlap-facts").textContent="Bodies "+keys.join(" / ")+": "+(r.status==="positive"?
    volume+" mm3 shared material in "+r.components+" solid region(s).":
    "No positive common volume; touching or separated. This is not a clearance check.");
  say("Native overlap check complete. CAD geometry unchanged.");
});
$("export-body").onclick=()=>act("Writing scoped STEP.",async()=>{
  const key=state.bodyKey,revision=state.model.revision;
  const {file,bodyKey}=await send("exportBody",{revision,bodyKey:key});
  download(file,state.name.replace(/\.(step|stp)$/i,"")+"-body-"+bodyKey+".step");
  say("Exported native Body "+bodyKey+" only. Full STEP remains unchanged.");
});
$("save").onclick=()=>act("Writing STEP…",async()=>{
  const {file}=await send("export");const url=URL.createObjectURL(file),a=document.createElement("a");
  a.href=url;a.download=state.name.replace(/\.(step|stp)$/i,"")+"-sculpted.step";a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1500);say("Exported the edited STEP solid.");
});
window.addEventListener("keydown",e=>{
  if(/INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName))return;
  if((e.ctrlKey||e.metaKey)&&!e.altKey&&["z","y"].includes(e.key.toLowerCase())){
    e.preventDefault();$(e.shiftKey||e.key.toLowerCase()==="y"?"redo":"undo").click();return;
  }
  if(e.ctrlKey||e.altKey||e.metaKey)return;
  if(e.key.toLowerCase()==="o")$("open").click();
  if(e.key.toLowerCase()==="f")fit();
});
ui();
