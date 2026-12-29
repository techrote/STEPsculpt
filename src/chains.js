// SPDX-License-Identifier: AGPL-3.0-only
export function traceChain(edges, seed, {turn=60,limit=128,reach=0,both=true,branch=true,crease=0}={}) {
  const start=edges.find(e=>e.key===seed);
  if(!start)return [];
  const vertices=new Map(), seen=new Set([seed]);
  for(const edge of edges)if(edge===start||!crease||(edge.crease??0)>=crease)for(const [end,v] of (edge.tips??[]).entries()){
    if(!vertices.has(v.id))vertices.set(v.id,[]);
    vertices.get(v.id).push({edge,end,v});
  }
  function walk(end){
    let edge=start, distance=start.length/2;
    while(seen.size<limit){
      const tip=edge.tips?.[end];if(!tip)break;
      const ranked=(vertices.get(tip.id)??[]).filter(c=>!seen.has(c.edge.key))
        .map(c=>({...c,score:-tip.dir.reduce((sum,x,i)=>sum+x*c.v.dir[i],0)}))
        .filter(c=>c.score>=Math.cos(turn*Math.PI/180)-1e-10)
        .sort((a,b)=>b.score-a.score);
      if(!ranked.length||(branch&&ranked.length>1)||ranked[1]?.score>=ranked[0].score-1e-7)break;
      const next=ranked[0];if(reach&&distance+next.edge.length>reach+1e-8)break;
      edge=next.edge;distance+=edge.length;end=1-next.end;seen.add(edge.key);
    }
  }
  walk(1);if(both)walk(0);
  return [...seen];
}

export function traceVertexChain(edges,vertices,seed,settings={}) {
  const v=vertices.find(v=>v.key===seed);
  if(!v)return [];
  const incident=edges.filter(e=>e.tips?.some(t=>t.id===v.id)&&
    (!settings.crease||(e.crease??0)>=settings.crease));
  if(incident.length>2&&settings.branch)return [seed];
  const byId=new Map(vertices.map(v=>[v.id,v.key])),byKey=new Map(edges.map(e=>[e.key,e]));
  const keys=new Set([seed]);
  for(const edge of incident.slice(0,settings.both===false?1:2))
    for(const id of traceChain(edges,edge.key,settings))
      for(const tip of byKey.get(id)?.tips??[])if(keys.size<(settings.limit??128)+1&&byId.has(tip.id))keys.add(byId.get(tip.id));
  return [...keys];
}
