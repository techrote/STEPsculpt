// SPDX-License-Identifier: AGPL-3.0-only
// A native seam can be a real topological edge but is not a physical
// continuation. Closed analytic rings remain selectable as whole edges.
const usable=edge=>!edge.seam;
function endpointIndex(edges){
  const vertices=new Map();
  for(const edge of edges)for(const [end,v] of (edge.tips??[]).entries()){
    if(!vertices.has(v.id))vertices.set(v.id,[]);
    vertices.get(v.id).push({edge,end,v});
  }
  return vertices;
}
function continuations(vertices,tip,seen,turn,crease){
  const touching=(vertices.get(tip.id)??[]).filter(c=>!seen.has(c.edge.key));
  const ranked=touching.filter(c=>usable(c.edge)&&(!crease||(c.edge.crease??0)>=crease))
    .map(c=>({...c,score:-tip.dir.reduce((sum,x,i)=>sum+x*c.v.dir[i],0)}))
    .filter(c=>Number.isFinite(c.score)&&c.score>=Math.cos(turn*Math.PI/180)-1e-10)
    .sort((a,b)=>b.score-a.score||a.edge.key-b.edge.key);
  return {touching,ranked};
}
export function traceChainDetailed(edges, seed, {turn=60,limit=128,reach=0,both=true,branch=true,crease=0}={}) {
  const start=edges.find(e=>e.key===seed);
  if(!start)return {keys:[],stops:[{reason:"unknown-seed"}]};
  if(start.seam)return {keys:[seed],stops:[{reason:"seam",edge:seed}]};
  if(start.closed)return {keys:[seed],stops:[{reason:"closed-edge",edge:seed}]};
  const vertices=endpointIndex(edges),seen=new Set([seed]),stops=[];
  function walk(end){
    const direction=end;
    let edge=start, distance=start.length/2;
    function stop(reason,tip,candidates=[]){stops.push({direction,reason,edge:edge.key,vertex:tip?.id,candidates});}
    while(true){
      const tip=edge.tips?.[end];
      if(!tip){stop("unsupported-endpoint");break;}
      if(edge!==start&&start.tips?.[1-direction]?.id===tip.id){stop("closed-loop",tip);break;}
      if(seen.size>=limit){stop("limit",tip);break;}
      const {touching,ranked}=continuations(vertices,tip,seen,turn,crease);
      const ids=ranked.map(c=>c.edge.key);
      if(!ranked.length){
        stop(touching.some(c=>c.edge.seam)?"seam-blocked":touching.length?"angle-or-crease":"end",tip,touching.map(c=>c.edge.key));break;
      }
      if(branch&&ranked.length>1){stop("branch",tip,ids);break;}
      if(ranked[1]?.score>=ranked[0].score-1e-7){stop("tie",tip,ids);break;}
      const next=ranked[0];if(reach&&distance+next.edge.length>reach+1e-8){stop("reach",tip,ids);break;}
      edge=next.edge;distance+=edge.length;end=1-next.end;seen.add(edge.key);
    }
  }
  walk(1);if(both&&!stops.some(x=>x.reason==="closed-loop"))walk(0);
  return {keys:[...seen],stops};
}
export function traceChain(edges,seed,settings){return traceChainDetailed(edges,seed,settings).keys;}
export function traceVertexChainDetailed(edges,vertices,seed,{turn=60,limit=128,reach=0,both=true,branch=true,crease=0}={}) {
  const v=vertices.find(v=>v.key===seed);
  if(!v)return {keys:[],stops:[{reason:"unknown-seed"}]};
  const touching=edges.filter(e=>e.tips?.some(t=>t.id===v.id));
  const incident=touching.filter(e=>usable(e)&&(!crease||(e.crease??0)>=crease));
  // An undirected fork has no principled best continuation. Never invent a
  // preferred start edge just because branch stopping is disabled.
  if(incident.length>2||(!both&&incident.length>1))return {keys:[seed],stops:[{reason:"vertex-branch",vertex:v.id,candidates:incident.map(e=>e.key)}]};
  const byId=new Map(vertices.map(v=>[v.id,v.key])),index=endpointIndex(edges);
  const keys=new Set([seed]),seen=new Set(),stops=[];
  if(!incident.length)stops.push({reason:touching.some(e=>e.seam)?"seam-blocked":touching.length?"angle-or-crease":"end",vertex:v.id,candidates:touching.map(e=>e.key)});
  for(const [direction,first] of incident.entries()){
    // Shared edge budget across both arms; a loop is traced exactly once.
    if(seen.has(first.key))continue;
    let edge=first,end=first.tips[0].id===v.id?0:1,distance=0;
    while(true){
      const from=edge.tips?.[end],tip=edge.tips?.[1-end];
      const stop=(reason,vertex=from?.id,candidates=[edge.key])=>stops.push({direction,reason,edge:edge.key,vertex,candidates});
      if(seen.size>=limit){stop("limit");break;}
      if(edge.closed){stop("closed-edge");break;}
      // Vertex reach starts at the selected vertex, not the seed edge's
      // midpoint. Never include a far endpoint beyond the configured path length.
      if(!from||!tip||!byId.has(tip.id)||!Number.isFinite(edge.length)||edge.length<0){stop("unsupported-endpoint");break;}
      if(reach&&distance+edge.length>reach+1e-8){stop("reach");break;}
      seen.add(edge.key);distance+=edge.length;
      const key=byId.get(tip.id),closed=keys.has(key);
      keys.add(key);
      if(closed){stop("closed-loop",tip.id,[]);break;}
      if(seen.size>=limit){stop("limit",tip.id,[]);break;}
      const {touching,ranked}=continuations(index,tip,seen,turn,crease);
      const ids=ranked.map(c=>c.edge.key);
      if(!ranked.length){stop(touching.some(c=>c.edge.seam)?"seam-blocked":touching.length?"angle-or-crease":"end",tip.id,touching.map(c=>c.edge.key));break;}
      if(branch&&ranked.length>1){stop("branch",tip.id,ids);break;}
      if(ranked[1]?.score>=ranked[0].score-1e-7){stop("tie",tip.id,ids);break;}
      edge=ranked[0].edge;end=ranked[0].end;
    }
  }
  return {keys:[...keys],stops};
}
export function traceVertexChain(edges,vertices,seed,settings){return traceVertexChainDetailed(edges,vertices,seed,settings).keys;}
