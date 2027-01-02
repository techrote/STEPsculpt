// SPDX-License-Identifier: AGPL-3.0-only
// Portable finishing parameters only. No revision, body, topology keys,
// executable expressions or replay: import and staging cannot issue CAD edits.
const modes=new Set(["chamfer","fillet","chamfillet","flatillet","countersink","counterbore","counterseat","ream","reduce","deepen","shallow","recess","drill","pad","throughdrill","rectpocket","rectthrough","placedthroughdrill","placeddrill"]);
const bores=new Set(["countersink","counterbore","counterseat","ream","reduce","deepen","shallow"]);
const ordinary=new Set(["chamfer","fillet","chamfillet","flatillet"]);
export const maxPresets=32,maxPresetBytes=8192;
function fields(mode,target){
  if(!modes.has(mode)||!["edge","vertex","face"].includes(target)||
     (bores.has(mode)&&target!=="edge")||(["recess","drill","pad","throughdrill","rectpocket","rectthrough","placedthroughdrill","placeddrill"].includes(mode)&&target!=="face")||
     (ordinary.has(mode)&&target==="face")||(mode==="flatillet"&&target!=="vertex"))
    throw Error("Preset mode and selection type are incompatible.");
  return ["size",...(["chamfillet","flatillet"].includes(mode)?["radius"]:[]),
    ...(((mode==="chamfer"&&target==="edge")||mode==="chamfillet")?["angle","side"]:[]),
    ...(ordinary.has(mode)?["clamp"]:[]),
    ...(["countersink","counterseat"].includes(mode)?["angle"]:[]),
    ...(["counterbore","counterseat","recess","drill","pad","rectpocket","placeddrill"].includes(mode)?["depth"]:[]),...(["rectpocket","rectthrough"].includes(mode)?["pocketHeight"]:[]),...(["rectpocket","rectthrough","placedthroughdrill","placeddrill"].includes(mode)?["offsetU","offsetV"]:[])];
}
function exactKeys(value,keys){
  return value!==null&&typeof value==="object"&&!Array.isArray(value)&&
    Object.keys(value).length===keys.length&&keys.every(k=>Object.hasOwn(value,k));
}
function nameOf(value){
  if(typeof value!=="string"||value!==value.trim()||!value.length||value.length>60||/[\u0000-\u001f\u007f-\u009f]/.test(value))
    throw Error("Preset name must be 1–60 printable characters.");
  return value;
}
export function validatePreset(p){
  if(!exactKeys(p,["schema","version","name","mode","target","params"])||
     p.schema!=="stepsculpt.finish"||p.version!==1)throw Error("Unsupported finish preset format.");
  const keys=fields(p.mode,p.target),name=nameOf(p.name);
  if(!exactKeys(p.params,keys))throw Error("Preset contains missing or unsupported parameters.");
  const params={};
  for(const k of keys){
    const v=p.params[k];
    if(k==="clamp"){if(typeof v!=="boolean")throw Error("Preset clamp must be true or false.");}
    else if(k==="side"){if(v!==0&&v!==1)throw Error("Preset angle face must be A or B.");}
    else if(typeof v!=="number"||!Number.isFinite(v)||(!["offsetU","offsetV"].includes(k)&&v<=0)||
      (k==="angle"&&v>=(bores.has(p.mode)?180:90)))throw Error("Invalid preset "+k+".");
    params[k]=v;
  }
  return {schema:"stepsculpt.finish",version:1,name,mode:p.mode,target:p.target,params};
}
// Capture only meaningful finish fields, explicitly dropping every model reference.
export function capturePreset(name,target,mode,input){
  const params={};
  for(const k of fields(mode,target))params[k]=input[k];
  return validatePreset({schema:"stepsculpt.finish",version:1,name:name.trim(),mode,target,params});
}
export function parsePreset(text){
  if(typeof text!=="string"||new TextEncoder().encode(text).length>maxPresetBytes)throw Error("Finish preset is too large.");
  let raw;try{raw=JSON.parse(text);}catch{throw Error("Invalid finish preset JSON.");}
  return validatePreset(raw);
}
export function serializePreset(p){return JSON.stringify(validatePreset(p),null,2)+"\n";}
export function addPreset(bank,p){
  const valid=validatePreset(p);
  if(bank.has(valid.name))throw Error("Preset name already exists. Delete it or choose a different name.");
  if(bank.size>=maxPresets)throw Error("The preset bank is full (32).");
  bank.set(valid.name,valid);
  return valid;
}
