// SPDX-License-Identifier: AGPL-3.0-only
// node tests/browser.cjs path/to/playwright-core path/to/plain-cube.stp path/to/chromium
const assert=require("node:assert/strict");
const fs=require("node:fs/promises");
const {pathToFileURL}=require("node:url");
const path=require("node:path");
const [dep,cube,executablePath]=process.argv.slice(2);
const {chromium}=require(path.resolve(dep));
(async()=>{
  const browser=await chromium.launch({executablePath,headless:true,args:["--enable-unsafe-swiftshader","--use-angle=swiftshader","--disable-background-networking"]});
  try{
    const context=await browser.newContext({offline:true,acceptDownloads:true,viewport:{width:1150,height:800}});
    const page=await context.newPage(), network=[], errors=[]; page.on("console",m=>{if(m.type()==="error")console.log("BROWSER",m.text());}); page.on("pageerror",e=>console.log("PAGE",e.message));
    page.on("request",r=>{if(/^https?:/.test(r.url()))network.push(r.url());});
    page.on("pageerror",e=>errors.push(e.message));
    await page.goto(pathToFileURL(path.resolve(__dirname,"../dist/stepsculpt.html")).href);
    const qs=s=>page.locator(s);
    const wait=async text=>{console.log("waiting",text);try{await page.waitForFunction(t=>document.querySelector("#status").textContent.includes(t),text,{timeout:15000});}catch(e){console.log("STATUS",await page.locator("#status").textContent());throw e;}};
    const metric=async()=>qs("#metrics").textContent();
    const save=async()=>{
      const [d]=await Promise.all([page.waitForEvent("download"),qs("#save").click()]);
      const buffer=await fs.readFile(await d.path());return{buffer,name:d.suggestedFilename(),text:buffer.toString("utf8")};
    };
    const [picker]=await Promise.all([page.waitForEvent("filechooser"),qs("#open").click()]);
    await picker.setFiles(cube);await wait("STEP solid ready");
    const stock=await metric();assert.match(stock,/12 CAD edges · 1,000 mm³/);
    await qs("#edge-list").selectOption("1");
    await qs("#apply").click();await wait("Chamfer applied");
    const cut=await metric();assert.match(cut,/15 CAD edges · 998.75 mm³/);
    const chamfer=await save();assert.match(chamfer.text,/ISO-10303-21;[\s\S]*ADVANCED_FACE/);assert.match(chamfer.name,/-sculpted\.step$/);
    await qs("#undo").click();await wait("Previous solid restored");assert.equal(await metric(),stock);
    await qs("#redo").click();await wait("Edit restored");assert.equal(await metric(),cut);
    await qs("#undo").click();await wait("Previous solid restored");
    await qs("#fillet").click();await qs("#edge-list").selectOption("1");await qs("#apply").click();await wait("Fillet applied");
    const rounded=await metric();assert.match(rounded,/999\.4635 mm³/);
    const fillet=await save();assert.match(fillet.text,/CYLINDRICAL_SURFACE/,"fillet keeps an analytic cylinder, not a triangle shell");
    await qs("#file").setInputFiles({name:"roundtrip.stp",mimeType:"application/step",buffer:fillet.buffer});
    await wait("STEP solid ready");assert.equal(await metric(),rounded);
    await qs("#file").setInputFiles({name:"invalid.step",mimeType:"application/step",buffer:Buffer.from("nope")});
    await wait("Not a plain-text STEP");assert.equal(await metric(),rounded);
    await qs("#edge-list").selectOption("1");await qs("#size").fill("10000");await qs("#apply").click();
    await wait("No valid fillet");assert.equal(await metric(),rounded);
    const bytes=await fs.readFile(cube);
    await page.evaluate((input)=>{
      const t=new DataTransfer();t.items.add(new File([new Uint8Array(input)],"Drag.STEP"));
      document.querySelector("#view").dispatchEvent(new DragEvent("drop",{dataTransfer:t,bubbles:true,cancelable:true}));
    },[...bytes]);
    await wait("STEP solid ready");assert.equal(await metric(),stock);
    await qs("#chamfillet").click();await qs("#size").fill("0.5");await qs("#radius").fill("0.2");
    await qs("#edge-list").selectOption("1");
    await qs("#preview").click();await wait("Preview only");assert.equal(await metric(),stock);assert(await qs("#undo").isDisabled());
    await qs("#preview").click();await wait("Preview dismissed");
    await qs("#apply").click();await wait("Chamfillet applied");
    const blend=await metric();assert.notEqual(blend,stock);assert.notEqual(blend,cut);assert.notEqual(blend,rounded);
    const result=await save();assert.match(result.text,/CYLINDRICAL_SURFACE/);
    assert.equal((result.text.match(/CYLINDRICAL_SURFACE/g)||[]).length,2,"both bevel shoulders are analytic fillets");
    await qs("#file").setInputFiles({name:"blend.stp",mimeType:"application/step",buffer:result.buffer});
    await wait("STEP solid ready");assert.equal(await metric(),blend);
    await qs("#demo").click();await wait("Demo solid ready");const demo=await metric();
    await qs("#chamfer").click();await qs("#edge-list").selectOption("1");
    await qs("#extend").click();await wait("Selection extended to 1");
    // Project the midpoint of a front top demo edge with the initial fitted camera.
    const hit=await qs("#view canvas").evaluate(canvas=>{
      const r=canvas.getBoundingClientRect(),p=[15,0,15],c=[15,11,7.5];
      const n=v=>{const m=Math.hypot(...v);return v.map(x=>x/m);};
      const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
      const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
      const back=n([1,-1.4,1]),right=n(cross([0,0,1],back)),up=cross(back,right);
      const d=p.map((x,i)=>x-c[i]),z=Math.hypot(...c)*3.4-dot(d,back),f=1/Math.tan(21*Math.PI/180);
      return [r.x+r.width/2+f*dot(d,right)*r.height/(2*z),r.y+r.height/2-f*dot(d,up)*r.height/(2*z)];
    });
    await qs("#clear").click();await qs("#xray").click(); const canvas=qs("#view canvas"), bounds=await canvas.boundingBox(); await canvas.click({force:true,position:{x:hit[0]-bounds.x,y:hit[1]-bounds.y},modifiers:["Alt"]});
    await wait("Selected 1 connected CAD edge");assert.equal(await qs("#count").textContent(),"1 selected");
    await qs("#select-vertex").click();assert.equal(await qs("#edge-list option").count(),8);
    if(process.env.STEP_CORNER_SHOTS){
      const corner=await qs("#edge-list option").evaluateAll(list=>list
        .map(o=>({id:o.value,p:o.textContent.split("·").at(-1).split(",").map(Number)}))
        .sort((a,b)=>Math.hypot(a.p[0]-30,a.p[1],a.p[2]-15)-Math.hypot(b.p[0]-30,b.p[1],b.p[2]-15))[0]?.id);
      assert.ok(corner);await qs("#edge-list").selectOption(corner);
      for(const mode of ["chamfer","fillet","flatillet"]){
        await qs("#"+mode).click();await qs("#size").fill("3");
        if(mode==="flatillet")await qs("#radius").fill("0.55");
        await qs("#preview").click();await wait("Preview only");await page.screenshot({path:"corner-"+mode+".png"});
        await qs("#preview").click();await wait("Preview dismissed");
      }
    }
    await qs("#edge-list").selectOption("1");await qs("#size").fill("2");
    await qs("#flatillet").click();await qs("#radius").fill("0.15");await qs("#apply").click();await wait("Flatillet applied");
    assert.notEqual(await metric(),demo);
    await qs("#frame").click();await page.keyboard.press("Control+z");await wait("Previous solid restored");assert.equal(await metric(),demo);
    await qs("#frame").click();await page.keyboard.press("Control+Shift+z");await wait("Edit restored");
    await qs(".appearance summary").click();await qs("#theme").selectOption("light");await qs("#palette").selectOption("graphite");assert.equal(await qs("body").getAttribute("data-theme"),"light");await qs(".appearance summary").click();
    assert.equal(await qs("#xray").getAttribute("aria-pressed"),"true");
    await qs("details").last().locator("summary").click();
    await qs("#detail").selectOption(".01");await wait("Display detail updated");
    await qs("#stl-encoding").selectOption("ascii");
    const [stl]=await Promise.all([page.waitForEvent("download"),qs("#stl").click()]);
    assert.match((await fs.readFile(await stl.path(),"utf8")),/facet normal/);
    const [app]=await Promise.all([page.waitForEvent("download"),qs("#save-app").click()]);
    // Verify an app saved from the running application starts offline too.
    const saved=path.join(await fs.mkdtemp(path.join(require("node:os").tmpdir(),"stepsculpt-app-")),"stepsculpt.html");
    await app.saveAs(saved);await page.goto(pathToFileURL(saved).href);
    await qs("#demo").click();await wait("Demo solid ready");
    await qs("#select-face").click();
    const parallelFaces=await qs("#edge-list option").evaluateAll(options=>options.filter(o=>o.textContent.includes("660.00 mm²")).map(o=>o.value));
    assert.equal(parallelFaces.length,2);
    await qs("#edge-list").selectOption(parallelFaces);
    assert.match(await qs("#selection-facts").textContent(),/Supporting plane separation: 15 mm/);
    assert.ok(await qs("#apply").isDisabled(),"measuring two faces does not enable geometry editing");
    await qs("#sample").click();await wait("Test plate ready");
    await qs("#select-edge").click();
    const rings=await qs("#edge-list option").evaluateAll(options=>options.filter(o=>o.textContent.includes("closed")&&o.textContent.includes("18.85 mm")).map(o=>o.value));
    assert.equal(rings.length,2);
    await qs("#edge-list").selectOption(rings);
    assert.match(await qs("#selection-facts").textContent(),/Circle axial separation: 8 mm.*Circle axis offset: 0 mm.*Coaxial supporting circles/);
    await qs("details").last().locator("summary").click();await qs("#detail").selectOption(".01");await wait("Display detail updated");
    assert.equal(await qs("#count").textContent(),"2 selected");
    assert.match(await qs("#selection-facts").textContent(),/Circle axis offset: 0 mm/);
    await qs("details").last().locator("summary").click();
    await qs("#clear").click();
    // Actual viewport ray cast onto a point well inside the analytic top face.
    await qs("#select-face").click();
    const top=await qs("#view canvas").evaluate(canvas=>{
      const r=canvas.getBoundingClientRect(),p=[4,14,8],c=[16.5,12,4];
      const n=v=>{const m=Math.hypot(...v);return v.map(x=>x/m);};
      const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
      const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
      const back=n([1,-1.4,1]),right=n(cross([0,0,1],back)),up=cross(back,right);
      const d=p.map((x,i)=>x-c[i]),z=Math.hypot(...c)*3.4-dot(d,back),f=1/Math.tan(21*Math.PI/180);
      return {x:r.width/2+f*dot(d,right)*r.height/(2*z),y:r.height/2-f*dot(d,up)*r.height/(2*z)};
    });
    await qs("#view canvas").click({force:true,position:top});
    assert.equal(await qs("#count").textContent(),"1 selected");
    assert.match(await qs("#selection-facts").textContent(),/Surface: PLANE.*CAD wires: 1 outer, 1 inner/);
    assert.ok(await qs("#apply").isDisabled(),"face inspection cannot accidentally edit edges");
    await page.screenshot({path:"face-inspection-proof.png"});
    await qs("#inner-boundary").click();await wait("Selected 1 inner rim CAD edge");
    assert.match(await qs("#selection-facts").textContent(),/Diameter: 6 mm/);
    assert.equal(await qs("#count").textContent(),"1 selected");
    assert.ok(await qs("#apply").isEnabled());
    await qs("details").last().locator("summary").click();await qs("#detail").selectOption(".15");await wait("Display detail updated");
    assert.equal(await qs("#count").textContent(),"1 selected");
    assert.match(await qs("#selection-facts").textContent(),/Diameter: 6 mm/);
    await qs("#chamfer").click();await qs("#size").fill("0.4");
    const beforeRim=await metric();await qs("#preview").click();await wait("Preview only");assert.equal(await metric(),beforeRim);
    await qs("#apply").click();await wait("Chamfer applied");assert.notEqual(await metric(),beforeRim);
    assert.equal(await qs("#count").textContent(),"0 selected");await qs("#undo").click();await wait("Previous solid restored");assert.equal(await metric(),beforeRim);
    await qs("#select-edge").click();
    await qs("aside details").first().locator("summary").click();
    await qs("#limit").fill("3");await qs("#turn").fill("42");
    let chained=false;
    for(const {value} of await qs("#edge-list option").evaluateAll(list=>list.map(o=>({value:o.value})))){
      await qs("#edge-list").selectOption(value);
      await qs("#extend").click();
      if(await qs("#count").textContent()==="3 selected"){chained=true;break;}
    }
    assert.ok(chained,"test plate exposes a three-edge CAD chain through the UI");
    await page.screenshot({path:require("node:path").resolve("latest-proof.png")});
    assert.deepEqual(network,[]);assert.deepEqual(errors,[]);
    console.log("PASS: offline Chrome; CAD picking and chain; chamfer, fillet, chamfillet and Flatillet; preview and history; analytic STEP re-import; bad input rollback; CAD remeshing; STL and Save App.");
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
