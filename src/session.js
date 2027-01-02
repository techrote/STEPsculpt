// SPDX-License-Identifier: AGPL-3.0-only
import init from "replicad-opencascadejs";
import {setOC,importSTEP,isShape3D,measureVolume,measureArea,makeBox,makeCylinder,iterTopo,castAndDelete,Vertex,Vector,makeSolid,makePolygon,makeLine,makeThreePointArc,assembleWire,makeFace,basicFaceExtrusion,revolution,HASH_CODE_MAX} from "replicad";
import {rectanglePocketFrame} from "./planar-pocket.js";
let engine;
function initialize(wasm){
  if(!engine){
    engine=(async()=>{
      const module=wasm instanceof WebAssembly.Module?wasm:new WebAssembly.Module(wasm);
      const oc=await init({instantiateWasm(imports,ready){const instance=new WebAssembly.Instance(module,imports);ready(instance,module);return instance.exports;},print:()=>{},printErr:()=>{}});
      setOC(oc);return oc;
    })().catch(e=>{engine=undefined;throw e;});
  }
  return engine;
}

export async function createStepSession(wasm){
  const oc=await initialize(wasm);
  let shape,ids=new Map(),verts=new Map(),faceInfoByKey=new Map(),edgeInfo=new Map(),boreInfo=new Map(),recessInfo=new Map(),bodies=[],revision=0;
  const past=[],future=[],pastOps=[],futureOps=[],options={tolerance:.04,angularTolerance:.2};
  let historyOrigin="",firstStep=0,committedVolume=0;
  // Keep display-only operation receipts paired with the exact native snapshots.
  // Never replay old topology keys against a changed shape.
  const history=()=>({origin:historyOrigin,firstStep,currentStep:firstStep+past.length,
    operations:[...pastOps,...futureOps.slice().reverse()].map(o=>({...o,...(o.splitVolumes?{splitVolumes:o.splitVolumes.slice()}: {})}))});
  function record(request,used,m,depth){
    const mode=request.mode,compound=["chamfillet","flatillet"].includes(mode);
    const usesAngle=["chamfer","chamfillet","countersink","counterseat"].includes(mode)&&
      !(request.target==="vertex"&&mode==="chamfer");
    const receipt={step:firstStep+past.length+1,mode,target:request.target??"edge",
      count:new Set(request.edges).size,requestedSize:request.size,usedSize:used.size,
      ...(mode==="splitbody"?{axis:request.axis,splitVolumes:used.splitVolumes.slice(),interfaceArea:used.interfaceArea}:{}),
      beforeVolume:committedVolume,afterVolume:m.volume,
      ...(request.bodyKey!==undefined?{bodyKey:request.bodyKey}:{}),
      ...(compound?{requestedRadius:request.radius,usedRadius:used.radius}:{}),
      ...(usesAngle?{angle:request.angle??(mode==="countersink"||mode==="counterseat"?90:45)}:{}),
      ...(usesAngle&&["chamfer","chamfillet"].includes(mode)?{side:request.side??0}:{}),
      ...(depth!==undefined?{usedDepth:depth}:{}),
      ...(["counterbore","counterseat","recess","drill","pad","rectpocket","placeddrill"].includes(mode)?{requestedDepth:request.depth}:{}),
      ...(["rectpocket","rectthrough"].includes(mode)?{pocketHeight:request.pocketHeight}:{}),
      ...(["rectpocket","rectthrough","placedthroughdrill","placeddrill"].includes(mode)?{offsetU:request.offsetU,offsetV:request.offsetV}:{}),clamp:!!request.clamp};
    past.push(shape);pastOps.push(receipt);
    if(past.length>20){past.shift().delete();pastOps.shift();firstStep++;}
    clear(future);futureOps.length=0;
  }
  function moveHistory(step){
    const current=firstStep+past.length,delta=step-current;
    if(!delta)return{};
    const from=delta<0?past:future,to=delta<0?future:past,
      fromOps=delta<0?pastOps:futureOps,toOps=delta<0?futureOps:pastOps;
    const s=from[from.length-Math.abs(delta)];
    // Read/mesh the destination before moving any stacks. On failure the
    // current native shape, revision and both history branches stay intact.
    const m=read(s);
    for(let i=0;i<Math.abs(delta);i++){
      to.push(shape);toOps.push(fromOps.pop());shape=from.pop();
    }
    return select(s,m);
  }
  const hash=e=>oc.ReplicadShapeHasher.HashCode(e,HASH_CODE_MAX);
  const dot=(a,b)=>a.reduce((sum,x,i)=>sum+x*b[i],0);
  const sub=(a,b)=>a.map((x,i)=>x-b[i]);
  const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
  const norm=v=>Math.hypot(...v);
  // Recover a true rectangular native wire from four complete, connected
  // straight edges, not from tessellation or a world-axis bounding box.
  function rectangle(w,byKey,normal){
    if(!w?.complete||w.edges.length!==4||!normal)return null;
    const edges=w.edges.map(k=>byKey.get(k));
    if(edges.some(e=>e?.kind!=="LINE"||e.tips?.length!==2||e.length<=1e-6))return null;
    const first=edges[0].tips[0],points=[first.point],seen=new Set([first.id]);
    let end=edges[0].tips[1],remaining=edges.slice(1);
    for(let i=0;i<3;i++){
      if(seen.has(end.id))return null;
      points.push(end.point);seen.add(end.id);
      const choices=remaining.filter(e=>e.tips.some(t=>t.id===end.id));
      if(choices.length!==1)return null;
      const edge=choices[0];remaining=remaining.filter(e=>e!==edge);
      end=edge.tips.find(t=>t.id!==end.id);
    }
    if(end.id!==first.id||remaining.length)return null;
    const a=sub(points[1],points[0]),b=sub(points[3],points[0]),width=norm(a),height=norm(b);
    const u=a.map(x=>x/width),v=b.map(x=>x/height);
    if(!Number.isFinite(width*height)||width<=1e-6||height<=1e-6||
      Math.abs(dot(u,v))>1e-7||Math.abs(dot(u,normal))>1e-7||Math.abs(dot(v,normal))>1e-7||
      norm(sub(sub(points[2],points[1]),b))>1e-6)return null;
    return {center:points[0].map((x,i)=>x+(a[i]+b[i])/2),width,height,u,v};
  }
  const corners=r=>[[-1,-1],[1,-1],[1,1],[-1,1]].map(([i,j])=>
    r.center.map((x,k)=>x+i*r.width*r.u[k]/2+j*r.height*r.v[k]/2));
  function sameRectangle(a,b){
    return !!a&&!!b&&corners(a).every(x=>corners(b).some(y=>norm(sub(x,y))<1e-6));
  }
  // Strict convex, complete single-wires of native straight edges. All other
  // vertices must lie strictly inside every support line, ruling out crossing,
  // concave and redundant collinear vertices without mesh approximations.
  function convexPolygon(w,byKey,normal){
    if(!w?.complete||w.edges.length<3||w.edges.length>16||!normal||Math.abs(norm(normal)-1)>1e-7)return null;
    const edges=w.edges.map(k=>byKey.get(k));
    if(edges.some(e=>e?.kind!=="LINE"||e.closed||e.tips?.length!==2||!(e.length>1e-6)))return null;
    const first=edges[0].tips[0],points=[first.point],seen=new Set([first.id]);
    let end=edges[0].tips[1],remaining=edges.slice(1);
    while(remaining.length){
      if(seen.has(end.id))return null;
      points.push(end.point);seen.add(end.id);
      const choices=remaining.filter(e=>e.tips.some(t=>t.id===end.id));
      if(choices.length!==1)return null;
      const edge=choices[0];remaining=remaining.filter(e=>e!==edge);
      end=edge.tips.find(t=>t.id!==end.id);
    }
    if(end.id!==first.id)return null;
    const origin=points[0],a=sub(points[1],origin),length=norm(a);
    if(!Number.isFinite(length)||length<=1e-6)return null;
    const u=a.map(x=>x/length),v=cross(normal,u);
    if(Math.abs(dot(u,normal))>1e-7||Math.abs(norm(v)-1)>1e-7)return null;
    const xy=points.map(p=>{const q=sub(p,origin);return [dot(q,u),dot(q,v)];});
    if(points.some(p=>Math.abs(dot(sub(p,origin),normal))>1e-6)||xy.some(p=>p.some(x=>!Number.isFinite(x))))return null;
    const area=polygonArea(xy);
    if(!Number.isFinite(area)||Math.abs(area)<=1e-6)return null;
    if(area<0){xy.reverse();points.reverse();}
    const sides=polygonSides(xy);
    if(!sides||sides.some((side,i)=>xy.some((p,j)=>j!==i&&j!==(i+1)%xy.length&&
      dot(side.n,p)-side.c<=1e-6)))return null;
    return {points,origin,u,v,xy,area:Math.abs(area)};
  }
  function polygonArea(xy){
    return xy.reduce((sum,p,i)=>{const q=xy[(i+1)%xy.length];return sum+p[0]*q[1]-p[1]*q[0];},0)/2;
  }
  function polygonSides(xy){
    const sides=xy.map((p,i)=>{
      const d=sub(xy[(i+1)%xy.length],p),l=norm(d);
      if(!(l>1e-6)||!Number.isFinite(l))return null;
      const n=[-d[1]/l,d[0]/l];return {n,c:dot(n,p)};
    });return sides.some(x=>!x)?null:sides;
  }
  function insetPolygon(p,margin){
    const sides=polygonSides(p.xy);
    if(!sides)return null;
    const xy=sides.map((b,i)=>{
      const a=sides[(i+sides.length-1)%sides.length],det=a.n[0]*b.n[1]-a.n[1]*b.n[0];
      if(!(det>1e-9))return null;
      const ac=a.c+margin,bc=b.c+margin;
      return [(ac*b.n[1]-a.n[1]*bc)/det,(a.n[0]*bc-ac*b.n[0])/det];
    });
    if(xy.some(x=>!x||x.some(y=>!Number.isFinite(y)))||polygonArea(xy)<=1e-6||
      !polygonSides(xy)||sides.some((side,i)=>xy.some((q,j)=>j!==i&&j!==(i+1)%xy.length&&
      dot(side.n,q)-side.c-margin<=1e-6)))return null;
    return {...p,xy,area:polygonArea(xy),
      points:xy.map(([x,y])=>p.origin.map((a,i)=>a+x*p.u[i]+y*p.v[i]))};
  }
  const samePolygon=(a,b)=>!!a&&!!b&&a.points.length===b.points.length&&
    a.points.every(p=>b.points.some(q=>norm(sub(p,q))<1e-6));
  // A single complete native circular edge is the only supported round rim.
  // Split arcs, ellipses, holes and cylindrical faces are intentionally excluded.
  function circleRim(w,byKey){
    if(!w?.complete||w.edges.length!==1)return null;
    const e=byKey.get(w.edges[0]);
    if(e?.kind!=="CIRCLE"||!e.closed||!e.center||!Number.isFinite(e.radius)||e.radius<=1e-6||
      Math.abs(e.length-2*Math.PI*e.radius)>Math.max(1e-6,e.length*1e-6))return null;
    return {center:e.center,radius:e.radius};
  }
  const sameCircle=(a,b)=>!!a&&!!b&&Math.abs(a.radius-b.radius)<1e-6&&norm(sub(a.center,b.center))<1e-6;
  // Equal-radius convex rounded rectangles only. Recover shape from the
  // four native straight sides and four circular quarter arcs. Bounding
  // extents alone are insufficient: prove every edge and native junction.
  const closePoint=(a,b)=>norm(sub(a,b))<1e-6;
  const rrPoint=(r,x,y)=>r.center.map((v,i)=>v+x*r.u[i]+y*r.v[i]);
  const rrArea=r=>r.width*r.height-(4-Math.PI)*r.radius*r.radius;
  function rrSegments(r){
    const x=r.width/2,y=r.height/2,t=r.radius,k=t/Math.sqrt(2);
    const q=[[-1,-1],[1,-1],[1,1],[-1,1]];
    // A corner starts on the previous side and ends on the next.
    const corner=q.map(([sx,sy],i)=>{
      const cx=sx*(x-t),cy=sy*(y-t);
      const first=i%2===0?[sx*x,cy]:[cx,sy*y];
      const last=i%2===0?[cx,sy*y]:[sx*x,cy];
      return {a:rrPoint(r,...first),b:rrPoint(r,...last),
        mid:rrPoint(r,cx+sx*k,cy+sy*k),center:rrPoint(r,cx,cy)};
    });
    return corner.flatMap((c,i)=>[{kind:"CIRCLE",...c},
      {kind:"LINE",a:c.b,b:corner[(i+1)%4].a}]);
  }
  function roundedRectangle(w,byKey,normal){
    if(!w?.complete||w.edges.length!==8||!normal||Math.abs(norm(normal)-1)>1e-7)return null;
    const edges=w.edges.map(k=>byKey.get(k));
    if(edges.some(e=>!e||e.closed||e.tips?.length!==2||!(e.length>1e-6)))return null;
    const lines=edges.filter(e=>e.kind==="LINE"),arcs=edges.filter(e=>e.kind==="CIRCLE");
    if(lines.length!==4||arcs.length!==4)return null;
    const radius=arcs[0].radius;
    if(!Number.isFinite(radius)||radius<=1e-6||arcs.some(e=>!e.center||!Number.isFinite(e.radius)||
      Math.abs(e.radius-radius)>1e-6||Math.abs(e.length-Math.PI*radius/2)>1e-6))return null;
    const vertices=new Map();
    for(const e of edges)for(const t of e.tips){
      if(!vertices.has(t.id))vertices.set(t.id,[]);
      vertices.get(t.id).push(e);
    }
    if(vertices.size!==8||[...vertices.values()].some(a=>a.length!==2||a[0].kind===a[1].kind))return null;
    // A single connected native contour (not two separate closed loops).
    const seen=new Set([edges[0]]),todo=[edges[0]];
    while(todo.length)for(const t of todo.pop().tips)for(const e of vertices.get(t.id))
      if(!seen.has(e)){seen.add(e);todo.push(e);}
    if(seen.size!==8)return null;
    const origin=lines[0].tips[0].point,a=sub(lines[0].tips[1].point,origin),l=norm(a);
    if(l<=1e-6)return null;
    const u=a.map(x=>x/l),v=cross(normal,u);
    if(Math.abs(dot(u,normal))>1e-7||Math.abs(norm(v)-1)>1e-7)return null;
    const points=edges.flatMap(e=>e.tips.map(t=>sub(t.point,origin)));
    if(points.some(p=>Math.abs(dot(p,normal))>1e-6))return null;
    const xs=points.map(p=>dot(p,u)),ys=points.map(p=>dot(p,v));
    const minX=Math.min(...xs),maxX=Math.max(...xs),minY=Math.min(...ys),maxY=Math.max(...ys);
    const width=maxX-minX,height=maxY-minY;
    if(Math.min(width,height)<=2*radius+1e-6)return null;
    const center=origin.map((x,i)=>x+(minX+maxX)*u[i]/2+(minY+maxY)*v[i]/2);
    const r={center,width,height,u,v,radius},remaining=edges.slice();
    for(const segment of rrSegments(r)){
      const match=remaining.filter(e=>e.kind===segment.kind&&
        ((closePoint(e.tips[0].point,segment.a)&&closePoint(e.tips[1].point,segment.b))||
        (closePoint(e.tips[0].point,segment.b)&&closePoint(e.tips[1].point,segment.a)))&&
        (e.kind==="CIRCLE"?closePoint(e.center,segment.center):
          Math.abs(e.length-norm(sub(segment.b,segment.a)))<1e-6));
      if(match.length!==1)return null;
      remaining.splice(remaining.indexOf(match[0]),1);
    }
    return r;
  }
  const sameRounded=(a,b)=>!!a&&!!b&&Math.abs(a.radius-b.radius)<1e-6&&sameRectangle(a,b);
  function roundedFace(r){
    const edges=[];let wire;
    try{
      for(const s of rrSegments(r))edges.push(s.kind==="LINE"?makeLine(s.a,s.b):makeThreePointArc(s.a,s.mid,s.b));
      wire=assembleWire(edges);return makeFace(wire);
    }finally{wire?.delete();edges.forEach(e=>e.delete());}
  }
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
    const info=new Map(),vertexMap=new Map(),midpoints=new Map(),normals=new Map(),faceInfo=new Map();
    const edges=e.edgeGroups.map((g,i)=>({...g,key:i+1}));
    // Scope identities are native solid membership, never spatial bounds.
    // A shared topological entity can belong to more than one solid.
    const owners={face:new Map(),edge:new Map(),vertex:new Map()},bodies=[];
    for(const solid of iterTopo(s.wrapped,"solid")){
      const part=castAndDelete(solid);
      try{
        const key=bodies.length+1;
        bodies.push({key,id:part.hashCode,volume:Math.abs(measureVolume(part))});
        for(const kind of ["face","edge","vertex"])for(const item of iterTopo(part.wrapped,kind)){
          try{
            const id=hash(item),keys=owners[kind].get(id)??[];
            keys.push(key);owners[kind].set(id,keys);
          }finally{item.delete();}
        }
      }finally{part.delete();}
    }
    const seamFaces=new Map(),adjacentFaces=new Map(),faceEdgeNormals=new Map();
    const keyByEdge=new Map(edges.map(g=>[g.edgeId,g.key]));
    for(const edge of s.edges){
      let curve;
      try{
        const vertices=Array.from(iterTopo(edge.wrapped,"vertex"),v=>new Vertex(v));
        const ends=vertices.map(v=>{try{return {id:v.hashCode,point:v.asTuple()};}finally{v.delete();}});
        for(const v of ends)vertexMap.set(v.id,v);
        const length=edge.length;
        curve=edge.curve;
        let tips=[];
        if(ends.length===2&&!curve.isClosed){
          const readVec=v=>{try{return v.toTuple();}finally{v.delete();}};
          const start=readVec(curve.startPoint);
          const dist=e=>Math.hypot(...e.point.map((x,i)=>x-start[i]));
          if(dist(ends[1])<dist(ends[0]))ends.reverse();
          tips=ends.map((end,i)=>{
            const t=readVec(curve.tangentAt(i)),l=Math.hypot(...t);
            return {...end,dir:t.map(x=>l?x/l*(i?-1:1):0)};
          });
        }
        const mid=curve.pointAt(.5);midpoints.set(edge.hashCode,mid.toTuple());mid.delete();
        const detail={tips,length,kind:curve.curveType,closed:curve.isClosed};
        if(detail.kind==="CIRCLE")try{
          const circle=curve.wrapped.Circle();
          try{
            detail.radius=circle.Radius();
            const center=circle.Location();
            try{detail.center=[center.X(),center.Y(),center.Z()];}finally{center.delete();}
            const axis=circle.Axis();let direction;
            try{direction=axis.Direction();detail.axis=[direction.X(),direction.Y(),direction.Z()];}
            finally{direction?.delete();axis.delete();}
          }finally{circle.delete();}
        }catch{/* Preserve the ordinary edge even if analytic radius extraction fails. */}
        info.set(edge.hashCode,detail);
      }catch{ /* A degenerate CAD edge can still be shown, but cannot extend a chain. */ }
      finally{curve?.delete();edge.delete();}
    }
    for(const f of s.faces){
      try{
        // Each wire is native topology: preserve the distinction between an outside
        // perimeter and an inner hole. Never infer connectivity from display triangles.
        try{
          const detail={kind:f.geomType,area:measureArea(f),wires:[]};
          const outer=oc.BRepTools.OuterWire(f.wrapped);
          try{
            for(const wire of iterTopo(f.wrapped,"wire")){
              try{
                const keys=new Set();let complete=true;
                for(const edge of iterTopo(wire,"edge")){
                  try{const key=keyByEdge.get(hash(edge));if(key!==undefined)keys.add(key);else complete=false;}
                  finally{edge.delete();}
                }
                detail.wires.push({outer:!outer.IsNull()&&wire.IsSame(outer),edges:[...keys],complete});
              }finally{wire.delete();}
            }
          }finally{outer.delete();}
          if(detail.kind==="PLANE"){
            const n=f.normalAt();try{detail.normal=n.toTuple();}finally{n.delete();}
            // Native supporting-plane origin, not a triangle centroid or face bounds.
            const surface=f.surface;let plane,origin;
            try{plane=surface.wrapped.Plane();origin=plane.Location();detail.planeOrigin=[origin.X(),origin.Y(),origin.Z()];}
            catch{/* Preserve other face inspection when plane-origin extraction is unavailable. */}
            finally{origin?.delete();plane?.delete();surface.delete();}
          }else if(detail.kind==="CYLINDRE"){
            const surface=f.surface;let cylinder;
            try{cylinder=surface.wrapped.Cylinder();detail.radius=cylinder.Radius();}
            finally{cylinder?.delete();surface.delete();}
          }
          faceInfo.set(f.hashCode,detail);
        }catch{/* Inspection may be unavailable on singular faces; existing edge editing remains available. */}
        for(const e of iterTopo(f.wrapped,"edge")){
        let v;
        try{
          const id=hash(e);
          if(!adjacentFaces.has(id))adjacentFaces.set(id,new Set());
          adjacentFaces.get(id).add(f.hashCode);
          // Two distinct pcurves on this face identify a parametric seam,
          // unlike a closed circular rim between two actual faces.
          try{if(oc.BRep_Tool.IsClosed(e,f.wrapped)){
            if(!seamFaces.has(id))seamFaces.set(id,new Set());
            seamFaces.get(id).add(f.hashCode);
          }}catch{/* Do not infer seams merely from endpoint coincidence. */}
          const p=midpoints.get(id);if(!p)continue;
          v=f.normalAt(p);
          if(!normals.has(id))normals.set(id,[]);
          const n=v.toTuple();normals.get(id).push(n);
          if(!faceEdgeNormals.has(id))faceEdgeNormals.set(id,new Map());
          faceEdgeNormals.get(id).set(f.hashCode,n);
        }catch{/* Singular face normal: don't assume a crease. */}
        finally{v?.delete();e.delete();}
      }}finally{f.delete();}
    }
    for(const [id,n] of normals)if(n.length===2&&norm(n[0])*norm(n[1])>0)
      if(info.has(id))info.get(id).crease=Math.acos(Math.max(-1,Math.min(1,dot(n[0],n[1])/(norm(n[0])*norm(n[1])))))*180/Math.PI;
    const faceDetails=m.faceGroups.map((g,i)=>({...g,...faceInfo.get(g.faceId),key:i+1,bodyKeys:owners.face.get(g.faceId)??[]}));
    const edgeDetails=edges.map(g=>({...g,...info.get(g.edgeId),bodyKeys:owners.edge.get(g.edgeId)??[],adjacentFaceCount:adjacentFaces.get(g.edgeId)?.size??0,seam:(seamFaces.get(g.edgeId)?.size??0)>0}));
    const byKey=new Map(edgeDetails.map(e=>[e.key,e])),byFace=new Map(faceDetails.map(f=>[f.faceId,f]));
    // Label only exclusive, hole-free rectangular planar faces. The eventual
    // cut still proves that there is sufficient material below the selection.
    for(const f of faceDetails){
      const r=rectangle(f.wires?.[0],byKey,f.normal),c=circleRim(f.wires?.[0],byKey),rr=roundedRectangle(f.wires?.[0],byKey,f.normal);
      if(f.kind==="PLANE"&&f.bodyKeys.length===1&&f.wires?.length===1&&f.wires[0].outer&&r&&
        Math.abs(f.area-r.width*r.height)<=Math.max(1e-6,f.area*1e-6))f.recess=r;
      if(f.kind==="PLANE"&&f.normal&&f.bodyKeys.length===1&&f.wires?.length===1&&f.wires[0].outer&&c&&
        Math.abs(f.area-Math.PI*c.radius*c.radius)<=Math.max(1e-6,f.area*1e-6))f.circularRecess=c;
      if(f.kind==="PLANE"&&f.normal&&f.bodyKeys.length===1&&f.wires?.length===1&&f.wires[0].outer&&rr&&
        Math.abs(f.area-rrArea(rr))<=Math.max(1e-6,f.area*1e-6))f.roundedRecess=rr;
      if(f.kind==="PLANE"&&f.normal&&f.bodyKeys.length===1&&f.wires?.length===1&&f.wires[0].outer&&!r&&!c&&!rr){
        const p=convexPolygon(f.wires[0],byKey,f.normal);
        if(p&&Math.abs(f.area-p.area)<=Math.max(1e-6,f.area*1e-6))f.polygonRecess={points:p.points,area:p.area};
      }
    }
    // The flat annular shoulder inside a stepped hole is not an exterior
    // opening. At its circular outer boundary the next cylindrical/conical
    // wall has an inward radial normal. Do not reject an exterior round
    // stock rim, whose adjacent cylinder normal points outward.
    const internalShoulder=f=>{
      const w=f.wires?.find(w=>w.outer);
      if(!w?.complete||w.edges.length!==1)return false;
      const ring=byKey.get(w.edges[0]);
      if(ring?.kind!=="CIRCLE"||!ring.closed||!ring.center)return false;
      const p=midpoints.get(ring.edgeId);if(!p)return true;
      const radial=sub(p,ring.center);
      if(norm(radial)<1e-6)return true;
      const walls=[...(adjacentFaces.get(ring.edgeId)??[])].map(id=>byFace.get(id))
        .filter(g=>g&&g.faceId!==f.faceId&&["CYLINDRE","CONE"].includes(g.kind));
      return walls.some(g=>{
        const n=faceEdgeNormals.get(ring.edgeId)?.get(g.faceId);
        // Refuse an ambiguous circular shoulder if its wall normal could
        // not be measured; never guess an exterior opening.
        return !n||dot(n,radial)<-1e-6;
      });
    };
    const inner=(f,k)=>f.kind==="PLANE"&&f.normal&&!internalShoulder(f)&&f.wires?.some(w=>!w.outer&&w.complete&&w.edges.length===1&&w.edges[0]===k);
    for(const e of edgeDetails){
      if(e.kind!=="CIRCLE"||!e.closed||e.seam||!e.radius||!e.center||e.bodyKeys.length!==1||e.adjacentFaceCount!==2)continue;
      const adjacent=[...(adjacentFaces.get(e.edgeId)??[])].map(id=>byFace.get(id)).filter(Boolean),planar=adjacent.find(f=>inner(f,e.key));
      const cyl=adjacent.find(f=>f.kind==="CYLINDRE"&&Math.abs(f.radius-e.radius)<1e-6);
      if(!planar||!cyl)continue;
      // A flat-bottom blind hole ends at a same-oriented planar disk. Its
      // full outer wire, native area, topology and owner must all agree.
      // An annular shoulder on an already stepped bore is not a disk.
      const disk=(f,k,r)=>f.kind==="PLANE"&&f.normal&&f.wires?.length===1&&
        f.wires[0].outer&&f.wires[0].complete&&f.wires[0].edges.length===1&&f.wires[0].edges[0]===k&&
        Math.abs(f.area-Math.PI*r*r)<=Math.max(1e-6,Math.PI*r*r*1e-6);
      const sameOwner=x=>x.bodyKeys?.length===1&&x.bodyKeys[0]===e.bodyKeys[0];
      if(!sameOwner(planar)||!sameOwner(cyl))continue;
      const opposite=[...new Set(cyl.wires?.flatMap(w=>w.complete?w.edges:[])??[])].map(key=>byKey.get(key))
        .filter(other=>other&&other.key!==e.key&&other.kind==="CIRCLE"&&other.center&&other.closed&&!other.seam&&
          sameOwner(other)&&other.adjacentFaceCount===2&&Math.abs(other.radius-e.radius)<1e-6);
      if(opposite.length!==1)continue;
      const end=opposite[0],ends=[...(adjacentFaces.get(end.edgeId)??[])].map(id=>byFace.get(id))
        .filter(f=>f&&sameOwner(f)&&f.normal);
      const through=ends.some(f=>inner(f,end.key)&&dot(f.normal,planar.normal)<-.999999);
      const blind=ends.some(f=>disk(f,end.key,e.radius)&&dot(f.normal,planar.normal)>.999999);
      if(through===blind)continue;
      const axis=planar.normal.map(x=>-x),delta=sub(end.center,e.center),depth=dot(delta,axis);
      if(depth<=1e-6||norm(cross(delta,axis))>1e-6)continue;
      e.bore={diameter:2*e.radius,depth,axis,kind:blind?"blind":"through"};
    }
    return {positions:Float32Array.from(m.vertices),normals:Float32Array.from(m.normals),
      triangles:Uint32Array.from(m.triangles),lines:Float32Array.from(e.lines),
      bodies,
      vertices:[...vertexMap.values()].map((v,i)=>({...v,key:i+1,bodyKeys:owners.vertex.get(v.id)??[]})),
      edges:edgeDetails,
      faces:faceDetails,volume:Math.abs(measureVolume(s)),area:measureArea(s)};
  }
  function samplePart(){
    const f=makePolygon([[0,0,0],[13,0,0],[26,3,0],[33,8,0],[33,24,0],[0,24,0]]), dir=new Vector([0,0,8]);
    let body, hole;
    try{
      body=basicFaceExtrusion(f,dir);hole=makeCylinder(3,10,[22,14,-1],[0,0,1]);return body.cut(hole);
    }finally{f.delete();dir.delete();body?.delete();hole?.delete();}
  }
  function eachHistory(list,fn){
    const copy=new oc.NCollection_List_TopoDS_Shape(list);
    try{while(!copy.IsEmpty()){const item=copy.First();fn(item);copy.RemoveFirst();}}
    finally{copy.delete();list.delete();}
  }
  function bevelEdit(chosen,size,radius,angle=45,side=0){
    const builder=new oc.BRepFilletAPI_MakeChamfer(shape.wrapped);
    const sourceEdges=shape.edges,sourceFaces=shape.faces;
    let bevel;
    try{
      for(const edge of sourceEdges)if(chosen.has(edge.hashCode)&&builder.Contour(edge.wrapped)===0){
        if(angle===45)builder.Add(size,edge.wrapped);
        else{
          const supports=sourceFaces.filter(f=>{
            let has=false;for(const e of iterTopo(f.wrapped,"edge")){try{if(e.IsSame(edge.wrapped))has=true;}finally{e.delete();}}
            return has;
          });
          if(supports.length!==2)throw Error("An angled chamfer needs two adjacent CAD faces.");
          builder.AddDA(size,angle*Math.PI/180,edge.wrapped,supports[side].wrapped);
        }
      }
      builder.Build();if(!builder.IsDone())throw Error("The bevel could not be built.");
      bevel=castAndDelete(builder.Shape());validate(bevel);
      if(!radius){const s=bevel;bevel=null;return s;}
      const support=new Set(), shoulders=new Set();
      const collect=(f,target)=>{for(const e of iterTopo(f,"edge")){try{target.add(hash(e));}finally{e.delete();}}};
      for(const f of sourceFaces){
        let adjacent=false;
        for(const e of iterTopo(f.wrapped,"edge")){try{if(builder.Contour(e)>0)adjacent=true;}finally{e.delete();}}
        if(adjacent)eachHistory(builder.Modified(f.wrapped),part=>collect(part,support));
      }
      for(const edge of sourceEdges)if(builder.Contour(edge.wrapped)>0)
        eachHistory(builder.Generated(edge.wrapped),face=>collect(face,shoulders));
      for(const id of shoulders)if(!support.has(id))shoulders.delete(id);
      if(!shoulders.size)throw Error("Could not identify the new bevel shoulders.");
      return bevel.fillet(e=>shoulders.has(e.hashCode)?radius:null);
    }finally{
      sourceEdges.forEach(e=>e.delete());sourceFaces.forEach(f=>f.delete());bevel?.delete();builder.delete();
    }
  }
  function select(s,m){
    shape=s;committedVolume=m.volume;m.revision=++revision;ids=new Map(m.edges.map(g=>[g.key,g.edgeId]));verts=new Map(m.vertices.map(v=>[v.key,v]));faceInfoByKey=new Map(m.faces.map(f=>[f.key,f]));
    edgeInfo=new Map(m.edges.map(e=>[e.edgeId,e]));boreInfo=new Map(m.edges.filter(e=>e.bore).map(e=>[e.key,e]));recessInfo=new Map(m.faces.filter(f=>f.recess||f.circularRecess||f.roundedRecess||f.polygonRecess).map(f=>[f.key,f]));bodies=m.bodies;return{model:m};
  }
  function vertexEdit(keys,d){
    const corners=keys.map(k=>verts.get(k)).filter(Boolean);
    if(!corners.length)throw Error("Select at least one CAD corner.");
    const incident=corners.map(v=>[...edgeInfo.values()].filter(e=>e.tips?.some(t=>t.id===v.id)));
    if(d.mode==="fillet"||d.mode==="chamfillet"){
      const picked=new Set(incident.flat().map(e=>e.edgeId));
      return d.mode==="chamfillet"?bevelEdit(picked,d.size,d.radius,d.angle,d.side):shape.fillet(e=>picked.has(e.hashCode)?d.size:null);
    }
    const planes=[];
    let result;
    try{
      for(const [i,{point:v}] of corners.entries()){
        const edges=incident[i];
        if(edges.length!==3||edges.some(e=>e.kind!=="LINE"||e.length<=d.size*1.01))
          throw Error("Vertex cuts need three straight incident edges longer than the setback.");
        const [a,b,c]=edges.map(e=>e.tips.find(t=>t.id===corners[i].id).dir.map((x,j)=>v[j]+x*d.size));
        const n=cross(sub(b,a),sub(c,a)), len=norm(n);
        if(len<d.size*d.size*1e-7||Math.abs(dot(n,sub(v,a)))<len*d.size*1e-6)
          throw Error("This corner does not define a solid cut.");
        const inside=dot(n,sub(v,a))>0,pts=inside?[a,c,b]:[a,b,c];
        const center=a.map((x,j)=>(x+b[j]+c[j])/3), apex=v.map((x,j)=>x+(x-center[j])*.5);
        const [x,y,z]=pts;
        const faces=[makePolygon([x,y,z]),makePolygon([x,apex,y]),makePolygon([y,apex,z]),makePolygon([z,apex,x])];
        let cutter,next;
        try{
          cutter=makeSolid(faces);validate(cutter);
          const from=result??shape;
          next=from.cut(cutter);
          if(Math.abs(measureVolume(from))-Math.abs(measureVolume(next))<d.size**3*1e-6){next.delete();throw Error("No corner material was removed.");}
        }finally{faces.forEach(f=>f.delete());cutter?.delete();}
        result?.delete();result=next;planes.push({a,n:n.map(e=>e/len)});
      }
      if(d.mode==="chamfer")return result;
      const rims=new Set(), eps=Math.max(1e-7,d.size*1e-6);
      for(const face of result.faces){
        const edges=face.edges;
        try{
          const samples=edges.flatMap(e=>{
            const curve=e.curve;
            try{return [0,.5,1].map(t=>{const p=curve.pointAt(t);try{return p.toTuple();}finally{p.delete();}});}
            finally{curve.delete();}
          });
          if(samples.length&&planes.some(({a,n})=>samples.every(p=>Math.abs(dot(n,sub(p,a)))<eps)))
            for(const edge of edges)rims.add(edge.hashCode);
        }finally{edges.forEach(e=>e.delete());face.delete();}
      }
      if(!rims.size)throw Error("The new corner rim could not be identified.");
      const rounded=result.fillet(e=>rims.has(e.hashCode)?d.radius:null);
      result.delete();return rounded;
    }catch(e){result?.delete();throw e;}
  }
  function assertUntouchedBodies(candidate,scope,keepCount=false){
    const before=[...iterTopo(shape.wrapped,"solid")],after=[...iterTopo(candidate.wrapped,"solid")];
    try{
      if(keepCount&&before.length!==after.length)throw Error("Finish changes body connectivity.");
      for(const old of before)if(hash(old)!==scope.id&&!after.some(x=>old.IsSame(x)))
        throw Error("The candidate would change an unselected body; select globally to review it.");
    }finally{before.forEach(x=>x.delete());after.forEach(x=>x.delete());}
  }
  // One compatible bolt-pattern operation is one native transaction, not a
  // series of committed repairs. All plans reference the original revision.
  function borePlan(d,e){
    const r=e.radius,axis=e.bore.axis,c=e.center;
    if(d.mode==="shallow"){
      if(e.bore.kind!=="blind")throw Error("Shallowing requires a straight flat-bottom blind bore, not a through-hole.");
      const depth=d.size;
      if(!Number.isFinite(depth)||depth<=1e-6||depth>=e.bore.depth-1e-6)throw Error("Final depth must be positive and smaller than the original blind bore depth.");
      const expected=Math.PI*r*r*(e.bore.depth-depth);
      if(!Number.isFinite(expected)||expected<=0)throw Error("Filled bore volume must be finite and positive.");
      return {r,R:r,axis,c,depth,cylindricalDepth:0,expected,boreDepth:e.bore.depth,kind:"blind"};
    }
    if(d.mode==="deepen"){
      if(e.bore.kind!=="blind")throw Error("Deepening requires a straight flat-bottom blind bore, not a through-hole.");
      const depth=d.size;
      if(!Number.isFinite(depth)||depth<=e.bore.depth+1e-6)throw Error("Final depth must exceed the original blind bore depth.");
      const expected=Math.PI*r*r*(depth-e.bore.depth);
      if(!Number.isFinite(expected)||expected<=0)throw Error("Deepened bore volume must be finite and positive.");
      return {r,R:r,axis,c,depth,cylindricalDepth:0,expected,boreDepth:e.bore.depth,kind:"blind"};
    }
    const R=d.size/2;
    if(d.mode==="reduce"){
      if(!(R>1e-6&&R<r-1e-6))throw Error("Final bore diameter must be positive and smaller than the original diameter.");
      const depth=e.bore.depth,expected=Math.PI*depth*(r*r-R*R);
      if(!Number.isFinite(expected)||expected<=0)throw Error("Added bore volume must be finite and positive.");
      return {r,R,axis,c,depth,cylindricalDepth:0,expected,boreDepth:depth,kind:e.bore.kind};
    }
    if(!(R>r+1e-6))throw Error("Outside diameter must exceed the original bore diameter.");
    if(d.mode==="ream"){
      const depth=e.bore.depth,expected=Math.PI*depth*(R*R-r*r);
      if(!Number.isFinite(expected)||expected<=0)throw Error("Reamed bore volume must be finite and positive.");
      return {r,R,axis,c,depth,cylindricalDepth:0,expected,boreDepth:depth,kind:e.bore.kind};
    }
    const angle=d.angle??90;
    if(d.mode!=="counterbore"&&(!Number.isFinite(angle)||angle<=0||angle>=180))throw Error("Included countersink angle must be between 0° and 180°.");
    const cylindricalDepth=d.mode==="counterseat"?d.depth:0;
    if(d.mode==="counterseat"&&(!Number.isFinite(cylindricalDepth)||cylindricalDepth<=1e-6))throw Error("Straight recess depth must be positive.");
    const coneDepth=d.mode==="counterbore"?0:(R-r)/Math.tan(angle*Math.PI/360);
    if(d.mode!=="counterbore"&&(!Number.isFinite(coneDepth)||coneDepth<=1e-6))throw Error("Conical depth must be positive.");
    const depth=d.mode==="counterbore"?d.depth:cylindricalDepth+coneDepth;
    if(!Number.isFinite(depth)||depth<=1e-6||depth>=e.bore.depth-1e-6)throw Error("Finish depth must be positive and leave the original bore below it.");
    const expected=Math.PI*((d.mode==="counterbore"?depth:cylindricalDepth)*(R*R-r*r)
        +coneDepth*((R*R+R*r+r*r)/3-r*r));
    if(!Number.isFinite(expected)||expected<=0)throw Error("Bore finish volume must be finite and positive.");
    return {r,R,axis,c,cylindricalDepth,depth,expected,boreDepth:e.bore.depth};
  }
  function verifyBorePlan(m,d,plan){
    const {r,R,axis,c,depth,cylindricalDepth}=plan;
    const circle=(x,radius,h)=>x.kind==="CIRCLE"&&Math.abs(x.radius-radius)<1e-6&&x.center&&norm(sub(x.center,c.map((v,i)=>v+h*axis[i])))<1e-6;
    if(!m.edges.some(x=>x.closed&&circle(x,R,0)))throw Error("Requested analytic lip could not be verified.");
    if(["ream","deepen","reduce","shallow"].includes(d.mode)){
      const lip=m.edges.find(x=>x.closed&&circle(x,R,0)&&x.bore?.kind===plan.kind&&Math.abs(x.bore.depth-depth)<1e-6);
      if(!lip||!m.edges.some(x=>x.closed&&circle(x,R,depth)))throw Error(d.mode==="shallow"?"Requested shallower cylindrical bore and flat blind floor could not be verified.":d.mode==="deepen"?"Requested deeper cylindrical bore and flat blind floor could not be verified.":d.mode==="reduce"?"Requested straight reduced bore and original termination could not be verified.":"Requested straight enlarged bore and original termination could not be verified.");
    }
    if(d.mode==="counterseat"){
      // OCCT may split the lower circle at the independent cone/cylinder seams.
      // Require a shared full circle or a topologically closed set of native arcs.
      const contains=(f,k)=>f.wires?.some(w=>w.complete&&w.edges.includes(k));
      const sharedRing=(a,b,radius,h)=>{
        const arcs=m.edges.filter(x=>circle(x,radius,h)&&contains(a,x.key)&&contains(b,x.key));
        if(Math.abs(arcs.reduce((sum,x)=>sum+x.length,0)-2*Math.PI*radius)>1e-6)return false;
        if(arcs.length===1)return arcs[0].closed;
        const ends=new Map();
        for(const arc of arcs){
          if(arc.closed||arc.tips.length!==2)return false;
          for(const t of arc.tips)ends.set(t.id,(ends.get(t.id)??0)+1);
        }
        return [...ends.values()].every(n=>n===2);
      };
      const cylinders=m.faces.filter(f=>f.kind==="CYLINDRE");
      if(!m.faces.some(f=>f.kind==="CONE"
        &&cylinders.some(g=>Math.abs(g.radius-R)<1e-6&&sharedRing(f,g,R,cylindricalDepth))
        &&cylinders.some(g=>Math.abs(g.radius-r)<1e-6&&sharedRing(f,g,r,depth))))
        throw Error("Requested cylindrical recess and conical seat could not be verified.");
    }
  }
  function flatBoreRoot(s,count){
    const T=oc.TopAbs_ShapeEnum,type=s.wrapped.ShapeType();
    if(type===T.TopAbs_SOLID)return count===1;
    if(type!==T.TopAbs_COMPOUND||s.wrapped.NbChildren()!==count)return false;
    const groups=[...iterTopo(s.wrapped,"compound")],connected=[...iterTopo(s.wrapped,"solidCompound")];
    try{return !connected.length&&groups.every(g=>g.IsSame(s.wrapped));}
    finally{groups.forEach(g=>g.delete());connected.forEach(c=>c.delete());}
  }
  function nonDestructiveBoreBoolean(stock,cutter,scope,add=false){
    let args,tools,cut,raw,unify,clean,builder,compound;
    const old=[],parts=[];
    try{
      args=new oc.NCollection_List_TopoDS_Shape();args.Append(stock.wrapped);
      tools=new oc.NCollection_List_TopoDS_Shape();tools.Append(cutter.wrapped);
      cut=add?new oc.BRepAlgoAPI_Fuse():new oc.BRepAlgoAPI_Cut();cut.SetArguments(args);cut.SetTools(tools);
      cut.SetNonDestructive(true);cut.SetToFillHistory(false);cut.Build();
      if(!cut.IsDone()||cut.HasErrors())throw Error(add?"Native bore fill fuse failed.":"Native blind bore cut failed.");
      raw=castAndDelete(cut.Shape());validate(raw);assertUntouchedBodies(raw,scope,true);
      // Global same-domain normalization can rewrite an entirely unrelated
      // imported solid. Identify the one changed solid by retained native
      // identity; simplify only that solid, then retain the exact others.
      old.push(...iterTopo(shape.wrapped,"solid"));
      parts.push(...iterTopo(raw.wrapped,"solid"));
      const untouched=old.filter(s=>hash(s)!==scope.id);
      const changed=parts.filter(s=>!untouched.some(p=>p.IsSame(s)));
      if(changed.length!==1)throw Error("Edited bore body identity is ambiguous.");
      const T=oc.TopAbs_ShapeEnum,isSolid=raw.wrapped.ShapeType()===T.TopAbs_SOLID;
      if(!flatBoreRoot(raw,parts.length))throw Error("Bore editing supports one solid or a flat compound of solids, not nested or connected assemblies.");
      unify=new oc.ShapeUpgrade_UnifySameDomain(changed[0],true,true,false);
      unify.SetSafeInputMode(true);unify.Build();clean=unify.Shape();
      if(clean.IsNull()||clean.ShapeType()!==T.TopAbs_SOLID)throw Error("Edited bore solid normalization failed.");
      if(isSolid){const result=clean;clean=null;return castAndDelete(result);}
      builder=new oc.TopoDS_Builder();compound=new oc.TopoDS_Compound();builder.MakeCompound(compound);
      for(const part of parts)builder.Add(compound,part===changed[0]?clean:part);
      const result=compound;compound=null;return castAndDelete(result);
    }finally{
      compound?.delete();builder?.delete();clean?.delete();unify?.delete();
      for(const collection of [parts,old])collection.forEach(p=>p.delete());
      raw?.delete();cut?.delete();tools?.delete();args?.delete();
    }
  }
  function boreEdit(d){
    if((d.target!==undefined&&d.target!=="edge")||!d.edges.length||d.edges.length>16||new Set(d.edges).size!==d.edges.length)
      throw Error("Select 1–16 distinct straight bore opening rim edges.");
    if(d.revision!==revision)throw Error("Bore selection must match the committed solid revision.");
    const openings=d.edges.map(k=>boreInfo.get(k));
    if(openings.some(e=>!e))throw Error("Choose a circular inner rim of a straight through-bore or flat-bottom blind hole, not a boss, floor, seam or irregular hole.");
    const scope=bodies.find(b=>b.key===openings[0].bodyKeys[0]);
    if(!scope||openings.some(e=>e.bodyKeys.length!==1||e.bodyKeys[0]!==scope.key))
      throw Error("All selected bore openings must belong exclusively to one body.");
    if(d.bodyKey!==undefined&&d.bodyKey!==scope.key)throw Error("Bore is outside the chosen body scope.");
    if(openings.some(e=>Math.abs(e.radius-openings[0].radius)>1e-6))
      throw Error("Batch bore openings must have the same original diameter.");
    if(["deepen","reduce","shallow"].includes(d.mode)&&(!flatBoreRoot(shape,bodies.length)||bodies.filter(b=>b.id===scope.id).length!==1))
      throw Error("Bore editing supports one solid or a flat compound with unambiguous solid identities, not nested or connected assemblies.");
    const plans=openings.map(e=>borePlan(d,e));
    // Opposite ends of the same straight through-hole are intentionally not
    // a batch pattern. Select one end per bore, so an original shaft remains.
    for(let i=0;i<plans.length;i++)for(let j=i+1;j<plans.length;j++){
      const a=plans[i],b=plans[j],delta=sub(b.c,a.c);
      if(dot(a.axis,b.axis)<-1+1e-8&&norm(cross(delta,a.axis))<1e-6
        &&Math.abs(dot(delta,a.axis)-a.boreDepth)<1e-6&&Math.abs(a.boreDepth-b.boreDepth)<1e-6)
        throw Error("Choose only one opening per original bore.");
    }
    let stock=shape;
    try{
      // Use sequential native booleans on an isolated candidate, never on
      // the committed shape. Per-step volume catches unintended overlap,
      // interference or exterior wall breaches even in late members.
      for(const {r,R,axis,c,depth,cylindricalDepth,expected,boreDepth} of plans){
        const point=(h,rr,side)=>c.map((x,i)=>x+h*axis[i]+rr*side[i]);
        let cutter,candidate,profile,outer,inner;
        try{
          if(d.mode==="reduce"){
            // A native annulus occupies exactly the formerly empty cavity
            // between the two analytic diameters. No bounding-box patch or
            // tolerance inflation: fuse one body, prove added volume and rim.
            outer=makeCylinder(r,depth,c,axis);
            inner=makeCylinder(R,depth,c,axis);
            cutter=outer.cut(inner);validate(cutter);
          }else if(d.mode==="shallow"){
            // Occupy only the exact formerly empty blind-bore floor interval.
            // A native fuse must retain the original body count, unrelated
            // bodies and the requested remaining analytic circular blind shaft.
            cutter=makeCylinder(r,boreDepth-depth,c.map((v,i)=>v+depth*axis[i]),axis);
          }else if(["counterbore","ream","deepen"].includes(d.mode))cutter=makeCylinder(R,depth,c,axis);
          else{
            const ref=Math.abs(axis[0])<.9?[1,0,0]:[0,1,0],crossed=cross(axis,ref),side=crossed.map(x=>x/norm(crossed));
            profile=makePolygon([point(0,0,side),point(0,R,side),
                ...(d.mode==="counterseat"?[point(cylindricalDepth,R,side)]:[]),
                point(depth,r,side),point(depth,0,side)]);
            cutter=revolution(profile,c,axis,360);
          }
          candidate=["deepen","reduce","shallow"].includes(d.mode)?nonDestructiveBoreBoolean(stock,cutter,scope,["reduce","shallow"].includes(d.mode)):stock.cut(cutter);
          validate(candidate);assertUntouchedBodies(candidate,scope,true);
          const delta=Math.abs(measureVolume(candidate))-Math.abs(measureVolume(stock)),changed=["reduce","shallow"].includes(d.mode)?delta:-delta;
          if(!Number.isFinite(changed)||Math.abs(changed-expected)>Math.max(1e-6,expected*1e-5))
            throw Error(["reduce","shallow"].includes(d.mode)?"Bore fill intersects existing material, another body or prior fill.":"Finish intersects another void or exterior wall, or a previously selected finish.");
          if(stock!==shape)stock.delete();
          stock=candidate;candidate=null;
        }finally{profile?.delete();cutter?.delete();candidate?.delete();outer?.delete();inner?.delete();}
      }
      const m=read(stock);
      if(m.bodies.length!==bodies.length)throw Error("Finish changes body connectivity.");
      for(const plan of plans)verifyBorePlan(m,d,plan);
      const result=stock;stock=shape;return {s:result,m,depth:["ream","reduce"].includes(d.mode)&&!plans.every(p=>Math.abs(p.depth-plans[0].depth)<1e-6)?undefined:plans[0].depth};
    }finally{if(stock!==shape)stock.delete();}
  }
  function drillEdit(d){
    if(d.target!=="face"||d.edges.length!==1||d.revision!==revision)
      throw Error("Select one current native planar face for a centered bore.");
    const f=recessInfo.get(d.edges[0]),r=f?.recess,c=f?.circularRecess,rr=f?.roundedRecess;
    if(!f||(!r&&!c&&!rr)||f.bodyKeys.length!==1)
      throw Error("Choose a hole-free rectangular, circular or equal-radius rounded-rectangle face.");
    const scope=bodies.find(b=>b.key===f.bodyKeys[0]);
    if(!scope||(d.bodyKey!==undefined&&d.bodyKey!==scope.key)||!flatBoreRoot(shape,bodies.length)||bodies.filter(b=>b.id===scope.id).length!==1)
      throw Error("Drilling requires an exclusive native face in one solid or a flat compound.");
    const placedBlind=d.mode==="placeddrill",placed=placedBlind||d.mode==="placedthroughdrill",radius=d.size/2,axis=f.normal.map(x=>-x);
    let center=(r??c??rr).center;
    if(placed){
      if(!r)throw Error("Choose one exclusive hole-free rectangular planar face for a placed circular opening.");
      const frame=rectanglePocketFrame(r,f.normal),u=d.offsetU,v=d.offsetV;
      if(![radius,u,v].every(Number.isFinite)||radius<=1e-6||Math.abs(u)+radius>=frame.width/2-1e-6||Math.abs(v)+radius>=frame.height/2-1e-6)
        throw Error("Bore diameter and signed offsets must leave a positive face border on every side.");
      if(placedBlind&&d.pocketHeight!==undefined)throw Error("Placed circular pocket uses diameter, not rectangle height.");
      if(!placedBlind&&(d.depth!==undefined||d.pocketHeight!==undefined))throw Error("Placed through bore derives native thickness; supply diameter and signed offsets only.");
      center=frame.center.map((x,i)=>x+u*frame.u[i]+v*frame.v[i]);
    }
    const through=d.mode==="throughdrill"||d.mode==="placedthroughdrill";
    let depth=d.depth;
    if(through){
      // Derive the thickness from an actual native center-line common, not
      // the display mesh or bounding box. Do not span a hidden air interval.
      const material=thickness({revision,origin:center,direction:axis}).parts.find(x=>x.bodyKey===scope.key);
      const interval=material?.intervals?.[0];
      if(material?.intervals.length!==1||!interval||Math.abs(interval.start)>1e-6||interval.end<=1e-6)
        throw Error("Through bore requires one uninterrupted native material interval from the selected face.");
      depth=interval.end;
    }
    const limit=c?c.radius:Math.min((r??rr).width,(r??rr).height)/2;
    if(!Number.isFinite(radius)||radius<=1e-6||radius>=limit-1e-6||!Number.isFinite(depth)||depth<=1e-6)
      throw Error("Bore diameter must leave a positive face border, and depth must be positive.");
    let cutter,candidate,args,tools,containment,remainder,floorGuard;
    try{
      cutter=makeCylinder(radius,depth,center,axis);validate(cutter);
      if(placedBlind){
        // Prove positive native material across the entire intended flat
        // floor: the containment witness extends 0.0001 mm below the
        // requested cut. The actual cutter remains at the exact user depth.
        const guardDepth=depth+.0001;
        if(!Number.isFinite(guardDepth)||guardDepth-depth<.00005)throw Error("Native floor margin cannot be represented at this depth.");
        floorGuard=makeCylinder(radius,guardDepth,center,axis);validate(floorGuard);
      }
      if(through||placedBlind){
        // A drill ending against, or touching, another solid is not an
        // isolated open passage. Require native clearance even at zero volume.
        const solids=[...iterTopo(shape.wrapped,"solid")];
        try{
          if(placed){
            const owners=solids.filter(other=>hash(other)===scope.id);
            if(owners.length!==1)throw Error("Selected native solid identity is ambiguous.");
            args=new oc.NCollection_List_TopoDS_Shape();args.Append((floorGuard??cutter).wrapped);
            tools=new oc.NCollection_List_TopoDS_Shape();tools.Append(owners[0]);
            containment=new oc.BRepAlgoAPI_Cut();containment.SetArguments(args);containment.SetTools(tools);
            containment.SetNonDestructive(true);containment.SetToFillHistory(false);containment.Build();
            if(!containment.IsDone()||containment.HasErrors())throw Error("Native circular opening containment could not be verified.");
            remainder=containment.Shape();
            if(remainder.IsNull())throw Error("Native circular opening containment returned no topology.");
            const leftover=[...iterTopo(remainder,"solid")];
            try{if(leftover.length)throw Error(placedBlind?"Pocket cylinder or native floor margin intersects a void or outside wall.":"Opening cylinder intersects a void or outside wall.");}
            finally{leftover.forEach(x=>x.delete());}
          }
          for(const other of solids)if(hash(other)!==scope.id){
            const dist=new oc.BRepExtrema_DistShapeShape();
            try{
              dist.LoadS1(cutter.wrapped);dist.LoadS2(other);
              if(!dist.Perform()||!dist.IsDone()||dist.NbSolution()<1||!Number.isFinite(dist.Value())||dist.Value()<=1e-6)
                throw Error((placedBlind?"Placed blind pocket":"Through bore")+" touches another body or its native clearance is unverified.");
            }finally{dist.delete();}
          }
        }finally{solids.forEach(x=>x.delete());}
      }
      candidate=nonDestructiveBoreBoolean(shape,cutter,scope);validate(candidate);assertUntouchedBodies(candidate,scope,true);
      const m=read(candidate),expected=Math.PI*radius*radius*depth;
      if(m.bodies.length!==bodies.length||Math.abs(committedVolume-m.volume-expected)>Math.max(1e-6,expected*1e-5))
        throw Error("Drill intersects a void, another body or exterior wall.");
      const lip=m.edges.find(e=>e.kind==="CIRCLE"&&e.closed&&e.center&&Math.abs(e.radius-radius)<1e-6&&
        norm(sub(e.center,center))<1e-6&&e.bore?.kind===(through?"through":"blind")&&Math.abs(e.bore.depth-depth)<1e-6&&dot(e.bore.axis,axis)>.999999);
      if(!lip)throw Error(through?"Requested straight through bore and opposite planar exit could not be verified.":"Requested native flat-bottom blind bore could not be verified; avoid breakthrough.");
      if(placedBlind){
        const bottom=center.map((v,i)=>v+depth*axis[i]);
        const floors=m.faces.filter(g=>g.circularRecess&&g.normal&&dot(g.normal,f.normal)>.999999&&
          g.bodyKeys.length===1&&g.bodyKeys[0]===lip.bodyKeys[0]&&
          Math.abs(g.circularRecess.radius-radius)<1e-6&&norm(sub(g.circularRecess.center,bottom))<1e-6&&
          Math.abs(g.area-Math.PI*radius*radius)<=Math.max(1e-6,Math.PI*radius*radius*1e-6));
        if(floors.length!==1)throw Error("Complete native flat circular pocket floor could not be verified.");
      }
      if(through){
        const exit=center.map((v,i)=>v+depth*axis[i]);
        if(!m.edges.some(e=>e.kind==="CIRCLE"&&e.closed&&e.center&&Math.abs(e.radius-radius)<1e-6&&
            norm(sub(e.center,exit))<1e-6&&e.bore?.kind==="through"&&Math.abs(e.bore.depth-depth)<1e-6&&
            e.bodyKeys.length===1&&e.bodyKeys[0]===lip.bodyKeys[0]&&dot(e.bore.axis,axis)<-.999999))
          throw Error("Opposite native through bore rim could not be verified.");
      }
      const result=candidate;candidate=null;return {s:result,m,depth};
    }finally{remainder?.delete();containment?.delete();tools?.delete();args?.delete();floorGuard?.delete();cutter?.delete();candidate?.delete();}
  }
  // Precisely placed rectangular through opening in one native solid.
  // The offset center supplies an uninterrupted normal thickness, and the
  // whole prism must be contained in the original selected solid. Both
  // complete opposed rims and all four unbroken native walls must survive.
  function rectThroughEdit(d){
    if(d.target!=="face"||!Array.isArray(d.edges)||d.edges.length!==1||d.revision!==revision)
      throw Error("Select one current native rectangular planar face for a through opening.");
    const f=recessInfo.get(d.edges[0]),r=f?.recess;
    if(!r||f.bodyKeys.length!==1)throw Error("Choose one exclusive hole-free rectangular planar face.");
    const scope=bodies.find(b=>b.key===f.bodyKeys[0]);
    if(!scope||(d.bodyKey!==undefined&&d.bodyKey!==scope.key)||!flatBoreRoot(shape,bodies.length)||bodies.filter(b=>b.id===scope.id).length!==1)
      throw Error("Through rectangle requires an exclusive native face in one solid or a flat compound.");
    const frame=rectanglePocketFrame(r,f.normal),w=d.size,h=d.pocketHeight,u=d.offsetU,v=d.offsetV;
    if(![w,h,u,v].every(Number.isFinite)||w<=1e-6||h<=1e-6||Math.abs(u)+w/2>=frame.width/2-1e-6||Math.abs(v)+h/2>=frame.height/2-1e-6)
      throw Error("Opening width, height and signed offsets must leave a positive face border on every side.");
    if(d.depth!==undefined)throw Error("Through rectangle derives native thickness; do not supply a blind depth.");
    const center=frame.center.map((x,i)=>x+u*frame.u[i]+v*frame.v[i]),axis=f.normal.map(x=>-x),
      inset={...frame,width:w,height:h,center};
    const material=thickness({revision,origin:center,direction:axis}).parts.find(x=>x.bodyKey===scope.key);
    const interval=material?.intervals?.[0];
    if(material?.intervals.length!==1||!interval||Math.abs(interval.start)>1e-6||interval.end<=1e-6)
      throw Error("Through rectangle requires one uninterrupted native material interval from the selected face.");
    const depth=interval.end,exit={...inset,center:center.map((x,i)=>x+axis[i]*depth)},expected=w*h*depth;
    if(!Number.isFinite(expected)||expected<=0)throw Error("Opening volume must be finite and positive.");
    let profile,dir,cutter,candidate,args,tools,containment,remainder;
    const originals=[...iterTopo(shape.wrapped,"solid")];
    try{
      const owners=originals.filter(other=>hash(other)===scope.id);
      if(owners.length!==1)throw Error("Selected native solid identity is ambiguous.");
      profile=makePolygon(corners(inset));dir=new Vector(axis.map(x=>depth*x));
      cutter=basicFaceExtrusion(profile,dir);validate(cutter);
      for(const other of originals)if(other!==owners[0]){
        const dist=new oc.BRepExtrema_DistShapeShape();
        try{
          dist.LoadS1(cutter.wrapped);dist.LoadS2(other);
          if(!dist.Perform()||!dist.IsDone()||dist.NbSolution()<1||!Number.isFinite(dist.Value())||dist.Value()<=1e-6)
            throw Error("Through rectangle touches another body or its native clearance is unverified.");
        }finally{dist.delete();}
      }
      // A single center line alone cannot exclude an off-axis void or
      // taper. A non-destructive native cutter-minus-original must leave
      // no solid at all, in addition to the removed-volume check below.
      args=new oc.NCollection_List_TopoDS_Shape();args.Append(cutter.wrapped);
      tools=new oc.NCollection_List_TopoDS_Shape();tools.Append(owners[0]);
      containment=new oc.BRepAlgoAPI_Cut();containment.SetArguments(args);containment.SetTools(tools);
      containment.SetNonDestructive(true);containment.SetToFillHistory(false);containment.Build();
      if(!containment.IsDone()||containment.HasErrors())throw Error("Native opening containment could not be verified.");
      remainder=containment.Shape();
      if(remainder.IsNull())throw Error("Native opening containment returned no topology.");
      const leftover=[...iterTopo(remainder,"solid")];
      try{if(leftover.length)throw Error("Opening prism intersects a void or outside wall.");}
      finally{leftover.forEach(x=>x.delete());}
      candidate=nonDestructiveBoreBoolean(shape,cutter,scope);validate(candidate);assertUntouchedBodies(candidate,scope,true);
      const m=read(candidate);
      if(m.bodies.length!==bodies.length||Math.abs(committedVolume-m.volume-expected)>Math.max(1e-6,expected*1e-5))
        throw Error("Opening intersects a void or outside wall, or changes body connectivity.");
      const byKey=new Map(m.edges.map(e=>[e.key,e])),rimMatches=(g,value)=>
        g.wires?.some(w=>!w.outer&&sameRectangle(rectangle(w,byKey,g.normal),value));
      const entries=m.faces.filter(g=>g.normal&&dot(g.normal,f.normal)>.999999&&g.bodyKeys.length===1&&g.wires?.length===2&&
        g.wires.some(w=>w.outer&&sameRectangle(rectangle(w,byKey,g.normal),r))&&rimMatches(g,inset));
      if(entries.length!==1)throw Error("Complete retained native entry rectangle could not be verified.");
      const onBody=g=>g.bodyKeys.length===1&&g.bodyKeys[0]===entries[0].bodyKeys[0];
      const exits=m.faces.filter(g=>g.normal&&dot(g.normal,axis)>.999999&&onBody(g)&&rimMatches(g,exit));
      if(exits.length!==1)throw Error("A complete opposite planar exit rectangle could not be verified.");
      for(const [across,along,half,span] of [[inset.u,inset.v,w/2,h],[inset.v,inset.u,h/2,w]])for(const sign of [-1,1]){
        const wall={center:center.map((x,i)=>x+axis[i]*depth/2+sign*across[i]*half),width:span,height:depth,u:along,v:axis};
        const matches=m.faces.filter(g=>g.normal&&dot(g.normal,across)*sign<-.999999&&onBody(g)&&sameRectangle(g.recess,wall));
        if(matches.length!==1)throw Error("Four complete native through-opening walls could not be verified.");
      }
      const result=candidate;candidate=null;return {s:result,m,depth};
    }finally{remainder?.delete();containment?.delete();tools?.delete();args?.delete();originals.forEach(x=>x.delete());profile?.delete();dir?.delete();cutter?.delete();candidate?.delete();}
  }
  // Native added inset pad: keep the retained flat border, and prove the
  // offset top profile and exact volume on the original solid. This is
  // not a mesh extrusion or an approximate face offset.
  function padEdit(d){
    if(d.target!=="face"||d.edges.length!==1||d.revision!==revision)
      throw Error("Select one current native planar face for an inset raised pad.");
    const f=recessInfo.get(d.edges[0]),r=f?.recess,c=f?.circularRecess;
    if(!f||(!r&&!c)||f.bodyKeys.length!==1)
      throw Error("Choose a hole-free rectangular or circular planar face for a raised pad.");
    const scope=bodies.find(b=>b.key===f.bodyKeys[0]);
    if(!scope||(d.bodyKey!==undefined&&d.bodyKey!==scope.key)||!flatBoreRoot(shape,bodies.length)||bodies.filter(b=>b.id===scope.id).length!==1)
      throw Error("Raised pad requires an exclusive native face in one solid or an unambiguous flat compound.");
    const margin=d.size,height=d.depth,limit=c?c.radius:Math.min(r.width,r.height)/2;
    if(!Number.isFinite(margin)||margin<=1e-6||margin>=limit-1e-6||!Number.isFinite(height)||height<=1e-6)
      throw Error("Retained border must leave a positive pad, and height must be positive.");
    const inset=c?{center:c.center,radius:c.radius-margin}:{...r,width:r.width-2*margin,height:r.height-2*margin};
    const top={...inset,center:inset.center.map((x,i)=>x+height*f.normal[i])};
    const expected=(c?Math.PI*inset.radius**2:inset.width*inset.height)*height;
    if(!Number.isFinite(expected)||expected<=0)throw Error("Pad volume must be finite and positive.");
    let profile,dir,pad,candidate;
    try{
      if(c)pad=makeCylinder(inset.radius,height,c.center,f.normal);
      else{profile=makePolygon(corners(inset));dir=new Vector(f.normal.map(x=>height*x));pad=basicFaceExtrusion(profile,dir);}
      validate(pad);
      // Even point/edge contact with another body is not a clearance.
      // Resolve actual native solid extrema before fusing; no AABB-only test.
      const solids=[...iterTopo(shape.wrapped,"solid")];
      try{
        for(const other of solids)if(hash(other)!==scope.id){
          const dist=new oc.BRepExtrema_DistShapeShape();
          try{
            dist.LoadS1(pad.wrapped);dist.LoadS2(other);
            if(!dist.Perform()||!dist.IsDone()||dist.NbSolution()<1||!Number.isFinite(dist.Value())||dist.Value()<=1e-6)
              throw Error("Raised pad touches another body or its native clearance is unverified.");
          }finally{dist.delete();}
        }
      }finally{solids.forEach(x=>x.delete());}
      candidate=nonDestructiveBoreBoolean(shape,pad,scope,true);validate(candidate);assertUntouchedBodies(candidate,scope,true);
      const m=read(candidate);
      if(m.bodies.length!==bodies.length||Math.abs(m.volume-committedVolume-expected)>Math.max(1e-6,expected*1e-5))
        throw Error("Raised pad overlaps existing material or changes body connectivity.");
      const byKey=new Map(m.edges.map(e=>[e.key,e])),sameNormal=g=>g.normal&&dot(g.normal,f.normal)>.999999;
      const match=(w,value,g)=>c?sameCircle(circleRim(w,byKey),value):sameRectangle(rectangle(w,byKey,g.normal),value);
      const rim=m.faces.find(g=>sameNormal(g)&&g.bodyKeys.length===1&&g.wires?.length===2&&
        g.wires.some(w=>w.outer&&match(w,r??c,g))&&g.wires.some(w=>!w.outer&&match(w,inset,g)));
      if(!rim||!m.faces.some(g=>sameNormal(g)&&g.bodyKeys.length===1&&g.bodyKeys[0]===rim.bodyKeys[0]&&
          (c?sameCircle(g.circularRecess,top):sameRectangle(g.recess,top))))
        throw Error("Requested retained native border and raised flat top could not be verified.");
      const result=candidate;candidate=null;return {s:result,m,depth:height};
    }finally{profile?.delete();dir?.delete();pad?.delete();candidate?.delete();}
  }
  function recessEdit(d){
    if(d.target!=="face"||d.edges.length!==1)throw Error("Select one rectangular, circular, equal-radius rounded-rectangle or strict convex polygonal planar face.");
    if(d.revision!==revision)throw Error("Recess selection must match the committed solid revision.");
    const f=recessInfo.get(d.edges[0]);
    if(!f)throw Error("Choose a hole-free rectangular, circular, equal-radius rounded-rectangle or strict convex polygonal planar face, not a curved, open, concave or irregular face.");
    const scope=bodies.find(b=>b.key===f.bodyKeys[0]),r=f.recess,c=f.circularRecess,rr=f.roundedRecess,pg=f.polygonRecess,margin=d.size,depth=d.depth;
    if(d.bodyKey!==undefined&&d.bodyKey!==scope?.key)throw Error("Face is outside the chosen body scope.");
    const placed=d.mode==="rectpocket";
    let selectedInset;
    if(placed){
      if(!r||!scope||f.bodyKeys.length!==1||!flatBoreRoot(shape,bodies.length)||bodies.filter(b=>b.id===scope.id).length!==1)
        throw Error("Placed pocket requires an exclusive hole-free rectangular planar face in one solid or a flat compound.");
      const frame=rectanglePocketFrame(r,f.normal),w=d.size,h=d.pocketHeight,u=d.offsetU,v=d.offsetV;
      if(![w,h,u,v].every(Number.isFinite)||w<=1e-6||h<=1e-6||Math.abs(u)+w/2>=frame.width/2-1e-6||Math.abs(v)+h/2>=frame.height/2-1e-6)
        throw Error("Pocket width, height and signed offsets must leave a positive face border on every side.");
      selectedInset={...frame,width:w,height:h,center:frame.center.map((x,i)=>x+u*frame.u[i]+v*frame.v[i])};
    }
    if(!placed&&(!Number.isFinite(margin)||margin<=1e-6||(!pg&&margin>=(c?c.radius:rr?rr.radius:Math.min(r.width,r.height)/2)-1e-6)))
      throw Error(rr?"Border must be positive and smaller than the original rounded corner radius.":"Border must be positive and leave a nonzero pocket.");
    if(!Number.isFinite(depth)||depth<=1e-6)throw Error("Recess depth must be positive.");
    if(pg){
      // Reconstruct the exact selected wire from the current revision metadata.
      const byKey=new Map([...edgeInfo.values()].map(e=>[e.key,e]));
      const original=convexPolygon(f.wires[0],byKey,f.normal);
      const inset=original&&insetPolygon(original,margin);
      if(!inset)throw Error("Border collapses or changes polygon corners; choose a smaller border.");
      const bottom={points:inset.points.map(p=>p.map((x,i)=>x-depth*f.normal[i]))};
      let profile,dir,cutter,candidate;
      try{
        profile=makePolygon(inset.points);dir=new Vector(f.normal.map(x=>-depth*x));
        cutter=basicFaceExtrusion(profile,dir);validate(cutter);
        candidate=shape.cut(cutter);validate(candidate);assertUntouchedBodies(candidate,scope);
        const m=read(candidate),expected=inset.area*depth;
        if(m.bodies.length!==bodies.length||Math.abs(Math.abs(measureVolume(shape))-m.volume-expected)>Math.max(1e-6,expected*1e-5))
          throw Error("Recess intersects a void or outside wall, or changes body connectivity.");
        const nextKeys=new Map(m.edges.map(e=>[e.key,e])),sameNormal=g=>g.normal&&dot(g.normal,f.normal)>.999999;
        const rim=m.faces.find(g=>sameNormal(g)&&g.bodyKeys.length===1&&g.wires?.length===2&&
          g.wires.some(w=>w.outer&&samePolygon(convexPolygon(w,nextKeys,g.normal),original))&&
          g.wires.some(w=>!w.outer&&samePolygon(convexPolygon(w,nextKeys,g.normal),inset)));
        if(!rim||!m.faces.some(g=>sameNormal(g)&&g.bodyKeys.length===1&&g.bodyKeys[0]===rim.bodyKeys[0]&&samePolygon(g.polygonRecess,bottom)))
          throw Error("A complete retained polygon border and flat pocket floor could not be verified; avoid breakthrough.");
        const result=candidate;candidate=null;return {s:result,m,depth};
      }finally{profile?.delete();dir?.delete();cutter?.delete();candidate?.delete();}
    }
    if(c){
      const inset={center:c.center,radius:c.radius-margin},axis=f.normal.map(x=>-x),
        bottom={...inset,center:c.center.map((x,i)=>x+depth*axis[i])};
      let cutter,candidate;
      try{
        cutter=makeCylinder(inset.radius,depth,c.center,axis);validate(cutter);
        candidate=shape.cut(cutter);validate(candidate);assertUntouchedBodies(candidate,scope);
        const m=read(candidate),expected=Math.PI*inset.radius*inset.radius*depth;
        if(m.bodies.length!==bodies.length||Math.abs(Math.abs(measureVolume(shape))-m.volume-expected)>Math.max(1e-6,expected*1e-5))
          throw Error("Recess intersects a void or outside wall, or changes body connectivity.");
        const byKey=new Map(m.edges.map(e=>[e.key,e])),sameNormal=g=>g.normal&&dot(g.normal,f.normal)>.999999;
        const rim=m.faces.find(g=>sameNormal(g)&&g.bodyKeys.length===1&&g.wires?.length===2&&
          g.wires.some(w=>w.outer&&sameCircle(circleRim(w,byKey),c))&&
          g.wires.some(w=>!w.outer&&sameCircle(circleRim(w,byKey),inset)));
        if(!rim||!m.faces.some(g=>sameNormal(g)&&g.bodyKeys.length===1&&g.bodyKeys[0]===rim.bodyKeys[0]&&sameCircle(g.circularRecess,bottom)))
          throw Error("A complete retained circular border and flat pocket floor could not be verified; avoid breakthrough.");
        const result=candidate;candidate=null;return {s:result,m,depth};
      }finally{cutter?.delete();candidate?.delete();}
    }
    if(rr){
      const inset={...rr,width:rr.width-2*margin,height:rr.height-2*margin,radius:rr.radius-margin};
      const bottom={...inset,center:rr.center.map((x,i)=>x-depth*f.normal[i])};
      let profile,dir,cutter,candidate;
      try{
        profile=roundedFace(inset);dir=new Vector(f.normal.map(x=>-depth*x));
        cutter=basicFaceExtrusion(profile,dir);validate(cutter);
        candidate=shape.cut(cutter);validate(candidate);assertUntouchedBodies(candidate,scope);
        const m=read(candidate),expected=rrArea(inset)*depth;
        if(m.bodies.length!==bodies.length||Math.abs(Math.abs(measureVolume(shape))-m.volume-expected)>Math.max(1e-6,expected*1e-5))
          throw Error("Recess intersects a void or outside wall, or changes body connectivity.");
        const byKey=new Map(m.edges.map(e=>[e.key,e])),sameNormal=g=>g.normal&&dot(g.normal,f.normal)>.999999;
        const rim=m.faces.find(g=>sameNormal(g)&&g.bodyKeys.length===1&&g.wires?.length===2&&
          g.wires.some(w=>w.outer&&sameRounded(roundedRectangle(w,byKey,g.normal),rr))&&
          g.wires.some(w=>!w.outer&&sameRounded(roundedRectangle(w,byKey,g.normal),inset)));
        if(!rim||!m.faces.some(g=>sameNormal(g)&&g.bodyKeys.length===1&&g.bodyKeys[0]===rim.bodyKeys[0]&&sameRounded(g.roundedRecess,bottom)))
          throw Error("A complete retained rounded border and flat pocket floor could not be verified; avoid breakthrough.");
        const result=candidate;candidate=null;return {s:result,m,depth};
      }finally{profile?.delete();dir?.delete();cutter?.delete();candidate?.delete();}
    }
    const inset=selectedInset??{...r,width:r.width-2*margin,height:r.height-2*margin};
    const bottom={...inset,center:inset.center.map((x,i)=>x-depth*f.normal[i])};
    let profile,dir,cutter,candidate;
    try{
      profile=makePolygon(corners(inset));dir=new Vector(f.normal.map(x=>-depth*x));
      cutter=basicFaceExtrusion(profile,dir);validate(cutter);
      if(placed){
        const solids=[...iterTopo(shape.wrapped,"solid")];
        try{
          for(const other of solids)if(hash(other)!==scope.id){
            const dist=new oc.BRepExtrema_DistShapeShape();
            try{
              dist.LoadS1(cutter.wrapped);dist.LoadS2(other);
              if(!dist.Perform()||!dist.IsDone()||dist.NbSolution()<1||!Number.isFinite(dist.Value())||dist.Value()<=1e-6)
                throw Error("Placed pocket touches another body or its native clearance is unverified.");
            }finally{dist.delete();}
          }
        }finally{solids.forEach(x=>x.delete());}
      }
      candidate=placed?nonDestructiveBoreBoolean(shape,cutter,scope):shape.cut(cutter);validate(candidate);assertUntouchedBodies(candidate,scope,placed);
      const m=read(candidate),removed=Math.abs(measureVolume(shape))-m.volume,expected=inset.width*inset.height*depth;
      if(m.bodies.length!==bodies.length||Math.abs(removed-expected)>Math.max(1e-6,expected*1e-5))
        throw Error("Recess intersects a void or outside wall, or changes body connectivity.");
      const byKey=new Map(m.edges.map(e=>[e.key,e]));
      const sameNormal=g=>g.normal&&dot(g.normal,f.normal)>.999999;
      const rim=m.faces.find(g=>sameNormal(g)&&g.bodyKeys.length===1&&g.wires?.length===2&&
        g.wires.some(w=>w.outer&&sameRectangle(rectangle(w,byKey,g.normal),r))&&
        g.wires.some(w=>!w.outer&&sameRectangle(rectangle(w,byKey,g.normal),inset)));
      if(!rim||!m.faces.some(g=>sameNormal(g)&&g.bodyKeys.length===1&&g.bodyKeys[0]===rim.bodyKeys[0]&&sameRectangle(g.recess,bottom)))
        throw Error("A complete retained border and flat pocket floor could not be verified; avoid breakthrough.");
      const result=candidate;candidate=null;return {s:result,m,depth};
    }finally{profile?.delete();dir?.delete();cutter?.delete();candidate?.delete();}
  }
  // Native extrema on trimmed topology, independent of the display mesh.
  function clearance(d){
    if(d.revision!==revision)throw Error("Selection is stale; select from the current committed solid.");
    if(d.refs!==undefined&&(d.target!==undefined||d.keys?.length))
      throw Error("Use either mixed references or a same-kind selection, not both.");
    const kinds=["face","edge","vertex"];
    const refs=d.refs!==undefined?d.refs:Array.isArray(d.keys)?d.keys.map(key=>({target:d.target,key})):[];
    if(!Array.isArray(refs)||refs.length!==2||refs.some(r=>!r||!kinds.includes(r.target)||!Number.isInteger(r.key))||
       refs[0].target===refs[1].target&&refs[0].key===refs[1].key)
      throw Error("Select two distinct CAD entities.");
    const entities=refs.map(({target,key:k})=>target==="face"?faceInfoByKey.get(k):target==="vertex"?verts.get(k):edgeInfo.get(ids.get(k)));
    if(entities.some(e=>!e))throw Error("Selection contains an unknown CAD key.");
    if(d.bodyKey!==undefined&&(!bodies.some(b=>b.key===d.bodyKey)||entities.some(e=>e.bodyKeys.length!==1||e.bodyKeys[0]!==d.bodyKey)))
      throw Error("Selection is not exclusive to the chosen body.");
    const wanted=entities.map((e,i)=>refs[i].target==="face"?e.faceId:refs[i].target==="vertex"?e.id:e.edgeId);
    if(refs[0].target===refs[1].target&&wanted[0]===wanted[1])throw Error("Select distinct native topology.");
    const found=[null,null];let tool;
    try{
      for(const target of new Set(refs.map(r=>r.target)))for(const item of iterTopo(shape.wrapped,target)){
        const id=hash(item);
        const i=refs.findIndex((r,j)=>r.target===target&&wanted[j]===id);
        if(i<0)item.delete();
        else if(found[i]){item.delete();throw Error("Ambiguous native topology identity.");}
        else found[i]=item;
      }
      if(found.some(e=>!e))throw Error("Could not resolve the selected native topology.");
      tool=new oc.BRepExtrema_DistShapeShape();
      tool.LoadS1(found[0]);tool.LoadS2(found[1]);
      if(!tool.Perform()||!tool.IsDone()||tool.NbSolution()<1)throw Error("Native clearance could not be resolved.");
      const distance=tool.Value(),solutions=tool.NbSolution(),points=[];
      for(const get of ["PointOnShape1","PointOnShape2"]){
        const p=tool[get](1);
        try{points.push([p.X(),p.Y(),p.Z()]);}finally{p.delete();}
      }
      if(!Number.isFinite(distance)||distance<0||points.flat().some(n=>!Number.isFinite(n))||
        Math.abs(Math.hypot(...sub(points[0],points[1]))-distance)>1e-6*Math.max(1,distance))
        throw Error("Native clearance witness could not be verified.");
      return {revision,distance,points,solutions};
    }finally{tool?.delete();found.forEach(e=>e?.delete());}
  }
  // Read-only fit aid: measure the common trimmed region of two distinct,
  // opposed, coplanar native faces. A shared plane is not enough to prove
  // contact; require another-body ownership and independent solid overlap.
  function matingContact(d){
    if(d.revision!==revision)throw Error("Mating face selection is stale.");
    if(!Array.isArray(d.keys)||d.keys.length!==2||d.keys.some(k=>!Number.isInteger(k))||d.keys[0]===d.keys[1])
      throw Error("Select two distinct native planar faces.");
    const faces=d.keys.map(k=>faceInfoByKey.get(k));
    if(faces.some(f=>!f||f.kind!=="PLANE"||f.bodyKeys.length!==1||!f.normal||!f.planeOrigin||!Number.isFinite(f.area)||f.area<=1e-7)||
      faces[0].bodyKeys[0]===faces[1].bodyKeys[0]||faces[0].faceId===faces[1].faceId)
      throw Error("Select two planar faces on distinct exclusive bodies.");
    const [a,b]=faces;
    if(Math.abs(dot(a.normal,b.normal)+1)>1e-9||Math.abs(norm(a.normal)-1)>1e-9||Math.abs(norm(b.normal)-1)>1e-9)
      throw Error("Mating faces must have opposed native normals.");
    if(Math.abs(dot(sub(a.planeOrigin,b.planeOrigin),a.normal))>1e-6)
      throw Error("Mating faces must be coplanar; gap or offset detected.");
    if(faceInfoByKey.size>4096)throw Error("Mating contact is limited to 4096 model faces.");
    const bodyKeys=faces.map(f=>f.bodyKeys[0]),overlap=bodyOverlap({revision,keys:bodyKeys});
    if(overlap.status!=="no-positive-volume")throw Error("Selected solids intersect in positive volume; no non-interfering contact report.");
    const topology=[...iterTopo(shape.wrapped,"face")];let args,tools,common,result,check;const patches=[];
    try{
      const native=faces.map(f=>topology.filter(t=>hash(t)===f.faceId));
      if(native.some(n=>n.length!==1))throw Error("Ambiguous mating face identity.");
      args=new oc.NCollection_List_TopoDS_Shape();args.Append(native[0][0]);
      tools=new oc.NCollection_List_TopoDS_Shape();tools.Append(native[1][0]);
      common=new oc.BRepAlgoAPI_Common();common.SetArguments(args);common.SetTools(tools);
      common.SetNonDestructive(true);common.SetToFillHistory(false);common.Build();
      if(!common.IsDone()||common.HasErrors())throw Error("Native mating contact intersection failed.");
      result=common.Shape();let area=0;
      if(!result.IsNull()){
        check=new oc.BRepCheck_Analyzer(result,true,false,false);
        if(!check.IsValid())throw Error("Invalid native mating contact topology.");
        patches.push(...iterTopo(result,"face"));
        if(patches.length>128)throw Error("Too many native contact patches.");
        for(const p of patches){
          const f=castAndDelete(p);patches[patches.indexOf(p)]=null;
          try{const v=measureArea(f);if(!Number.isFinite(v)||v<=1e-7)throw Error("Native contact patch below supported resolution.");area+=v;}
          finally{f.delete();}
        }
      }
      const areas=faces.map(f=>f.area),upper=Math.min(...areas),eps=Math.max(1e-7,upper*1e-8);
      if(!Number.isFinite(area)||area<0||area>upper+eps)throw Error("Native contact exceeds selected face area.");
      const count=patches.length,coverage=areas.map(v=>Math.min(1,area/v));
      return {revision,keys:d.keys.slice(),bodyKeys,areas,area,coverage,patches:count,status:!count?"no-positive-area":areas.every(v=>Math.abs(v-area)<=Math.max(1e-7,v*1e-8))?"full":"partial"};
    }finally{patches.forEach(p=>p?.delete());check?.delete();result?.delete();common?.delete();tools?.delete();args?.delete();topology.forEach(t=>t.delete());}
  }
  // Pairwise material intersection of two committed native solids. A zero
  // common volume does NOT prove positive clearance (faces can touch).
  function bodyOverlap(d){
    if(d.revision!==revision)throw Error("Body overlap selection is stale; use the current committed model.");
    if(!Array.isArray(d.keys)||d.keys.length!==2||d.keys.some(k=>!Number.isInteger(k))||d.keys[0]===d.keys[1])
      throw Error("Select two distinct native bodies.");
    const owners=d.keys.map(k=>bodies.find(b=>b.key===k));
    if(owners.some(b=>!b||!Number.isFinite(b.volume)||b.volume<=0||bodies.filter(x=>x.id===b.id).length!==1))
      throw Error("Unknown or ambiguous native body selection.");
    if(faceInfoByKey.size>4096)throw Error("Body overlap is limited to 4096 model faces.");
    const solids=[...iterTopo(shape.wrapped,"solid")];
    let args,tools,common,result,check;
    try{
      const matches=owners.map(b=>solids.filter(s=>hash(s)===b.id));
      if(matches.some(m=>m.length!==1))throw Error("Native body identity could not be resolved.");
      args=new oc.NCollection_List_TopoDS_Shape();args.Append(matches[0][0]);
      tools=new oc.NCollection_List_TopoDS_Shape();tools.Append(matches[1][0]);
      common=new oc.BRepAlgoAPI_Common();common.SetArguments(args);common.SetTools(tools);
      common.SetNonDestructive(true);common.SetToFillHistory(false);common.Build();
      if(!common.IsDone()||common.HasErrors())throw Error("Native body intersection failed.");
      result=common.Shape();let volume=0,components=0;
      if(!result.IsNull()){
        check=new oc.BRepCheck_Analyzer(result,true,false,false);
        if(!check.IsValid())throw Error("Invalid native intersection topology.");
        for(const item of iterTopo(result,"solid")){
          const part=castAndDelete(item);
          try{
            if(++components>128)throw Error("Native intersection has too many solid components.");
            const v=Math.abs(measureVolume(part));
            if(!Number.isFinite(v)||v<=1e-9)throw Error("Native intersection volume is below supported resolution.");
            volume+=v;
          }finally{part.delete();}
        }
      }
      const upper=Math.min(...owners.map(b=>b.volume));
      if(!Number.isFinite(volume)||volume>upper+Math.max(1e-7,upper*1e-8))
        throw Error("Native intersection volume exceeds an input solid.");
      return {revision,keys:d.keys.slice(),volume,components,status:components?"positive":"no-positive-volume"};
    }finally{check?.delete();result?.delete();common?.delete();tools?.delete();args?.delete();solids.forEach(s=>s.delete());}
  }
  // Independent planar B-rep common, not polygon area from section samples.
  // Measure each native solid separately; intersecting bodies can double-count
  // by design. Do not label that sum as an assembly union or material thickness.
  function sectionArea(n,coordinate){
    const unavailable=reason=>({status:"unavailable",reason});
    if(!bodies.length||bodies.length>32)return unavailable("Area is limited to 1–32 native solid bodies.");
    let bounds,areaPlane,location,builder,patch;
    try{
      bounds=shape.boundingBox;
      const [lo,hi]=bounds.bounds,center=lo.map((v,i)=>v/2+hi[i]/2);
      const radius=norm(sub(hi,lo))/2;
      if(!lo.concat(hi,center).every(Number.isFinite)||!Number.isFinite(radius)||radius<=0||radius>1e9)
        return unavailable("Native bounds are outside the supported area range.");
      // Every point of the native bounding box projects inside this square.
      // Centering on the projected model center avoids huge local UV values
      // for translated parts; no triangulation or arbitrary fixed crop.
      const origin=center.map((v,i)=>v+n[i]*(coordinate-dot(n,center)));
      const span=radius+Math.max(1,radius*.01);
      if(!origin.every(Number.isFinite)||!Number.isFinite(span))return unavailable("Invalid area plane bounds.");
      areaPlane=new oc.gp_Pln(...n,-coordinate);
      location=new oc.gp_Pnt(...origin);areaPlane.SetLocation(location);
      builder=new oc.BRepBuilderAPI_MakeFace(areaPlane,-span,span,-span,span);
      if(!builder.IsDone())return unavailable("Native bounded plane could not be constructed.");
      patch=builder.Face();
      const parts=[],seen=new Set();let faceCount=0;
      for(const solid of iterTopo(shape.wrapped,"solid")){
        let args,tools,common,result,check;
        try{
          const owner=bodies.find(b=>b.id===hash(solid));
          if(!owner||seen.has(owner.key))throw Error("Ambiguous solid identity.");
          seen.add(owner.key);
          args=new oc.NCollection_List_TopoDS_Shape();args.Append(solid);
          tools=new oc.NCollection_List_TopoDS_Shape();tools.Append(patch);
          common=new oc.BRepAlgoAPI_Common();
          common.SetArguments(args);common.SetTools(tools);
          common.SetNonDestructive(true);common.SetToFillHistory(false);common.Build();
          if(!common.IsDone()||common.HasErrors())throw Error("Native common failed.");
          result=common.Shape();let area=0,faces=0;
          if(!result.IsNull()){
            check=new oc.BRepCheck_Analyzer(result,true,false,false);
            if(!check.IsValid())throw Error("Invalid native common topology.");
            for(const item of iterTopo(result,"face")){
              const f=castAndDelete(item);let surface,support,point,normal;
              try{
                if(++faceCount>4096||f.geomType!=="PLANE")throw Error("Unsupported native region.");
                surface=f.surface;support=surface.wrapped.Plane();point=support.Location();normal=f.normalAt();
                const fn=normal.toTuple(),p=[point.X(),point.Y(),point.Z()];
                if(!fn.concat(p).every(Number.isFinite)||Math.abs(Math.abs(dot(n,fn))-1)>1e-7||
                  Math.abs(dot(n,p)-coordinate)>1e-5+Number.EPSILON*Math.abs(coordinate)*64)
                  throw Error("Unverified region plane.");
                const measure=measureArea(f);
                if(!Number.isFinite(measure)||measure<=0)throw Error("Invalid native region area.");
                area+=measure;faces++;
              }finally{normal?.delete();point?.delete();support?.delete();surface?.delete();f.delete();}
            }
          }
          if(!Number.isFinite(area))throw Error("Invalid area sum.");
          parts.push({bodyKey:owner.key,area,faces});
        }finally{check?.delete();result?.delete();common?.delete();tools?.delete();args?.delete();solid.delete();}
      }
      const total=parts.reduce((sum,p)=>sum+p.area,0);
      if(parts.length!==bodies.length||!Number.isFinite(total))throw Error("Incomplete solid area.");
      parts.sort((a,b)=>a.bodyKey-b.bodyKey);
      return {status:"measured",total,parts};
    }catch{return unavailable("Native sectional faces could not be validated.");}
    finally{patch?.delete();builder?.delete();location?.delete();areaPlane?.delete();bounds?.delete();}
  }
  // A bounded native line common measures material intervals rather than a
  // clearance between two unrelated surfaces or a mesh-derived thickness.
  // A second common against every native boundary shell rejects a line lying
  // on a surface (including cylindrical tangency), even if solid common
  // returns the same edge. Point-only contacts never count as thickness.
  function thickness(d){
    if(d.revision!==revision)throw Error("Thickness probe is stale; inspect the current committed solid.");
    const valid=v=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite);
    if(!valid(d.origin)||d.origin.some(x=>Math.abs(x)>1e9)||!valid(d.direction))
      throw Error("Enter a finite model point and nonzero probe direction.");
    const len=norm(d.direction);
    if(!Number.isFinite(len)||len<1e-12||len>1e9)throw Error("Invalid probe direction magnitude.");
    if(!bodies.length||bodies.length>32)throw Error("Thickness probe is limited to 1–32 native bodies.");
    const n=d.direction.map(x=>x/len),origin=d.origin.slice();
    const project=p=>dot(n,sub(p,origin));
    let bounds,line;
    const common=(target,callback)=>{
      let args,tools,tool,result,check;
      try{
        args=new oc.NCollection_List_TopoDS_Shape();args.Append(target);
        tools=new oc.NCollection_List_TopoDS_Shape();tools.Append(line.wrapped);
        tool=new oc.BRepAlgoAPI_Common();tool.SetArguments(args);tool.SetTools(tools);
        tool.SetNonDestructive(true);tool.SetToFillHistory(false);tool.Build();
        if(!tool.IsDone()||tool.HasErrors())throw Error("Native probe common failed.");
        result=tool.Shape();
        if(!result.IsNull()){
          check=new oc.BRepCheck_Analyzer(result,true,false,false);
          if(!check.IsValid())throw Error("Invalid native probe topology.");
          for(const item of iterTopo(result,"edge")){
            const e=castAndDelete(item);
            try{callback(e);}finally{e.delete();}
          }
        }
      }finally{check?.delete();result?.delete();tool?.delete();tools?.delete();args?.delete();}
    };
    try{
      bounds=shape.boundingBox;const [lo,hi]=bounds.bounds;
      const center=lo.map((v,i)=>v/2+hi[i]/2),radius=norm(sub(hi,lo))/2;
      const t=project(center),span=radius+Math.max(1,radius*.01);
      if(!lo.concat(hi,center).every(Number.isFinite)||!Number.isFinite(radius)||radius<=0||radius>1e9||
        !Number.isFinite(t)||Math.abs(t)>2e9)throw Error("Model bounds exceed the supported thickness range.");
      const point=t=>origin.map((v,i)=>v+t*n[i]);
      line=makeLine(point(t-span),point(t+span));
      const tol=1e-6+64*Number.EPSILON*Math.max(...lo.concat(hi,origin).map(Math.abs));
      const parts=[],seen=new Set();let count=0;
      for(const solid of iterTopo(shape.wrapped,"solid")){
        try{
          const owner=bodies.find(b=>b.id===hash(solid));
          if(!owner||seen.has(owner.key))throw Error("Ambiguous probe body identity.");
          seen.add(owner.key);
          // Every solid boundary shell must be clear of coincident intervals.
          // Shells include the surfaces of internal cavities as well as the outside.
          let shells=0;
          for(const shell of iterTopo(solid,"shell")){
            shells++;
            try{common(shell,e=>{if(!Number.isFinite(e.length)||e.length>0)throw Error("Probe lies on a native boundary; move the point off the surface.");});}
            finally{shell.delete();}
          }
          if(!shells)throw Error("Native solid has no boundary shell.");
          const intervals=[];
          common(solid,e=>{
            const length=e.length;
            if(!Number.isFinite(length)||length<0)throw Error("Invalid probe interval length.");
            if(length===0)return;
            if(length<=tol)throw Error("Native interval lies below the probe resolution.");
            if(++count>4096||e.geomType!=="LINE")throw Error("Native probe intervals exceed supported linear topology.");
            const ends=[];
            for(const i of [0,1]){
              const v=e.pointAt(i);let p;try{p=v.toTuple();}finally{v.delete();}
              const offset=project(p);
              if(!p.every(Number.isFinite)||Math.abs(offset-t)>span+tol||norm(sub(p,point(offset)))>tol)
                throw Error("Native probe endpoint is outside the requested line.");
              ends.push(offset);
            }
            const [start,end]=ends.sort((a,b)=>a-b);
            if(Math.abs(end-start-length)>tol*Math.max(1,length))throw Error("Native probe length does not match interval endpoints.");
            intervals.push({start,end,length:end-start});
          });
          intervals.sort((a,b)=>a.start-b.start);
          for(let i=1;i<intervals.length;i++)if(intervals[i].start<intervals[i-1].end-tol)
            throw Error("Overlapping intervals within one native body are ambiguous.");
          const total=intervals.reduce((sum,v)=>sum+v.length,0);
          if(!Number.isFinite(total))throw Error("Invalid material length sum.");
          parts.push({bodyKey:owner.key,total,intervals});
        }finally{solid.delete();}
      }
      const total=parts.reduce((sum,p)=>sum+p.total,0);
      if(parts.length!==bodies.length||!Number.isFinite(total))throw Error("Incomplete native thickness result.");
      parts.sort((a,b)=>a.bodyKey-b.bodyKey);
      return {revision,origin,direction:n,parts,total};
    }finally{line?.delete();bounds?.delete();}
  }
  // Intersect the committed B-rep with an analytic infinite plane. The
  // result is read-only topology: edge lengths are native, polylines are
  // a bounded display approximation, never exported or made selectable.
  async function section(d,exportCurves=false){
    if(d.revision!==revision)throw Error("Section is stale; inspect the current committed solid.");
    if(!["x","y","z","face","custom"].includes(d.axis)||!Number.isFinite(d.offset)||Math.abs(d.offset)>1e9)
      throw Error("Choose a model axis, planar face or custom normal and finite section offset in millimeters.");
    let n=[0,0,0],coordinate=d.offset;
    if(d.axis!=="custom"&&d.normal!==undefined)throw Error("Only custom sections accept an explicit normal.");
    if(d.axis==="custom"){
      if(d.faceKey!==undefined)throw Error("Custom section does not use a face reference.");
      if(!Array.isArray(d.normal)||d.normal.length!==3||!d.normal.every(Number.isFinite))
        throw Error("Enter a finite, nonzero custom normal vector.");
      const magnitude=Math.hypot(...d.normal);
      if(!Number.isFinite(magnitude)||magnitude<1e-12||magnitude>1e9)
        throw Error("Custom normal magnitude must lie between 1e-12 and 1e9.");
      n=d.normal.map(v=>v/magnitude);
    }else if(d.axis==="face"){
      const f=faceInfoByKey.get(d.faceKey);
      if(!f)throw Error("Unknown section reference face.");
      if(f.kind!=="PLANE"||!f.normal?.every(Number.isFinite)||!f.planeOrigin?.every(Number.isFinite)||
        f.normal.length!==3||f.planeOrigin.length!==3||Math.abs(norm(f.normal)-1)>1e-7)
        throw Error("Select a native planar face with a verified supporting plane.");
      n=f.normal.map(v=>v/norm(f.normal));
      coordinate=dot(n,f.planeOrigin)+d.offset;
      if(!Number.isFinite(coordinate)||Math.abs(coordinate)>1e9)throw Error("Section plane is outside supported coordinates.");
    }else{
      if(d.faceKey!==undefined)throw Error("Axis section does not use a face reference.");
      n[["x","y","z"].indexOf(d.axis)]=1;
    }
    let plane,tool,result;const edges=[],segments=[],signatures=[];
    // Native curve samples are a conservative roundtrip guard only, never
    // the source of exported geometry. Refuse altered parametrizations.
    function signature(e){
      const points=[];
      for(const t of [0,.25,.5,.75,1]){
        const v=e.pointAt(t);try{points.push(v.toTuple());}finally{v.delete();}
      }
      return {kind:e.geomType,length:e.length,points};
    }
    const nearPoint=(a,b)=>norm(sub(a,b))<=1e-6+64*Number.EPSILON*Math.max(...a.concat(b).map(Math.abs));
    const matches=(a,b)=>a.kind===b.kind&&Math.abs(a.length-b.length)<=1e-6+1e-9*a.length&&
      (a.points.every((p,i)=>nearPoint(p,b.points[i]))||a.points.every((p,i)=>nearPoint(p,b.points[4-i])));
    try{
      plane=new oc.gp_Pln(...n,-coordinate);
      tool=new oc.BRepAlgoAPI_Section(shape.wrapped,plane,false);
      tool.SetNonDestructive(true);tool.Approximation(false);tool.Build();
      if(!tool.IsDone())throw Error("Native section could not be resolved.");
      result=tool.Shape();
      if(!result.IsNull())for(const item of iterTopo(result,"edge")){
        const e=castAndDelete(item);
        try{
          const length=e.length,kind=e.geomType;
          if(!Number.isFinite(length)||length<0)throw Error("Invalid native section edge.");
          if(length<=1e-9)continue;
          if(edges.length>=16000||segments.length>=600000)throw Error("Section is too complex; export fewer bodies.");
          const divisions=kind==="LINE"?1:64;
          let previous;
          for(let k=0;k<=divisions;k++){
            const v=e.pointAt(k/divisions);
            let point;try{point=v.toTuple();}finally{v.delete();}
            if(!point.every(Number.isFinite)||Math.abs(dot(n,point)-coordinate)>1e-5+Number.EPSILON*Math.abs(coordinate)*64)
              throw Error("Native section point is outside the requested plane.");
            if(previous)segments.push(...previous,...point);
            previous=point;
          }
          edges.push({kind,length});
          if(exportCurves){
            if(edges.length>1024)throw Error("Contour export is limited to 1024 native edges.");
            signatures.push(signature(e));
          }
        }finally{e.delete();}
      }
      if(exportCurves){
        if(!edges.length)throw Error("There are no native section curves to export.");
        // Export the actual OCCT section shape, not display polylines. Check
        // the serialized STEP by reading it back before exposing the file.
        const handle=result;result=undefined;const contour=castAndDelete(handle);
        let imported,check;
        try{
          check=new oc.BRepCheck_Analyzer(contour.wrapped,true,false,false);
          if(!check.IsValid())throw Error("Native section topology is invalid.");
          const file=await contour.blobSTEP();
          imported=await importSTEP(file);
          check.delete();check=undefined;check=new oc.BRepCheck_Analyzer(imported.wrapped,true,false,false);
          if(!check.IsValid())throw Error("STEP contour reimport is invalid.");
          for(const kind of ["solid","face"])for(const item of iterTopo(imported.wrapped,kind)){
            item.delete();throw Error("STEP contour unexpectedly contains material geometry.");
          }
          const remaining=signatures.slice();
          for(const item of iterTopo(imported.wrapped,"edge")){
            const e=castAndDelete(item);
            try{
              const sig=signature(e),at=remaining.findIndex(x=>matches(x,sig));
              if(at<0)throw Error("STEP contour roundtrip changed native curve geometry.");
              remaining.splice(at,1);
            }finally{e.delete();}
          }
          if(remaining.length)throw Error("STEP contour roundtrip lost native curves.");
          return {file,revision,axis:d.axis,offset:d.offset,normal:n,coordinate,
            ...(d.axis==="face"?{faceKey:d.faceKey}:{}),edgeCount:edges.length,length:edges.reduce((a,e)=>a+e.length,0)};
        }finally{check?.delete();imported?.delete();contour.delete();}
      }
      return {revision,axis:d.axis,offset:d.offset,normal:n,coordinate,...(d.axis==="face"?{faceKey:d.faceKey}:{}),edges,length:edges.reduce((a,e)=>a+e.length,0),segments:Float32Array.from(segments),region:sectionArea(n,coordinate)};
    }finally{result?.delete();tool?.delete();plane?.delete();}
  }
  // Partition one explicitly identified flat-compound solid by a model-axis
  // plane. Both halves are native non-destructive intersections, never
  // clipped display triangles; siblings retain their original TShape.
  function splitBody(d){
    if(d.revision!==revision||!Number.isInteger(d.bodyKey))throw Error("Split body selection is stale or unknown.");
    const scope=bodies.find(b=>b.key===d.bodyKey),axis=["x","y","z"].indexOf(d.axis);
    if(!scope||!Number.isFinite(scope.volume)||scope.volume<=0||!Number.isFinite(committedVolume)||bodies.filter(b=>b.id===scope.id).length!==1||!flatBoreRoot(shape,bodies.length))
      throw Error("Select one uniquely identified solid in a flat compound.");
    if(axis<0||!Number.isFinite(d.offset)||Math.abs(d.offset)>1e9)
      throw Error("Choose an X, Y or Z model axis and a finite split coordinate.");
    const n=[0,0,0];n[axis]=1;
    const originals=[...iterTopo(shape.wrapped,"solid")],parts=[],interfaces=[];
    let source,bounds,builder,compound,candidate;
    try{
      const selected=originals.filter(s=>hash(s)===scope.id);
      if(selected.length!==1)throw Error("Ambiguous native body identity.");
      // Transfer just the selected handle to its wrapper; retain the other
      // handles for exact untouched-body checks.
      source=castAndDelete(selected[0]);originals.splice(originals.indexOf(selected[0]),1);
      bounds=source.boundingBox;
      const [lo,hi]=bounds.bounds,span=norm(sub(hi,lo));
      if(!lo.concat(hi).every(Number.isFinite)||!(span>0)||span>1e9)
        throw Error("Split body bounds are unsupported.");
      const eps=1e-5+Number.EPSILON*Math.abs(d.offset)*64;
      if(!(d.offset>lo[axis]+eps&&d.offset<hi[axis]-eps))
        throw Error("Split plane must cross the interior, not an exterior or tangent face.");
      const margin=Math.max(1,span*.01),from=lo.map(x=>x-margin),to=hi.map(x=>x+margin);
      const volumes=[],areas=[];
      for(const side of [-1,1]){
        const a=from.slice(),b=to.slice();if(side<0)b[axis]=d.offset;else a[axis]=d.offset;
        let tool,args,tools,common,raw,part,bb;
        const solids=[];
        try{
          tool=makeBox(a,b);args=new oc.NCollection_List_TopoDS_Shape();args.Append(source.wrapped);
          tools=new oc.NCollection_List_TopoDS_Shape();tools.Append(tool.wrapped);
          common=new oc.BRepAlgoAPI_Common();common.SetArguments(args);common.SetTools(tools);
          common.SetNonDestructive(true);common.SetToFillHistory(false);common.Build();
          if(!common.IsDone()||common.HasErrors())throw Error("Native split intersection failed.");
          raw=castAndDelete(common.Shape());validate(raw);solids.push(...iterTopo(raw.wrapped,"solid"));
          if(solids.length!==1||!flatBoreRoot(raw,1))
            throw Error("Split must produce exactly one connected native solid on each side.");
          part=castAndDelete(solids.pop());validate(part);
          const volume=Math.abs(measureVolume(part));
          if(!Number.isFinite(volume)||volume<=Math.max(1e-7,scope.volume*1e-10))
            throw Error("Split produced an empty or degenerate component.");
          bb=part.boundingBox;const [bl,bh]=bb.bounds;
          if(!bl.concat(bh).every(Number.isFinite)||(side<0?Math.abs(bh[axis]-d.offset)>eps:Math.abs(bl[axis]-d.offset)>eps))
            throw Error("Native split component does not end at the requested plane.");
          let area=0;const faces=part.faces;
          try{for(const f of faces){
            let surface,plane,point,normal;
            try{
              if(f.geomType!=="PLANE")continue;
              surface=f.surface;plane=surface.wrapped.Plane();point=plane.Location();normal=f.normalAt();
              if(Math.abs([point.X(),point.Y(),point.Z()][axis]-d.offset)>eps)continue;
              const v=normal.toTuple();
              if(Math.abs(dot(n,v)+side)>1e-7)continue;
              area+=measureArea(f);interfaces.push(f.clone());
            }finally{normal?.delete();point?.delete();plane?.delete();surface?.delete();}
          }}finally{faces.forEach(f=>f.delete());}
          if(!Number.isFinite(area)||area<=1e-7||interfaces.length!==(side<0?1:2))
            throw Error("Split needs exactly one complete positive planar interface face per half.");
          volumes.push(volume);areas.push(area);parts.push(part);part=null;
        }finally{bb?.delete();part?.delete();solids.forEach(x=>x.delete());raw?.delete();common?.delete();tools?.delete();args?.delete();tool?.delete();}
      }
      if(Math.abs(volumes[0]+volumes[1]-scope.volume)>Math.max(1e-6,scope.volume*1e-9)||
         Math.abs(areas[0]-areas[1])>Math.max(1e-6,areas[0]*1e-9))
        throw Error("Native split did not preserve material volume and matching cut-face area.");
      // Equal areas alone do not prove that two trimmed faces coincide.
      // Intersect their actual native faces, require one complete common
      // face of the same area (e.g. through-bore loops stay open).
      let ia,it,ic,ir;const interfaceCommon=[];
      try{
        ia=new oc.NCollection_List_TopoDS_Shape();ia.Append(interfaces[0].wrapped);
        it=new oc.NCollection_List_TopoDS_Shape();it.Append(interfaces[1].wrapped);
        ic=new oc.BRepAlgoAPI_Common();ic.SetArguments(ia);ic.SetTools(it);ic.SetNonDestructive(true);ic.SetToFillHistory(false);ic.Build();
        if(!ic.IsDone()||ic.HasErrors())throw Error("Split interface overlap failed.");
        ir=ic.Shape();interfaceCommon.push(...iterTopo(ir,"face"));
        if(interfaceCommon.length!==1)throw Error("Split interface is not one shared trimmed native face.");
        const overlap=castAndDelete(interfaceCommon.pop());
        try{const measured=measureArea(overlap);if(!Number.isFinite(measured)||Math.abs(measured-areas[0])>Math.max(1e-6,areas[0]*1e-9))
          throw Error("Split interface trimmed regions do not match.");}finally{overlap.delete();}
      }finally{interfaceCommon.forEach(f=>f.delete());ir?.delete();ic?.delete();it?.delete();ia?.delete();}
      builder=new oc.TopoDS_Builder();compound=new oc.TopoDS_Compound();builder.MakeCompound(compound);
      for(const s of originals)builder.Add(compound,s);
      for(const p of parts)builder.Add(compound,p.wrapped);
      candidate=castAndDelete(compound);compound=null;validate(candidate);
      const actual=[...iterTopo(candidate.wrapped,"solid")];
      try{
        if(actual.length!==bodies.length+1||originals.some(s=>actual.filter(a=>a.IsSame(s)).length!==1))
          throw Error("Split lost an untouched sibling or has ambiguous body identity.");
      }finally{actual.forEach(s=>s.delete());}
      const m=read(candidate);
      if(m.bodies.length!==bodies.length+1||!Number.isFinite(m.volume)||Math.abs(m.volume-committedVolume)>Math.max(1e-6,committedVolume*1e-9))
        throw Error("Split model failed the native volume or body-count check.");
      const result={s:candidate,m,splitVolumes:volumes,interfaceArea:areas[0]};candidate=null;return result;
    }finally{candidate?.delete();compound?.delete();builder?.delete();bounds?.delete();source?.delete();originals.forEach(s=>s.delete());parts.forEach(p=>p.delete());interfaces.forEach(f=>f.delete());}
  }
  async function run(op,d){
    if(op==="open"||op==="demo"||op==="sample"){
      if(op==="open"){
        if(!(d.file instanceof ArrayBuffer||d.file instanceof Uint8Array)||d.file.byteLength>32*1024*1024)throw Error("Supply STEP bytes up to 32 MiB.");
        const h=new TextDecoder().decode(d.file.slice(0,4096));
        if(!/^\s*ISO-10303-21\s*;/i.test(h))throw Error("Not a plain-text STEP Part 21 file.");
      }
      const s=op==="demo"?makeBox([0,0,0],[30,22,15]):op==="sample"?samplePart():await importSTEP(new Blob([d.file]));
      let m;
      try{validate(s);m=read(s);}catch(e){s.delete();throw e;}
      shape?.delete();clear(past);clear(future);pastOps.length=0;futureOps.length=0;firstStep=0;historyOrigin=op;return select(s,m);
    }
    if(!shape)throw Error("Open a STEP solid first.");
    if(op==="previewSplit"||op==="split"){
      const {s,m,splitVolumes,interfaceArea}=splitBody(d);
      if(op==="previewSplit"){s.delete();m.revision=null;return {model:m,splitVolumes,interfaceArea};}
      const request={mode:"splitbody",target:"body",edges:[d.bodyKey],size:d.offset,axis:d.axis,bodyKey:d.bodyKey};
      record(request,{size:d.offset,splitVolumes,interfaceArea},m);
      return {...select(s,m),splitVolumes,interfaceArea};
    }
    if(op==="history")return {revision,history:history()};
    if(op==="measure")return clearance(d);
    if(op==="bodyOverlap")return bodyOverlap(d);
    if(op==="matingContact")return matingContact(d);
    if(op==="section"||op==="exportSection")return section(d,op==="exportSection");
    if(op==="thickness")return thickness(d);
    if(op==="remesh"){
      if(![.01,.04,.15].includes(d.tolerance))throw Error("Unknown display quality.");
      const before={...options};
      options.tolerance=d.tolerance;options.angularTolerance=d.tolerance===.01?.1:d.tolerance===.04?.2:.35;
      try{oc.BRepTools.Clean(shape.wrapped);return select(shape,read(shape));}catch(e){Object.assign(options,before);throw e;}
    }
    if(op==="edit"||op==="preview"){
      const request=d;
      if(d.revision!==undefined&&d.revision!==revision)throw Error("Selection is stale; select from the current committed solid.");
      if(["counterbore","countersink","counterseat","ream","reduce","deepen","shallow","recess","drill","pad","throughdrill","rectpocket","rectthrough","placedthroughdrill","placeddrill"].includes(d.mode)){
        if(!Number.isFinite(d.size)||d.size<=0)throw Error("Enter a positive "+(["deepen","shallow"].includes(d.mode)?"final blind depth.":["rectpocket","rectthrough"].includes(d.mode)?"rectangle width.":["recess","pad"].includes(d.mode)?"border width.":["reduce","drill","throughdrill","placedthroughdrill","placeddrill"].includes(d.mode)?"final bore diameter.":"outside diameter."));
        const {s,m,depth}=d.mode==="rectthrough"?rectThroughEdit(d):["recess","rectpocket"].includes(d.mode)?recessEdit(d):["drill","throughdrill","placedthroughdrill","placeddrill"].includes(d.mode)?drillEdit(d):d.mode==="pad"?padEdit(d):boreEdit(d);
        if(op==="preview"){s.delete();m.revision=null;return {model:m,usedSize:d.size,usedDepth:depth};}
        record(request,d,m,depth);return {...select(s,m),usedSize:d.size,usedDepth:depth};
      }
      if(!["chamfer","fillet","chamfillet","flatillet"].includes(d.mode)||!Number.isFinite(d.size)||d.size<=0||
         (["chamfillet","flatillet"].includes(d.mode)&&(!Number.isFinite(d.radius)||d.radius<=0)))throw Error("Enter positive sizes in millimeters.");
      const chosen=new Set(d.edges.map(k=>ids.get(k)).filter(x=>x!==undefined));
      if(d.target!==undefined&&!["edge","vertex"].includes(d.target))throw Error("Choose an edge or vertex finish, not faces.");
      if(!d.edges.length)throw Error("Select at least one solid edge or vertex.");
      if(d.edges.some(k=>!(d.target==="vertex"?verts:ids).has(k)))throw Error("Selection contains an unknown CAD key.");
      if(!chosen.size&&d.target!=="vertex")throw Error("Select at least one solid edge.");
      const scope=d.bodyKey===undefined?null:bodies.find(b=>b.key===d.bodyKey);
      if(d.bodyKey!==undefined){
        if(d.revision!==revision||!scope)throw Error("Body scope is stale or unknown; select from the current committed model.");
        const entities=d.target==="vertex"?d.edges.map(k=>verts.get(k)):d.edges.map(k=>edgeInfo.get(ids.get(k)));
        if(entities.some(e=>e?.bodyKeys?.length!==1||e.bodyKeys[0]!==scope.key))
          throw Error("Selection is not exclusive to the chosen body.");
      }
      if(d.mode==="flatillet"&&d.target!=="vertex")throw Error("Flatillet requires a vertex selection.");
      if(d.angle!==undefined&&(!Number.isFinite(d.angle)||d.angle<=0||d.angle>=90||![0,1].includes(d.side??0)))
        throw Error("Choose a chamfer angle between 0° and 90°.");
      if(d.clamp){
        const vertices=new Set(d.edges.map(k=>verts.get(k)?.id));
        const local=[...edgeInfo.values()].filter(e=>d.target==="vertex"?e.tips?.some(t=>vertices.has(t.id)):chosen.has(e.edgeId));
        const lengths=local.map(e=>e.length).filter(n=>n>0);
        if(lengths.length)d={...d,size:Math.min(d.size,Math.min(...lengths)*.45),radius:Math.min(d.radius,Math.min(...lengths)*.45)};
      }
      let s,m;
      try{
        s=d.target==="vertex"?vertexEdit(d.edges,d):d.mode==="chamfillet"?bevelEdit(chosen,d.size,d.radius,d.angle,d.side):
          d.mode==="chamfer"&&d.angle!==undefined&&d.angle!==45?bevelEdit(chosen,d.size,0,d.angle,d.side):
          shape[d.mode](e=>chosen.has(e.hashCode)?d.size:null);
        if(s.isSame(shape))throw Error("No change");
        validate(s);if(scope)assertUntouchedBodies(s,scope);m=read(s);
      }catch(e){s?.delete();throw Error("No valid "+d.mode+". "+((scope||d.target==="vertex")&&e instanceof Error?e.message:"Try a smaller value or fewer edges."));}
      if(op==="preview"){s.delete();m.revision=null;return{model:m,usedSize:d.size};}
      record(request,d,m);return {...select(s,m),usedSize:d.size};
    }
    if(op==="restore"){
      if(d.revision!==revision)throw Error("History selection is stale; use the current committed model.");
      if(!Number.isInteger(d.step)||d.step<firstStep||d.step>firstStep+past.length+future.length)
        throw Error("History checkpoint is not retained.");
      return moveHistory(d.step);
    }
    if(op==="undo"||op==="redo"){
      if(!(op==="undo"?past:future).length)return{};
      return moveHistory(firstStep+past.length+(op==="undo"?-1:1));
    }
    if(op==="exportBody"||op==="meshBody"){
      if(d.revision!==revision||!Number.isInteger(d.bodyKey))
        throw Error("Body export selection is stale or unknown.");
      const scope=bodies.find(b=>b.key===d.bodyKey);
      if(!scope||bodies.filter(b=>b.id===scope.id).length!==1)
        throw Error("Body export selection is stale or ambiguous.");
      // Find the exact native solid location and identity, not a mesh or a
      // bounding-box crop. Keep the whole committed shape and history intact.
      const solids=[...iterTopo(shape.wrapped,"solid")];
      try{
        const matches=solids.filter(s=>hash(s)===scope.id);
        if(matches.length!==1)throw Error("Body export identity could not be resolved.");
        solids.splice(solids.indexOf(matches[0]),1);
        const part=castAndDelete(matches[0]);
        try{
          validate(part);
          const volume=Math.abs(measureVolume(part));
          if(!Number.isFinite(volume)||Math.abs(volume-scope.volume)>Math.max(1e-7,scope.volume*1e-9))
            throw Error("Body export volume does not match the selected native solid.");
          if(op==="meshBody"){
            // Tessellate the exact native solid at current display quality.
            // Never use cropped view triangles or alter the committed shape.
            const m=part.mesh(options),positions=Float32Array.from(m.vertices),triangles=Uint32Array.from(m.triangles);
            if(!positions.length||positions.length%3||!triangles.length||triangles.length%3||
               triangles.length>1500000||positions.some(x=>!Number.isFinite(x))||
               triangles.some(i=>i>=positions.length/3))throw Error("The scoped native mesh is empty, invalid or too large.");
            return {mesh:{positions,triangles},revision,bodyKey:scope.key,volume};
          }
          return {file:await part.blobSTEP(),revision,bodyKey:scope.key,volume};
        }finally{part.delete();}
      }finally{solids.forEach(s=>s.delete());}
    }
    if(op==="export")return{file:await shape.blobSTEP()};
    throw Error("Unknown command.");
  }
  let queue=Promise.resolve(),closed=false;
  return Object.freeze({
    execute(op,data={}){
      if(closed)return Promise.reject(Error("This CAD session is closed."));
      if(op==="open"&&(data.file instanceof ArrayBuffer||data.file instanceof Uint8Array)){
        if(data.file.byteLength>32*1024*1024)return Promise.reject(Error("Supply STEP bytes up to 32 MiB."));
        data={...data,file:new Uint8Array(data.file instanceof ArrayBuffer?new Uint8Array(data.file):data.file)};
      }
      if(op==="measure")data={...data,keys:Array.isArray(data.keys)?[...data.keys]:[],
        ...(data.refs===undefined?{}:{refs:Array.isArray(data.refs)?data.refs.map(r=>r&&{target:r.target,key:r.key}):null})};
      if(op==="thickness")data={revision:data.revision,origin:Array.isArray(data.origin)?[...data.origin]:null,direction:Array.isArray(data.direction)?[...data.direction]:null};
      if(op==="section"||op==="exportSection")data={...data,...(Array.isArray(data.normal)?{normal:[...data.normal]}:{})};
      if(op==="exportBody"||op==="meshBody")data={revision:data.revision,bodyKey:data.bodyKey};
      if(op==="previewSplit"||op==="split")data={revision:data.revision,bodyKey:data.bodyKey,axis:data.axis,offset:data.offset};
      if(op==="bodyOverlap"||op==="matingContact")data={revision:data.revision,keys:Array.isArray(data.keys)?[...data.keys]:null};
      if(op==="edit"||op==="preview")data={...data,edges:Array.isArray(data.edges)?[...data.edges]:[]};
      const job=queue.then(async()=>{
        const result=await run(op,data);
        if(result.model)Object.assign(result.model,{undo:past.length,redo:future.length,history:history()});
        return result;
      });
      queue=job.then(()=>{},()=>{});
      return job;
    },
    dispose(){
      if(closed)return queue;
      closed=true;
      queue=queue.then(()=>{shape?.delete();shape=undefined;clear(past);clear(future);pastOps.length=0;futureOps.length=0;ids.clear();verts.clear();faceInfoByKey.clear();edgeInfo.clear();});
      return queue;
    }
  });
}
