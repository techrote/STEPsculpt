// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {createRequire} from "node:module";
import {createStepSession} from "../src/session.js";
const require=createRequire(import.meta.url);
const wasm=await readFile(require.resolve("replicad-opencascadejs/wasm"));
const [a,b]=await Promise.all([createStepSession(wasm),createStepSession(wasm)]);
try {
  const [box,plate]=await Promise.all([a.execute("demo"),b.execute("sample")]);
  assert.notEqual(box.model.volume,plate.model.volume);
  const common={target:"vertex",edges:[1],size:2,radius:.15};
  const [cut,flat,round]=await Promise.all(["chamfer","flatillet","fillet"].map(mode=>a.execute("preview",{...common,mode})));
  assert.equal(new Set([cut,flat,round].map(x=>x.model.volume)).size,3);
  assert.equal(round.model.undo,0);
  const done=await a.execute("edit",{...common,mode:"fillet"});
  assert.equal(done.model.volume,round.model.volume);
  assert.equal(done.model.undo,1);
  assert.equal((await a.execute("undo")).model.volume,box.model.volume);
  const [fileA,fileB]=await Promise.all([a.execute("export"),b.execute("export")]);
  const fromA=await b.execute("open",{file:await fileA.file.arrayBuffer()});
  const fromB=await a.execute("open",{file:await fileB.file.arrayBuffer()});
  assert.ok(Math.abs(fromA.model.volume-box.model.volume)<1e-6);
  assert.ok(Math.abs(fromB.model.volume-plate.model.volume)<1e-6);
  await a.dispose();
  await assert.rejects(a.execute("export"),/closed/);
  assert.match(await (await b.execute("export")).file.text(),/ISO-10303-21/);
} finally {
  await Promise.all([a.dispose(),b.dispose()]);
}
console.log("Two independent DOM-free sessions, three distinct vertex finishes, concurrent STEP round trips and disposal verified.");
