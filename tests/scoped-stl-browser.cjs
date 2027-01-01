// SPDX-License-Identifier: AGPL-3.0-only
// node tests/scoped-stl-browser.cjs <playwright-core dir> <fixture.step> <Chrome executable>
const assert=require("node:assert/strict"),path=require("node:path"),fs=require("node:fs/promises"),{pathToFileURL}=require("node:url");
const [dep,fixture,executablePath]=process.argv.slice(2),{chromium}=require(path.resolve(dep));
function audit(buffer,binary){
 const vertices=[];
 if(binary){
  const n=buffer.readUInt32LE(80);assert.equal(buffer.length,84+50*n);
  for(let i=0;i<n;i++)for(let j=0;j<3;j++)vertices.push([0,1,2].map(k=>buffer.readFloatLE(84+i*50+12+j*12+k*4)));
 }else for(const m of buffer.toString().matchAll(/vertex\s+([^\n]+)/g))vertices.push(m[1].trim().split(/\s+/).map(Number));
 assert.ok(vertices.length>0&&vertices.length%3===0);
 const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];let vol=0;
 for(const v of vertices)for(let j=0;j<3;j++){assert.ok(Number.isFinite(v[j]));min[j]=Math.min(min[j],v[j]);max[j]=Math.max(max[j],v[j]);}
 for(let i=0;i<vertices.length;i+=3){const [a,b,c]=vertices.slice(i,i+3);vol+=(a[0]*(b[1]*c[2]-b[2]*c[1])+a[1]*(b[2]*c[0]-b[0]*c[2])+a[2]*(b[0]*c[1]-b[1]*c[0]))/6;}
 return {min,max,vol:Math.abs(vol),triangles:vertices.length/3};
}
const bounds=(r,a,b)=>{r.min.forEach((v,i)=>assert.ok(Math.abs(v-a[i])<.1));r.max.forEach((v,i)=>assert.ok(Math.abs(v-b[i])<.1));};
(async()=>{
 const browser=await chromium.launch({executablePath,headless:true,args:["--enable-unsafe-swiftshader","--use-angle=swiftshader","--disable-background-networking"]});
 try{
 const ctx=await browser.newContext({offline:true,acceptDownloads:true,viewport:{width:1250,height:900}}),page=await ctx.newPage(),net=[],errors=[];
 page.on("request",r=>{if(/^https?:/.test(r.url()))net.push(r.url())});page.on("pageerror",e=>errors.push(e.message));
 await page.goto(pathToFileURL(path.resolve(__dirname,"../dist/stepsculpt.html")).href);
 const q=s=>page.locator(s),wait=t=>page.waitForFunction(t=>document.querySelector("#status").textContent.includes(t),t,{timeout:30000});
 assert.equal(await q("#stl-body").count(),1);assert.ok(await q("#stl-body").isDisabled());
 await q("#file").setInputFiles(fixture);await wait("STEP solid ready");
 const initial=await q("#metrics").textContent();assert.match(initial,/2 bodies/);assert.ok(await q("#stl-body").isDisabled());
 const opts=await q("#body-filter option").evaluateAll(o=>o.map(e=>[e.value,e.textContent]));const plate=opts.find(([k,s])=>s.includes("1,458.63"))[0],pin=opts.find(([k,s])=>s.includes("351.86"))[0];
 await q("#body-filter").selectOption(plate);assert.ok(await q("#stl-body").isEnabled());
 const rim=await q("#edge-list option").evaluateAll(o=>o.find(e=>e.textContent.includes("bore \u00d86.00"))?.value);assert.ok(rim);
 await q("#edge-list").selectOption(rim);await q("#size").fill("0.3");await q("#preview").click();await wait("Preview only");assert.ok(await q("#stl-body").isDisabled());
 await q("#preview").click();await wait("Preview dismissed");
 await q("#section-offset").fill("2");await q("#section-run").click();await page.waitForFunction(()=>!document.querySelector("#section-exit").disabled);
 assert.ok(await q("#stl-body").isDisabled());await q("#section-exit").click();
 const get=async id=>{const [d]=await Promise.all([page.waitForEvent("download"),q(id).click()]);return [d.suggestedFilename(),await fs.readFile(await d.path())]};
 await q("details > summary").filter({hasText:"Display and export"}).click(); const p1=await get("#stl-body");await wait("Full STEP and STL remain unchanged");assert.match(p1[0],/-body-\d+\.stl$/);
 const p=audit(p1[1],true);bounds(p,[0,0,0],[20,16,5]);assert.ok(Math.abs(p.vol-(1600-45*Math.PI))<15);
 await q("#body-isolate").click();const p2=await get("#stl-body");assert.deepEqual(p2[1],p1[1]);
 const full=audit((await get("#stl"))[1],true);bounds(full,[0,0,0],[34,16,19]);assert.ok(full.vol>p.vol+330);
 await q("#body-isolate").click();await q("#body-filter").selectOption(pin);await q("#stl-encoding").selectOption("ascii");
 const c=audit((await get("#stl-body"))[1],false);bounds(c,[26,4,12],[34,12,19]);assert.ok(Math.abs(c.vol-112*Math.PI)<8);
 await q("#detail").selectOption(".01");await wait("Display detail updated");
 const f=audit((await get("#stl-body"))[1],false);bounds(f,[26,4,12],[34,12,19]);assert.ok(f.triangles>c.triangles);
 assert.ok(await q("#undo").isDisabled());assert.match(await q("#metrics").textContent(),/2 bodies/);
 await q("#body-filter").selectOption("");assert.ok(await q("#stl-body").isDisabled());
 const step=await get("#save");await q("#file").setInputFiles({name:"roundtrip.step",mimeType:"application/step",buffer:step[1]});await wait("STEP solid ready");assert.match(await q("#metrics").textContent(),/2 bodies/);
 assert.deepEqual(net,[]);assert.deepEqual(errors,[]);
 console.log(JSON.stringify({plate:p,full,pin:c,fine:f,network:net.length,pageErrors:errors.length}));
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
