// SPDX-License-Identifier: AGPL-3.0-only
// node tests/thickness-browser.cjs path/to/playwright path/to/chromium
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),{pathToFileURL}=require('node:url');
const {chromium}=require(path.resolve(process.argv[2]));
(async()=>{
 const {createStepSession}=await import('../src/session.js'),{makeBox,makeCylinder}=await import('replicad');
 const native=await createStepSession(await fs.readFile(require.resolve('replicad-opencascadejs/wasm')));
 const box=makeBox([-10,-5,-4],[10,5,4]),hole=makeCylinder(2,10,[0,0,-5]),part=box.cut(hole);box.delete();hole.delete();
 let data,stock;try{data=Buffer.from(await (await part.blobSTEP()).arrayBuffer());stock=(await native.execute('open',{file:data})).model;}finally{part.delete();}
 const browser=await chromium.launch({executablePath:process.argv[3],headless:true,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--disable-background-networking']});
 try{
  const context=await browser.newContext({offline:true,acceptDownloads:true,viewport:{width:1280,height:960}}),page=await context.newPage();
  const errors=[],network=[];page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(/^https?:/.test(r.url()))network.push(r.url());});
  const q=s=>page.locator(s),wait=t=>page.waitForFunction(t=>document.querySelector('#status').textContent.includes(t),t,{timeout:25000});
  await page.goto(pathToFileURL(path.resolve(__dirname,'../dist/stepsculpt.html')).href);
  await q('#file').setInputFiles({name:'bored-solid.step',mimeType:'application/step',buffer:data});await wait('STEP solid ready');
  const metrics=await q('#metrics').textContent();
  await q('#probe-panel summary').click();assert(await q('#probe-run').isDisabled());
  await q('#section-axis').selectOption('x');await q('#section-offset').fill('0');await q('#section-run').click();await wait('Native section ready');
  for(const id of ['x','y','z'])await q('#probe-'+id).fill('0');
  await q('#probe-run').click();await wait('Native material probe ready');
  assert.match(await q('#probe-facts').textContent(),/16\.0000 mm total native material length · 2 interval\(s\)/);
  assert.match(await q('#probe-facts').textContent(),/8\.0000 mm \[-10\.0000, -2\.0000\]/);
  assert.match(await q('#probe-facts').textContent(),/8\.0000 mm \[2\.0000, 10\.0000\]/);
  assert(await q('#apply').isDisabled());assert(await q('#undo').isDisabled());assert.equal(await q('#metrics').textContent(),metrics);
  await q('#probe-facts').scrollIntoViewIfNeeded();await page.screenshot({path:path.resolve(__dirname,'../thickness-probe.png')});
  await q('#probe-y').fill('5');assert.equal(await q('#probe-facts').textContent(),'');await q('#probe-run').click();await wait('Probe lies on a native boundary');assert.equal(await q('#probe-facts').textContent(),'');
  await q('#probe-y').fill('6');await q('#probe-run').click();await wait('Native material probe ready');assert.match(await q('#probe-facts').textContent(),/0\.0000 mm total native material length · 0 interval/);
  await q('#section-axis').selectOption('z');assert.equal(await q('#probe-facts').textContent(),'');assert(await q('#probe-run').isDisabled());
  await q('#section-run').click();await wait('Native section ready');await q('#probe-x').fill('4');await q('#probe-y').fill('0');await q('#probe-z').fill('0');await q('#probe-run').click();await wait('Native material probe ready');
  assert.match(await q('#probe-facts').textContent(),/8\.0000 mm total native material length · 1 interval/);
  const dn=page.waitForEvent('download');await q('#save').click();const download=await dn;
  const restored=(await native.execute('open',{file:await fs.readFile(await download.path())})).model;
  assert(Math.abs(restored.volume-stock.volume)<1e-6);assert.equal(restored.faces.length,stock.faces.length);
  await q('#section-exit').click();assert(await q('#probe-run').isDisabled());assert.equal(await q('#probe-facts').textContent(),'');assert(await q('#select-face').isEnabled());assert.equal(await q('#metrics').textContent(),metrics);
  assert.deepEqual(errors,[]);assert.deepEqual(network,[]);await context.close();
  console.log('PASS offline browser actual native material interval probe, boundary refusal, no-material case, normal changes, STEP round trip and exit');
 }finally{await browser.close();await native.dispose();}
})().catch(e=>{console.error(e);process.exitCode=1;});
