// SPDX-License-Identifier: AGPL-3.0-only
// Inspection consumes only analytic metadata extracted from the current B-rep.
// The display tessellation is used to locate a face, never to calculate dimensions.
// Shared and unclassified entities are visible in global mode but deliberately
// excluded from a single-body selection so they cannot be mistaken for exclusive stock.
export function inBody(entity,bodyKey){
  return bodyKey==null || (entity.bodyKeys?.length===1 && entity.bodyKeys[0]===bodyKey);
}
export function boundaryKeys(model, chosen, kind) {
  if(!model || !chosen.size)return [];
  if (kind === "patch") {
    const byKey=new Map(model.edges.map(e=>[e.key,e])), counts=new Map();
    const faces=model.faces.filter(f=>chosen.has(f.key));
    if(faces.length!==chosen.size)return [];
    for(const face of faces){
      if(!face.wires?.length)return [];
      const local=new Set();
      for(const wire of face.wires){
        if(!wire.complete)return [];
        for(const key of wire.edges){
          const edge=byKey.get(key);
          if(!edge||local.has(key)||edge.bodyKeys?.length!==1||
            face.bodyKeys?.length!==1||edge.bodyKeys[0]!==face.bodyKeys[0])return [];
          local.add(key);
          // A native parametric seam has one incident face and is not a
          // geometric perimeter. Other seam configurations are ambiguous.
          if(edge.seam){if(edge.adjacentFaceCount!==1)return [];continue;}
          if(edge.adjacentFaceCount!==2)return [];
          counts.set(key,(counts.get(key)??0)+1);
        }
      }
    }
    if([...counts.values()].some(n=>n>2))return [];
    return [...counts].filter(([,count])=>count===1).map(([key])=>key);
  }
  const valid = new Set(model.edges.map(e => e.key)), found = new Set();
  for (const face of model.faces.filter(f => chosen.has(f.key))) {
    if (!face.wires) return [];
    for (const wire of face.wires) {
      if (kind !== "all" && wire.outer !== (kind === "outer")) continue;
      // Refuse a partial boundary rather than silently preparing only part of
      // the requested CAD wire set for a following modification.
      if (!wire.complete || wire.edges.some(key => !valid.has(key))) return [];
      for (const key of wire.edges) found.add(key);
    }
  }
  return [...found];
}

// Expand from a single recognized opening along its actual native entrance
// face. Opposite rims, split/coplanar but disconnected faces, different
// diameters, blind/through mismatch and other bodies are deliberately excluded.
export function matchingBoreKeys(model,seedKey,bodyKey=null){
  if(!Number.isInteger(model?.revision))return [];
  const byKey=new Map(model.edges.map(e=>[e.key,e])),seed=byKey.get(seedKey);
  const eligible=e=>e?.bore&&e.bodyKeys?.length===1&&inBody(e,bodyKey)&&
    e.kind==="CIRCLE"&&e.closed&&!e.seam&&Number.isFinite(e.radius)&&
    Number.isFinite(e.bore.diameter)&&Array.isArray(e.bore.axis)&&
    e.bore.axis.length===3&&e.bore.axis.every(Number.isFinite);
  if(!eligible(seed))return [];
  const rims=f=>(f.wires??[]).filter(w=>!w.outer&&w.complete&&w.edges.length===1).map(w=>w.edges[0]);
  const faces=model.faces.filter(f=>f.kind==="PLANE"&&f.bodyKeys?.length===1&&
    f.bodyKeys[0]===seed.bodyKeys[0]&&rims(f).includes(seedKey));
  if(faces.length!==1)return [];
  const keys=rims(faces[0]).filter(key=>{
    const e=byKey.get(key);
    return eligible(e)&&e.bodyKeys[0]===seed.bodyKeys[0]&&e.bore.kind===seed.bore.kind&&
      Math.abs(e.radius-seed.radius)<=1e-6&&
      Math.hypot(...e.bore.axis.map((x,i)=>x-seed.bore.axis[i]))<=1e-6;
  });
  return [...new Set(keys)].sort((a,b)=>a-b);
}

export function selectionFacts(model, chosen, target) {
  if (!model || !chosen.size) return [];
  const fits = collection => collection.filter(g => chosen.has(g.key));
  const fmt = n => Number(n.toFixed(4)).toLocaleString(undefined,{maximumFractionDigits:4});
  const size = (n, u) => fmt(n) + " " + u;
  const point = v => v.map(fmt).join(", ");
  // Coordinate calculations use native analytic data in mm. For parallel tests,
  // compare cross-product norm, not rounded display angles.
  const dot=(a,b)=>a.reduce((sum,n,i)=>sum+n*b[i],0);
  const sub=(a,b)=>a.map((n,i)=>n-b[i]);
  const unit=v=>{const l=Math.hypot(...v);return v.map(n=>n/l);};
  const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
  const parallel=(a,b)=>Math.hypot(...cross(unit(a),unit(b)))<=1e-8;
  const facts = [];
  const selected=fits(target==="face"?model.faces:target==="vertex"?model.vertices:model.edges);
  const bodies=[...new Set(selected.flatMap(e=>e.bodyKeys??[]))].sort((a,b)=>a-b);
  if(bodies.length)facts.push("Bodies: "+bodies.join(", "));
  if(selected.some(e=>(e.bodyKeys?.length??0)>1))facts.push("Shared body topology");
  if(selected.some(e=>e.bodyKeys?.length===0))facts.push("Unclassified topology");
  if (target === "face") {
    const faces = fits(model.faces);
    if (faces.every(f => Number.isFinite(f.area))) facts.push("Selected area: " + size(faces.reduce((s,f)=>s+f.area,0),"mm²"));
    if (faces.length === 1) {
      const f = faces[0];
      facts.push("Surface: " + (f.kind === "CYLINDRE" ? "CYLINDER" : f.kind ?? "unknown"));
      if (Number.isFinite(f.radius)) facts.push("Radius: " + size(f.radius,"mm"),"Diameter: " + size(2*f.radius,"mm"));
      if (f.normal) facts.push("Normal: " + point(f.normal));
      if (f.wires) facts.push("CAD wires: " + f.wires.filter(w=>w.outer).length + " outer, " + f.wires.filter(w=>!w.outer).length + " inner" + (f.wires.some(w=>!w.complete)?" · incomplete/unavailable boundary":""));
    }
    if (faces.length === 2 && faces.every(f=>f.normal)) {
      const [a,b] = faces.map(f=>f.normal);
      const cosine=a.reduce((s,x,i)=>s+x*b[i],0)/(Math.hypot(...a)*Math.hypot(...b));
      facts.push("Oriented normal angle: " + fmt(Math.acos(Math.max(-1,Math.min(1,cosine)))*180/Math.PI)+"°");
      if(faces.every(f=>f.kind==="PLANE"&&f.planeOrigin)&&parallel(a,b)){
        const distance=Math.abs(dot(sub(faces[1].planeOrigin,faces[0].planeOrigin),unit(a)));
        facts.push("Supporting plane separation: "+size(distance,"mm"));
        if(distance<=1e-6)facts.push("Coplanar supporting planes");
      }
    }
  } else if (target === "vertex") {
    const verts = fits(model.vertices);
    if (verts.length === 1) facts.push("XYZ: " + point(verts[0].point) + " mm");
    if (verts.length === 2) {
      const delta=verts[1].point.map((x,i)=>x-verts[0].point[i]);
      facts.push("Point distance: "+size(Math.hypot(...delta),"mm"),"Absolute XYZ span: "+point(delta.map(Math.abs))+" mm");
    }
  } else {
    const edges = fits(model.edges);
    if (edges.every(e=>Number.isFinite(e.length))) facts.push("Selected curve length: "+size(edges.reduce((s,e)=>s+e.length,0),"mm"));
    if (edges.length === 1) {
      const e = edges[0];
      facts.push("Curve: " + (e.kind ?? "unknown") + (e.closed ? " (closed)" : ""));
      if (Number.isFinite(e.radius)) facts.push("Radius: "+size(e.radius,"mm"),"Diameter: "+size(2*e.radius,"mm"));
      if (e.center) facts.push("Center: "+point(e.center)+" mm");
      if (Number.isFinite(e.crease)) facts.push("Face crease: "+fmt(e.crease)+"°");
      if(e.bore)facts.push(e.bore.kind==="blind"?"Recognized flat-bottom blind bore":"Recognized through-bore", "Bore depth: "+size(e.bore.depth,"mm"),"Inward axis: "+point(e.bore.axis));
      if(e.seam)facts.push("Parametric seam (not a physical chain continuation)");
      else if(e.closed)facts.push("Closed CAD ring");
      if(Number.isFinite(e.adjacentFaceCount))facts.push("Adjacent CAD faces: "+e.adjacentFaceCount);
    }
    if(edges.length===2&&edges.every(e=>e.kind==="CIRCLE"&&e.center)){
      const [a,b]=edges,delta=sub(b.center,a.center);
      facts.push("Circle center distance: "+size(Math.hypot(...delta),"mm"));
      if(a.axis&&b.axis&&parallel(a.axis,b.axis)){
        const axis=unit(a.axis),axial=Math.abs(dot(delta,axis)),offset=Math.hypot(...cross(delta,axis));
        facts.push("Circle axial separation: "+size(axial,"mm"),"Circle axis offset: "+size(offset,"mm"));
        if(offset<=1e-6)facts.push("Coaxial supporting circles");
      }
    }
    if (edges.length===2 && edges.every(e=>e.kind==="LINE"&&e.tips?.length===2)) {
      const [a,b]=edges.map(e=>e.tips[0].dir);
      const cosine=Math.abs(a.reduce((s,x,i)=>s+x*b[i],0))/(Math.hypot(...a)*Math.hypot(...b));
      if(Number.isFinite(cosine)) facts.push("Acute line angle: "+fmt(Math.acos(Math.max(0,Math.min(1,cosine)))*180/Math.PI)+"°");
      if(parallel(a,b)){
        const delta=sub(edges[1].tips[0].point,edges[0].tips[0].point);
        const offset=Math.hypot(...cross(delta,unit(a)));
        facts.push("Supporting line offset: "+size(offset,"mm"));
        if(offset<=1e-6)facts.push("Collinear supporting lines");
      }
    }
  }
  return facts;
}

// This is a presentation of the kernel's native B-rep witness, not a new
// distance calculation. Refuse a malformed or stale receipt before drawing.
export function clearanceDisplay(receipt, revision) {
  const {distance,points,solutions}=receipt??{};
  if(receipt?.revision!==revision||!Number.isFinite(distance)||distance<0||
    !Number.isInteger(solutions)||solutions<1||!Array.isArray(points)||points.length!==2||
    !points.every(p=>Array.isArray(p)&&p.length===3&&p.every(Number.isFinite)))
    throw Error("Native clearance receipt is invalid or stale.");
  const fmt=n=>Number(n.toPrecision(8)).toString();
  const gap=fmt(distance)+" mm";
  const center=points[0].map((n,i)=>n/2+points[1][i]/2);
  return {
    segment:points.flat(),
    center,
    label:gap+(distance===0?" · no positive gap":""),
    text:"Trimmed minimum: "+gap+" · witness "+points.map(p=>"("+p.map(fmt).join(", ")+")").join(" → ")+
      (solutions>1?" · one of "+solutions+" returned witnesses":"")+
      (distance===0?" · zero includes contact or intersection; not penetration depth":"")
  };
}
