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
    assert.deepEqual(network,[]);assert.deepEqual(errors,[]);
    console.log("PASS: offline Chrome, STEP chooser/drop, true chamfer and fillet, reversible history, analytic STEP re-import, invalid input and invalid edit recovery.");
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
