// SPDX-License-Identifier: AGPL-3.0-only
// Display-only filtering by committed native solid membership. Never derive CAD
// identity or export geometry from these triangles. Refuse incomplete ownership.
export function isolateBodyDisplay(model,key){
  const fail=()=>{throw Error("Cannot isolate this body: display topology has incomplete or shared ownership.");};
  if(!Number.isInteger(model?.revision)||!model.bodies?.some(b=>b.key===key))fail();
  const keys=new Set(model.bodies.map(b=>b.key)),{triangles,positions,lines}=model;
  if(!triangles?.length||triangles.length%3||!positions?.length||positions.length%3||!lines||lines.length%6)fail();
  const owned=e=>e.bodyKeys?.length===1&&keys.has(e.bodyKeys[0]);
  function ranges(groups,length,unit){
    let end=0,size=0;
    const chosen=[];
    for(const g of groups){
      if(!owned(g)||!Number.isInteger(g.start)||!Number.isInteger(g.count)||g.start!==end||
        g.start%unit||g.count%unit||g.count<0||g.start+g.count>length)fail();
      end=g.start+g.count;
      if(g.bodyKeys[0]===key){chosen.push({source:g.start,start:size,count:g.count,key:g.key});size+=g.count;}
    }
    if(end!==length||!size)fail();
    return {chosen,size};
  }
  if(!Array.isArray(model.faces)||!Array.isArray(model.edges))fail();
  const f=ranges(model.faces,triangles.length,3),e=ranges(model.edges,lines.length/3,2);
  const scopedTriangles=new Uint32Array(f.size),scopedLines=new Float32Array(e.size*3);
  for(const face of f.chosen)scopedTriangles.set(triangles.subarray(face.source,face.source+face.count),face.start);
  for(const edge of e.chosen)scopedLines.set(lines.subarray(edge.source*3,(edge.source+edge.count)*3),edge.start*3);
  const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
  for(const index of scopedTriangles){
    if(index>=positions.length/3)fail();
    for(let j=0;j<3;j++){
      const value=positions[index*3+j];
      if(!Number.isFinite(value))fail();
      min[j]=Math.min(min[j],value);max[j]=Math.max(max[j],value);
    }
  }
  return {triangles:scopedTriangles,lines:scopedLines,faces:f.chosen,min,max};
}
