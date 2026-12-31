// SPDX-License-Identifier: AGPL-3.0-only
// A native seam can be a real topological edge but is not a physical
// continuation. Closed analytic rings remain selectable as whole edges.
const usable=edge=>!edge.seam;
export function traceChainDetailed(edges, seed, {turn=60,limit=128,reach=0,both=true,branch=true,crease=0}={}) {
  const start=edges.find(e=>e.key===seed);
  if(!start)return {keys:[],stops:[{reason:"unknown-seed"}]};
  if(start.seam)return {keys:[seed],stops:[{reason:"seam",edge:seed}]};
  if(start.closed)return {keys:[seed],stops:[{reason:"closed-edge",edge:seed}]};
  const vertices=new Map(), seen=new Set([seed]),stops=[];
  for(const edge of edges)for(const [end,v] of (edge.tips??[]).entries()){
    if(!vertices.has(v.id))vertices.set(v.id,[]);
    vertices.get(v.id).push({edge,end,v});
  }
  function walk(end){
    const direction=end;
    let edge=start, distance=start.length/2;
    function stop(reason,tip,candidates=[]){stops.push({direction,reason,edge:edge.key,vertex:tip?.id,candidates});}
    while(true){
      const tip=edge.tips?.[end];
      if(!tip){stop("unsupported-endpoint");break;}
      if(edge!==start&&start.tips?.[1-direction]?.id===tip.id){stop("closed-loop",tip);break;}
      if(seen.size>=limit){stop("limit",tip);break;}
      const touching=(vertices.get(tip.id)??[]).filter(c=>!seen.has(c.edge.key));
      const ranked=touching.filter(c=>usable(c.edge)&&(!crease||(c.edge.crease??0)>=crease))
        .map(c=>({...c,score:-tip.dir.reduce((sum,x,i)=>sum+x*c.v.dir[i],0)}))
        .filter(c=>Number.isFinite(c.score)&&c.score>=Math.cos(turn*Math.PI/180)-1e-10)
        .sort((a,b)=>b.score-a.score||a.edge.key-b.edge.key);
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
export function traceVertexChainDetailed(edges,vertices,seed,settings={}) {
  const v=vertices.find(v=>v.key===seed);
  if(!v)return {keys:[],stops:[{reason:"unknown-seed"}]};
  const touching=edges.filter(e=>e.tips?.some(t=>t.id===v.id));
  const incident=touching.filter(e=>usable(e)&&(!settings.crease||(e.crease??0)>=settings.crease));
  // A vertex at a fork has no direction of travel, so there is no principled
  // best continuation even when "stop at branches" is disabled.
  if(incident.length>2||(settings.both===false&&incident.length>1))return {keys:[seed],stops:[{reason:"vertex-branch",vertex:v.id,candidates:incident.map(e=>e.key)}]};
  const byId=new Map(vertices.map(v=>[v.id,v.key])),byKey=new Map(edges.map(e=>[e.key,e]));
  const keys=new Set([seed]),stops=[];
  if(!incident.length)stops.push({reason:touching.some(e=>e.seam)?"seam-blocked":"end",vertex:v.id});
  for(const edge of incident.slice(0,settings.both===false?1:2)){
    // Start with the incident edge oriented away from the selected vertex.
    const directed=edge.tips[0].id===v.id?edge:{...edge,tips:[...edge.tips].reverse()};
    const result=traceChainDetailed(edges.map(e=>e.key===edge.key?directed:e),edge.key,{...settings,both:false});
    stops.push(...result.stops);
    for(const id of result.keys)
      for(const tip of byKey.get(id)?.tips??[])if(keys.size<(settings.limit??128)+1&&byId.has(tip.id))keys.add(byId.get(tip.id));
  }
  return {keys:[...keys],stops};
}
export function traceVertexChain(edges,vertices,seed,settings){return traceVertexChainDetailed(edges,vertices,seed,settings).keys;}
