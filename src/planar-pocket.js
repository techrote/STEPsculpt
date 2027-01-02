// SPDX-License-Identifier: AGPL-3.0-only
// Deterministic face-local U/V for a proven native rectangular wire. Choose
// whichever side aligns most with world X, then Y, then Z; the signed U axis
// points toward the first nonzero positive component. V = outward normal x U.
// This remains stable under native wire order reversal and STEP reimport.
export function rectanglePocketFrame(r,normal){
  if(!r||!normal)return null;
  const canonical=raw=>raw.map(x=>x*(raw.find(v=>Math.abs(v)>1e-7)<0?-1:1));
  const [a,b]=[canonical(r.u),canonical(r.v)],compare=(x,y)=>{
    for(let i=0;i<3;i++){const d=Math.abs(x[i])-Math.abs(y[i]);if(Math.abs(d)>1e-7)return d;}
    // At exactly 45 degrees, canonical signed components break the tie.
    for(let i=0;i<3;i++){const d=x[i]-y[i];if(Math.abs(d)>1e-7)return d;}
    return 0;
  };
  const first=compare(a,b)>=0,u=first?a:b;
  const v=[normal[1]*u[2]-normal[2]*u[1],normal[2]*u[0]-normal[0]*u[2],normal[0]*u[1]-normal[1]*u[0]];
  return {center:r.center,width:first?r.width:r.height,height:first?r.height:r.width,u,v};
}
