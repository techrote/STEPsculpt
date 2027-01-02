// SPDX-License-Identifier: AGPL-3.0-only
import {build} from "esbuild";
import fs from "node:fs";
import path from "node:path";
import {createRequire} from "node:module";
import {fileURLToPath} from "node:url";
import {gzipSync} from "node:zlib";
const root=path.dirname(fileURLToPath(import.meta.url)),require=createRequire(import.meta.url);
const opts={bundle:true,write:false,platform:"browser",target:"es2022",format:"esm",minify:true,legalComments:"none",external:["node:*","manifold-3d"]};
const [ui,worker]=await Promise.all(["app.js","kernel.js"].map(n=>build({...opts,entryPoints:[path.join(root,"src",n)],...(n==="kernel.js"?{format:"iife",define:{"import.meta.url":"globalThis.location.href"}}:{})})));
const f=process.env.STEPSCULPT_OCCT_WASM||path.join(path.dirname(require.resolve("replicad-opencascadejs")),"replicad_single.wasm");
const wasm=fs.readFileSync(f);
if(!wasm.subarray(0,4).equals(Buffer.from([0,97,115,109])))throw Error("Invalid WASM file");
const wrap=b=>b.toString("base64").match(/.{1,120}/g).join("\n");
// The gzip OS byte varies across Node host platforms; it is metadata only.
// Canonicalize it and template line endings for reproducible offline artifacts.
const packedWasm=gzipSync(wasm,{level:9});packedWasm[9]=255;
const parts=[
  '<script type="application/octet-stream" id="worker-data">\n'+wrap(Buffer.from(worker.outputFiles[0].contents))+'\n</script>',
  '<script type="application/octet-stream" id="wasm-data">\n'+wrap(packedWasm)+'\n</script>',
  '<script type="module">\n'+ui.outputFiles[0].text.replace(/<\/script/gi,"<\\/script")+'\n</script>',
];
const html=fs.readFileSync(path.join(root,"src/shell.html"),"utf8").replace(/\r\n/g,"\n").replace("<!-- BUNDLES -->",()=>parts.join("\n"));
fs.mkdirSync(path.join(root,"dist"),{recursive:true});
fs.writeFileSync(path.join(root,"dist/stepsculpt.html"),html);
console.log("Built standalone STEPsculpt:",Buffer.byteLength(html),"bytes");
