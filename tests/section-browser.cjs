// SPDX-License-Identifier: AGPL-3.0-only
// node tests/section-browser.cjs path/to/playwright-core path/to/chromium
const assert=require("node:assert/strict"),fs=require("node:fs/promises"),path=require("node:path"),{pathToFileURL}=require("node:url");
const {chromium}=require(path.resolve(process.argv[2]));
(async()=>{
  const {createStepSession}=await import("../src/session.js"),{makeBox,makeCylinder,makeCompound,importSTEP}=await import("replicad");
  const native=await createStepSession(await fs.readFile(require.resolve("replicad-opencascadejs/wasm")));
  const box=makeBox([-6,-4,-2],[6,4,2]),hole=makeCylinder(2,8,[0,0,-4]),part=box.cut(hole);
  box.delete();hole.delete();let data,stock;try{data=Buffer.from(await (await part.blobSTEP()).arrayBuffer());stock=(await native.execute("open",{file:data})).model;}finally{part.delete();}
  const browser=await chromium.launch({executablePath:process.argv[3],headless:true,args:["--enable-unsafe-swiftshader","--use-angle=swiftshader","--disable-background-networking"]});
  try{
    const context=await browser.newContext({offline:true,acceptDownloads:true,viewport:{width:1250,height:900}}),page=await context.newPage();
    const errors=[],network=[];page.on("pageerror",e=>errors.push(e.message));page.on("request",r=>{if(/^https?:/.test(r.url()))network.push(r.url());});
    const q=s=>page.locator(s),wait=t=>page.waitForFunction(t=>document.querySelector("#status").textContent.includes(t),t,{timeout:20000});
    await page.goto(pathToFileURL(path.resolve(__dirname,"../dist/stepsculpt.html")).href);
    await q("#file").setInputFiles({name:"section-plate.step",mimeType:"application/step",buffer:data});await wait("STEP solid ready");
    const metric=await q("#metrics").textContent();assert(await q("#undo").isDisabled());assert(await q("#section-export").isDisabled());
    await q("#view-direction").selectOption("top");
    assert.equal(await q("#section-offset").inputValue(),"0");
    await q("#section-run").click();await wait("Native section ready");
    assert.match(await q("#section-facts").textContent(),/5 native section edges · 52.5664 mm/);assert.match(await q("#section-facts").textContent(),/83.4336 mm² native plane intersection area/);await page.screenshot({path:path.join(require("os").tmpdir(),"steps2101-section-area.png")});
    assert(await q("#section-export").isEnabled());
    const curveDownload=page.waitForEvent("download");await q("#section-export").click();const curveFile=await curveDownload;
    await wait("Exported native STEP contour curves only");assert.equal(curveFile.suggestedFilename(),"section-plate-section-curves.step");
    const curveData=await fs.readFile(await curveFile.path()),curves=await importSTEP(new Blob([curveData]));
    try{
      const edges=curves.edges,faces=curves.faces;
      try{assert.equal(faces.length,0);assert.equal(edges.length,5);assert.equal(edges.filter(e=>e.geomType==="CIRCLE").length,1);
        assert(Math.abs(edges.reduce((sum,e)=>sum+e.length,0)-(40+4*Math.PI))<1e-6);
        for(const e of edges){const p=e.pointAt(.5);try{assert(Math.abs(p.toTuple()[2])<1e-6);}finally{p.delete();}}
      }finally{edges.forEach(e=>e.delete());faces.forEach(f=>f.delete());}
    }finally{curves.delete();}
    assert.equal(await q("#metrics").textContent(),metric);assert(await q("#undo").isDisabled());
    assert(await q("#select-face").isDisabled());assert(await q("#apply").isDisabled());assert(await q("#preview").isDisabled());assert(await q("#edge-list").isDisabled());
    const canvas=q("#view canvas"),bounds=await canvas.boundingBox();await canvas.click({position:{x:bounds.width/2+30,y:bounds.height/2}});
    assert.match(await q("#count").textContent(),/^0 selected/);
    await q("#view-direction").selectOption("perspective");await page.waitForTimeout(350);const neg=await canvas.screenshot({path:path.join(require("os").tmpdir(),"steps2101-section-negative.png")});await q("#section-flip").check();await page.waitForTimeout(350);
    const pos=await canvas.screenshot({path:path.join(require("os").tmpdir(),"steps2101-section-positive.png")});assert(!neg.equals(pos),"flipping the kept half must change the rendered cutaway");
    assert.equal(await q("#metrics").textContent(),metric);assert(await q("#undo").isDisabled());
    const download=page.waitForEvent("download");await q("#save").click();const exported=await download;
    const out=await fs.readFile(await exported.path());const re=(await native.execute("open",{file:out})).model;assert(Math.abs(re.volume-stock.volume)<1e-6);assert.equal(re.faces.length,stock.faces.length);
    await q("#section-axis").selectOption("x");assert.equal(await q("#section-facts").textContent(),"");assert(await q("#section-exit").isDisabled());assert(await q("#section-export").isDisabled());
    await q("#section-run").click();await wait("Native section ready");assert.match(await q("#section-facts").textContent(),/8 native section edges · 24.0000 mm/);assert.match(await q("#section-facts").textContent(),/16.0000 mm² native plane intersection area/);
    await q("#section-offset").fill("20");assert.equal(await q("#section-facts").textContent(),"");
    await q("#section-run").click();await wait("Native section ready");assert.match(await q("#section-facts").textContent(),/0 native section edges · 0.0000 mm total curve length · no section curves/);assert.match(await q("#section-facts").textContent(),/0.0000 mm² native plane intersection area/);assert(await q("#section-export").isDisabled());
    await q("#section-exit").click();assert(await q("#section-exit").isDisabled());assert(await q("#section-export").isDisabled());assert(await q("#select-face").isEnabled());
    await q("#section-axis").selectOption("z");await q("#section-run").click();await wait("Native section ready");
    await page.getByText("Display and export",{exact:true}).click();await q("#detail").selectOption(".15");await wait("Display detail updated");assert.equal(await q("#section-facts").textContent(),"");assert(await q("#section-exit").isDisabled());
    assert.equal(await q("#metrics").textContent(),metric);assert(await q("#undo").isDisabled());
    await q("#select-face").click();await q("#view-direction").selectOption("top");await canvas.click({position:{x:bounds.width/2+140,y:bounds.height/2}});assert.match(await q("#count").textContent(),/^1 selected/);
    // Separate body sum is explicit, not an assembly-union measurement.
    const a=makeBox([0,0,0],[4,4,4]),b=makeBox([7,0,0],[11,4,4]),compound=makeCompound([a,b]);a.delete();b.delete();
    let assembly;try{assembly=Buffer.from(await (await compound.blobSTEP()).arrayBuffer());}finally{compound.delete();}
    await q("#file").setInputFiles({name:"section-two-bodies.step",mimeType:"application/step",buffer:assembly});await wait("STEP solid ready");
    await q("#section-axis").selectOption("z");await q("#section-run").click();await wait("Native section ready");
    const bodyFacts=await q("#section-facts").textContent();
    assert.match(bodyFacts,/32.0000 mm² native plane intersection area \(sum of body areas; overlap counts separately\)/);
    assert.match(bodyFacts,/Body 1: 16.0000 mm²/);assert.match(bodyFacts,/Body 2: 16.0000 mm²/);
    await page.screenshot({path:path.join(require("os").tmpdir(),"steps2101-section-bodies.png")});
    assert.deepEqual(errors,[]);assert.deepEqual(network,[]);await context.close();
    console.log("Offline native section browser: bore contours, X/Z slices, flips, empty, guards, re-opened export, remesh, native contour STEP download and pick restoration passed.");
  }finally{await browser.close();await native.dispose();}
})().catch(e=>{console.error(e);process.exitCode=1});
