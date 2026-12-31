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

export function selectionFacts(model, chosen, target) {
  if (!model || !chosen.size) return [];
  const fits = collection => collection.filter(g => chosen.has(g.key));
  const fmt = n => Number(n.toFixed(4)).toLocaleString(undefined,{maximumFractionDigits:4});
  const size = (n, u) => fmt(n) + " " + u;
  const point = v => v.map(fmt).join(", ");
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
    if (edges.length===2 && edges.every(e=>e.kind==="LINE"&&e.tips?.length===2)) {
      const [a,b]=edges.map(e=>e.tips[0].dir);
      const cosine=Math.abs(a.reduce((s,x,i)=>s+x*b[i],0))/(Math.hypot(...a)*Math.hypot(...b));
      if(Number.isFinite(cosine)) facts.push("Acute line angle: "+fmt(Math.acos(Math.max(0,Math.min(1,cosine)))*180/Math.PI)+"°");
    }
  }
  return facts;
}
