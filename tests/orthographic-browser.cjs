// SPDX-License-Identifier: AGPL-3.0-only
// node tests/orthographic-browser.cjs path/to/playwright-core path/to/chromium
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium}=require(path.resolve(process.argv[2]));
(async()=>{
  const {createStepSession}=await import('../src/session.js'),{makeBox}=await import('replicad');
  const native=await createStepSession(await fs.readFile(require.resolve('replicad-opencascadejs/wasm')));
  const box=makeBox([-6,-4,-2],[6,4,2]);let fixture,rotatedFixture,faces,angled;
  try{
    const blob=await box.blobSTEP();fixture=Buffer.from(await blob.arrayBuffer());
    faces=(await native.execute('open',{file:await blob.arrayBuffer()})).model.faces;
    const rotated=box.rotate(35,[0,0,0],[0,1,0]);
    const rblob=await rotated.blobSTEP();rotatedFixture=Buffer.from(await rblob.arrayBuffer());
    angled=(await native.execute('open',{file:await rblob.arrayBuffer()})).model.faces.find(f=>f.normal?.[2]>.7&&f.normal?.[0]>.4);
    rotated.delete();assert(angled);
  }finally{box.delete();await native.dispose();}
  const browser=await chromium.launch({executablePath:process.argv[3],headless:true,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--disable-background-networking']});
  try{
    const context=await browser.newContext({offline:true,acceptDownloads:true,viewport:{width:1250,height:900}}),page=await context.newPage();
    const errors=[],network=[];page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(/^https?:/.test(r.url()))network.push(r.url())});
    await page.goto(pathToFileURL(path.resolve(__dirname,'../dist/stepsculpt.html')).href);
    const q=s=>page.locator(s),wait=t=>page.waitForFunction(t=>document.querySelector('#status').textContent.includes(t),t,{timeout:20000});
    const open=async(data,name)=>{await q('#file').setInputFiles({name,mimeType:'application/step',buffer:data});await wait('STEP solid ready');};
    const canvas=q('#view canvas'),metric=()=>q('#metrics').textContent();
    const center=async()=>{const b=await canvas.boundingBox();await canvas.click({position:{x:b.width/2,y:b.height/2}});};
    const picked=async()=>await q('#edge-list option:checked').evaluateAll(e=>e.map(x=>Number(x.value)));
    await open(fixture,'orthographic-box.step');const initial=await metric();assert.match(initial,/384 mm³/);
    await q('#select-face').click();
    for(const [kind,normal] of Object.entries({top:[0,0,1],bottom:[0,0,-1],front:[0,-1,0],back:[0,1,0],left:[-1,0,0],right:[1,0,0]})){
      await q('#view-direction').selectOption(kind);await center();
      const f=faces.find(f=>f.normal?.every((v,i)=>Math.abs(v-normal[i])<1e-7));assert(f);
      assert.deepEqual(await picked(),[f.key],`physical ${kind} center click must hit frontmost face`);
      assert.equal(await metric(),initial);assert(await q('#undo').isDisabled());
    }
    await q('#view-direction').selectOption('top');await q('#select-vertex').click();
    const screen=await canvas.boundingBox(),r=Math.hypot(6,4,2),scale=Math.min(screen.width,screen.height)/(r*2.3);
    // Off-axis front vertex must be picked rather than falsely occluded by
    // Euclidean distance to the orthographic camera center.
    await canvas.click({position:{x:screen.width/2+6*scale-2,y:screen.height/2-4*scale+2}});
    assert.equal((await picked()).length,1);assert.match(await q('#edge-list option:checked').textContent(),/6.00, 4.00, 2.00/);
    await q('#select-edge').click();await canvas.click({position:{x:screen.width/2,y:screen.height/2+4*scale-2}});
    assert.equal((await picked()).length,1);await q('#size').fill('.25');await q('#preview').click();await wait('Preview only');assert.equal(await metric(),initial);
    await q('#preview').click();await wait('Preview dismissed');await q('#apply').click();await wait('Chamfer applied');assert.notEqual(await metric(),initial);
    await q('#undo').click();await wait('Previous solid restored');assert.equal(await metric(),initial);
    // Normal-to-face on a genuinely inclined native plane. Ordinary center
    // click must pick the same rotated front face; no screenshot-derived normal.
    await open(rotatedFixture,'angled-box.step');await q('#select-face').click();await q('#edge-list').selectOption(String(angled.key));
    assert(await q('#face-view').isEnabled());await q('#face-view').click();assert.equal(await q('#view-direction').inputValue(),'face');await center();assert.deepEqual(await picked(),[angled.key]);
    await page.screenshot({path:'/tmp/stepsculpt-1801-angled.png'});
    // Ordinary pan and wheel interactions are display-only. Fit restores center
    // at the native face orientation even after both gestures.
    const bounds=await canvas.boundingBox(),cx=bounds.x+bounds.width/2,cy=bounds.y+bounds.height/2;
    await page.mouse.move(cx,cy);await page.mouse.down({button:'right'});await page.mouse.move(cx+90,cy+60,{steps:6});await page.mouse.up({button:'right'});
    await page.mouse.wheel(0,-150);await page.waitForTimeout(300);
    const beforeFit=await metric();await q('#frame').click();await page.waitForTimeout(300);await center();assert.deepEqual(await picked(),[angled.key]);assert.equal(await metric(),beforeFit);
    const [download]=await Promise.all([page.waitForEvent('download'),q('#save').click()]);
    const exported=await fs.readFile(await download.path()),check=await createStepSession(await fs.readFile(require.resolve('replicad-opencascadejs/wasm')));
    try{const reopened=(await check.execute('open',{file:exported.buffer.slice(exported.byteOffset,exported.byteOffset+exported.byteLength)})).model;assert.equal(reopened.bodies.length,1);assert(Math.abs(reopened.volume-384)<1e-6);assert.equal(reopened.faces.length,6);}finally{await check.dispose();}
    await page.setViewportSize({width:780,height:720});await q('#frame').click();await center();assert.deepEqual(await picked(),[angled.key]);
    await q('#view-direction').selectOption('perspective');assert.match(await q('#view-mode').textContent(),/Perspective/);
    assert.deepEqual(errors,[]);assert.deepEqual(network,[]);console.log('PASS: six axis views, off-axis visible vertex/edge, native chamfer preview/apply/undo, tilted native face normal, pan/zoom/fit, unchanged STEP roundtrip, resize, zero network/page errors');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1)});
