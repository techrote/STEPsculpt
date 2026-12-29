// SPDX-License-Identifier: AGPL-3.0-only
import {createStepSession} from "./session.js";
let session;
self.onmessage=async({data:{id,op,data}})=>{
  try{
    let result;
    if(op==="init"){
      const z=Uint8Array.from(atob(data.wasm),c=>c.charCodeAt(0));
      const stream=new Blob([z]).stream().pipeThrough(new DecompressionStream("gzip"));
      const wasm=await new Response(stream).arrayBuffer();
      const next=await createStepSession(wasm);
      await session?.dispose();session=next;result={};
    }else{
      if(!session)throw Error("The CAD kernel is not ready.");
      result=await session.execute(op,data);
    }
    const m=result.model;
    self.postMessage({id,...result},m?[m.positions.buffer,m.normals.buffer,m.triangles.buffer,m.lines.buffer]:[]);
  }catch(e){self.postMessage({id,error:e instanceof Error?e.message:"The CAD kernel could not complete that request."});}
};
