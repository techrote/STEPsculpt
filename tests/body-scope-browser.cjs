// SPDX-License-Identifier: AGPL-3.0-only
// node tests/body-scope-browser.cjs path/to/playwright-core path/to/body-scope.step path/to/chromium
const assert=require("node:assert/strict");
const fs=require("node:fs/promises");
const path=require("node:path");
const {pathToFileURL}=require("node:url");
const [dep,fixture,executablePath,blindFixture]=process.argv.slice(2);
const {chromium}=require(path.resolve(dep));
(async()=>{
  const browser=await chromium.launch({executablePath,headless:true,args:["--enable-unsafe-swiftshader","--use-angle=swiftshader","--disable-background-networking"]});
  try{
    const ctx=await browser.newContext({offline:true,acceptDownloads:true,viewport:{width:1250,height:900}});
    const page=await ctx.newPage(),net=[],errors=[];
    page.on("request",r=>{if(/^https?:/.test(r.url()))net.push(r.url());});
    page.on("pageerror",e=>errors.push(e.message));
    await page.goto(pathToFileURL(path.resolve(__dirname,"../dist/stepsculpt.html")).href);
    const q=s=>page.locator(s),wait=t=>page.waitForFunction(t=>document.querySelector("#status").textContent.includes(t),t,{timeout:15000});
    const metric=()=>q("#metrics").textContent(),count=()=>q("#edge-list option").count();
    await q("#file").setInputFiles(fixture);await wait("STEP solid ready");
    const stock=await metric();assert.match(stock,/2 bodies/);assert.match(await q("#body-facts").textContent(),/2 solid bodies/);
    const options=await q("#body-filter option").evaluateAll(o=>o.map(e=>[e.value,e.textContent]));
    const keyA=options.find(([k,s])=>s.includes("1,458.63"))[0];
    const keyB=options.find(([k,s])=>s.includes("351.86"))[0];
    const all=await count();
    await q("#body-filter").selectOption(keyA);assert.match(await q("#body-facts").textContent(),/Exclusive selection/);
    const a=await count();
    await q("#all").click();assert.equal(await q("#count").textContent(),a+" selected");
    await q("#body-filter").selectOption(keyB);const b=await count();assert.equal(a+b,all);
    assert.equal(await q("#count").textContent(),"0 selected");
    const seam=await q("#edge-list option").evaluateAll(o=>o.find(e=>e.textContent.includes("seam"))?.value);
    assert.ok(seam);
    await q("#edge-list").selectOption(seam);await q("#extend").click();await wait("Selection extended");
    assert.match(await q("#chain-diagnostics").textContent(),/parametric seam/);
    assert.match(await q("#selection-facts").textContent(),/Parametric seam/);
    assert.equal(await q("#count").textContent(),"1 selected");
    // Frontmost geometric ray cast: scope excludes the detached cylindrical body.
    await q("#body-filter").selectOption(keyA);
    await q("#select-face").click();assert.equal(await count(),7);
    const canvas=q("#view canvas");
    const positions=await canvas.evaluate(canvas=>{
      const {width,height}=canvas.getBoundingClientRect(),c=[17,8,3.5];
      const n=v=>{const m=Math.hypot(...v);return v.map(x=>x/m);},cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
      const back=n([1,-1.4,1]),right=n(cross([0,0,1],back)),up=cross(back,right),f=1/Math.tan(21*Math.PI/180);
      return [[30,8,7],[4,4,5]].map(p=>{const d=p.map((x,i)=>x-c[i]),z=Math.hypot(...c)*3.4-dot(d,back);return {x:width/2+f*dot(d,right)*height/(2*z),y:height/2-f*dot(d,up)*height/(2*z)};});
    });
    await canvas.click({force:true,position:positions[0]});assert.equal(await q("#count").textContent(),"0 selected");
    await canvas.click({force:true,position:positions[1]});assert.equal(await q("#count").textContent(),"1 selected");
    assert.match(await q("#selection-facts").textContent(),/CAD wires: 1 outer, 1 inner/);
    await page.screenshot({path:"body-scope-proof.png"});
    await q("#inner-boundary").click();await wait("Selected 1 inner rim CAD edge");assert.match(await q("#selection-facts").textContent(),/Diameter: 6 mm/);
    assert.equal(await q("#body-filter").inputValue(),keyA);
    await q("details").last().locator("summary").click();await q("#detail").selectOption(".15");await wait("Display detail updated");
    assert.equal(await q("#body-filter").inputValue(),keyA);assert.equal(await q("#count").textContent(),"1 selected");
    await q("#size").fill(".4");await q("#preview").click();await wait("Preview only");assert.equal(await metric(),stock);
    await q("#apply").click();await wait("Chamfer applied");assert.notEqual(await metric(),stock);
    assert.equal(await q("#body-filter").inputValue(),"");assert.match(await metric(),/2 bodies/);
    const [download]=await Promise.all([page.waitForEvent("download"),q("#save").click()]);
    const file=await fs.readFile(await download.path());assert.match(file.toString(),/CONICAL_SURFACE/);
    const finished=await metric();
    await q("#undo").click();await wait("Previous solid restored");assert.equal(await metric(),stock);
    await q("#file").setInputFiles({name:"body-roundtrip.step",mimeType:"application/step",buffer:file});await wait("STEP solid ready");assert.equal(await metric(),finished);
    // Bore mode uses a current known native rim. Test both distinct parameter types.
    await q("#file").setInputFiles(fixture);await wait("STEP solid ready");
    const boreKeys=await q("#edge-list option").evaluateAll(o=>o.filter(e=>e.textContent.includes("bore Ø6.00")).map(e=>e.value));assert.equal(boreKeys.length,2);
    await q("#counterbore").click();assert.ok(await q("#apply").isDisabled());
    await q("#edge-list").selectOption(boreKeys[0]);assert.match(await q("#selection-facts").textContent(),/Bore depth: 5 mm/);
    await q("#size").fill("8");await q("#bore-depth").fill("1");await q("#preview").click();await wait("Depth: 1.000 mm");assert.equal(await metric(),stock);
    await q("#apply").click();await wait("Counterbore applied");assert.notEqual(await metric(),stock);
    await q("#undo").click();await wait("Previous solid restored");assert.equal(await metric(),stock);
    const rims=await q("#edge-list option").evaluateAll(o=>o.filter(e=>e.textContent.includes("bore Ø6.00")).map(e=>e.value));
    await q("#edge-list").selectOption(rims[1]);await q("#countersink").click();await q("#size").fill("8");await q("#bore-angle").fill("90");
    await q("#preview").click();await wait("Depth: 1.000 mm");await q("#apply").click();await wait("Countersink applied");
    const [sinkDownload]=await Promise.all([page.waitForEvent("download"),q("#save").click()]);assert.match((await fs.readFile(await sinkDownload.path())).toString(),/CONICAL_SURFACE/);
    if(blindFixture){
      await q("#file").setInputFiles(blindFixture);await wait("STEP solid ready");
      await page.waitForFunction(name=>document.querySelector("#filename").textContent===name,path.basename(blindFixture));
      const initial=await metric();
      const keys=await q("#edge-list option").evaluateAll(o=>o.filter(e=>e.textContent.includes("bore \u00d86.00")).map(e=>e.value));
      assert.equal(keys.length,1,"only the external blind opening is eligible");
      await q("#counterbore").click();assert.ok(await q("#apply").isDisabled());
      await q("#edge-list").selectOption(keys[0]);assert.match(await q("#selection-facts").textContent(),/flat-bottom blind bore/);
      assert.match(await q("#selection-facts").textContent(),/Bore depth: 3 mm/);
      await q("#size").fill("10");await q("#bore-depth").fill("3");await q("#preview").click();
      await wait("leave the original bore");assert.equal(await metric(),initial);assert.ok(await q("#undo").isDisabled());
      await q("#bore-depth").fill("1");await q("#preview").click();await wait("Depth: 1.000 mm");
      assert.equal(await metric(),initial);await page.screenshot({path:"blind-bore-preview.png"});
      await q("#apply").click();await wait("Counterbore applied");assert.notEqual(await metric(),initial);
      assert.equal(await q("#edge-list option").evaluateAll(o=>o.filter(e=>e.textContent.includes("bore \u00d8")).length),0,"shoulder cannot masquerade as an opening");
      await q("#undo").click();await wait("Previous solid restored");assert.equal(await metric(),initial);
      const [rim]=await q("#edge-list option").evaluateAll(o=>o.filter(e=>e.textContent.includes("bore \u00d86.00")).map(e=>e.value));
      await q("#edge-list").selectOption(rim);await q("#countersink").click();await q("#size").fill("10");await q("#bore-angle").fill("90");
      await q("#preview").click();await wait("Depth: 2.000 mm");assert.equal(await metric(),initial);
      await q("#apply").click();await wait("Countersink applied");assert.notEqual(await metric(),initial);
      const result=await metric();
      const [saved]=await Promise.all([page.waitForEvent("download"),q("#save").click()]);
      const bytes=await fs.readFile(await saved.path());assert.match(bytes.toString(),/CONICAL_SURFACE/);
      await q("#file").setInputFiles({name:"blind-roundtrip.step",mimeType:"application/step",buffer:bytes});
      await wait("STEP solid ready");assert.equal(await metric(),result);
      // The actual combined operation exposes both parameters and reports total depth.
      await q("#file").setInputFiles(blindFixture);await wait("STEP solid ready");
      const [seatRim]=await q("#edge-list option").evaluateAll(o=>o.filter(e=>e.textContent.includes("bore \u00d86.00")).map(e=>e.value));
      await q("#counterseat").click();await q("#edge-list").selectOption(seatRim);
      assert.equal(await q("#bore-depth").isVisible(),true);assert.equal(await q("#bore-angle").isVisible(),true);
      await q("#size").fill("10");await q("#bore-angle").fill("90");await q("#bore-depth").fill("1");await q("#preview").click();
      await wait("leave the original bore");assert.equal(await metric(),initial);assert.ok(await q("#undo").isDisabled());
      await q("#bore-depth").fill(".4");await q("#preview").click();await wait("Depth: 2.400 mm");assert.equal(await metric(),initial);
      await page.screenshot({path:"counterseat-preview.png"});
      await q("#apply").click();await wait("Counterseat applied");const seatResult=await metric();assert.notEqual(seatResult,initial);
      const [seatSave]=await Promise.all([page.waitForEvent("download"),q("#save").click()]);const seatBytes=await fs.readFile(await seatSave.path());
      assert.match(seatBytes.toString(),/CONICAL_SURFACE/);assert.match(seatBytes.toString(),/CYLINDRICAL_SURFACE/);
      await q("#undo").click();await wait("Previous solid restored");assert.equal(await metric(),initial);assert.ok(await q("#undo").isDisabled());
      await q("#file").setInputFiles({name:"seat-roundtrip.step",mimeType:"application/step",buffer:seatBytes});await wait("STEP solid ready");assert.equal(await metric(),seatResult);
      console.log("PASS: offline combined blind counterseat depth/refusal, preview, single undo, and exact STEP reimport");
      console.log("PASS: offline blind-bore opening recognition, depth rejection, preview, native application, undo and exact STEP reimport");
    }
    assert.deepEqual(net,[]);assert.deepEqual(errors,[]);
    console.log("PASS: offline Chromium scoped native list/All, parametric seam diagnostic, frontmost actual face picking, rim transfer, remesh scope, preview/apply/undo two-body STEP roundtrip, per-rim counterbore/countersink");
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
