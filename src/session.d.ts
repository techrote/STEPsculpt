export type FinishMode = "chamfer" | "fillet" | "chamfillet" | "flatillet" | "counterbore" | "countersink" | "counterseat" | "ream" | "reduce" | "deepen" | "shallow" | "recess" | "drill" | "pad" | "throughdrill" | "rectpocket" | "rectthrough" | "placedthroughdrill" | "placeddrill";
export interface FinishRequest {
  mode: FinishMode;
  target?: "edge" | "vertex" | "face";
  /** Keys from current committed Model. For vertex/face mode use vertex/face keys. Bore modes accept 1–16 distinct, matching diameter openings of one exclusive body, one opening per original bore. */
  edges: readonly number[];
  /** Optional current committed model revision. Strongly recommended; preview has null revision. */
  revision?: number | null;
  /** Optional exclusive body scope; requires the current revision. Rejects a change to other solids. */
  bodyKey?: number;
  /** Ream and reduce use final straight bore diameter; deepen and shallow use absolute final blind depth; other bore modes use outside diameter; recess and pad use retained border; drill, throughdrill, placedthroughdrill and placeddrill use final diameter; other modes use finish size. */
  size: number;
  /** Placed rectangular pocket or through opening: size is U width; pocketHeight is V height. Placed circular through opening and blind pocket use size as diameter. Signed offsets from face center along deterministic U/V. */
  pocketHeight?:number;
  offsetU?:number;
  offsetV?:number;
  /** Counterbore axial depth, Counterseat straight recess depth, inset pocket depth, raised pad height, or centered/placed blind bore depth. Countersink computes depth from included angle; throughdrill, rectthrough and placedthroughdrill measure uninterrupted native thickness and takes no user depth. */
  depth?: number;
  radius?: number;
  angle?: number;
  side?: 0 | 1;
  clamp?: boolean;
}
/** Body keys are scoped to this model revision. Shared topology can have multiple owners. */
export interface Body {key: number; id: number; volume: number}
export interface Vertex {key: number; id: number; point: [number, number, number]; bodyKeys: number[]}
export interface Edge {
  key: number; edgeId: number; start: number; count: number;
  bodyKeys: number[]; adjacentFaceCount: number; seam: boolean;
  kind?: string; length?: number; crease?: number; closed?: boolean;
  radius?: number; center?: [number, number, number]; axis?: [number, number, number];
  bore?: {diameter:number;depth:number;axis:[number,number,number];kind:"through"|"blind"};
  tips?: (Omit<Vertex,"key"|"bodyKeys"> & {dir: [number, number, number]})[];
}
export interface Face {
  key: number; faceId: number; start: number; count: number;
  bodyKeys: number[];
  kind?: string; area?: number; normal?: [number,number,number]; planeOrigin?: [number,number,number]; radius?: number;
  roundedRecess?: {center:[number,number,number];width:number;height:number;u:[number,number,number];v:[number,number,number];radius:number};
  polygonRecess?: {points:[number,number,number][];area:number};
  circularRecess?: {center:[number,number,number];radius:number};
  recess?: {center:[number,number,number];width:number;height:number;u:[number,number,number];v:[number,number,number]};
  wires?: {outer: boolean; edges: number[]; complete: boolean}[];
}
export interface OperationReceipt {
  step:number; mode:FinishMode|"splitbody"; target:"edge"|"vertex"|"face"|"body"; count:number;
  axis?:"x"|"y"|"z"; splitVolumes?:[number,number]; interfaceArea?:number;
  requestedSize:number; usedSize:number; beforeVolume:number; afterVolume:number;
  /** Historical scope key only, valid at original commit; not a reusable reference. */
  bodyKey?:number; requestedRadius?:number; usedRadius?:number; angle?:number; side?:0|1;
  requestedDepth?:number; usedDepth?:number; pocketHeight?:number; offsetU?:number; offsetV?:number; clamp:boolean;
}
export interface FinishingHistory {
  origin:"open"|"demo"|"sample"; firstStep:number; currentStep:number; operations:OperationReceipt[];
}
export interface Model {
  positions: Float32Array;
  normals: Float32Array;
  triangles: Uint32Array;
  lines: Float32Array;
  bodies: Body[];
  vertices: Vertex[];
  edges: Edge[];
  /** Face start/count are offsets into triangles (index elements, not triangle count). */
  faces: Face[];
  /** Session-local committed model revision; candidate previews use null. */
  revision: number | null;
  volume: number;
  area: number;
  undo: number;
  redo: number;
  history: FinishingHistory;
}
export interface ClearanceReference {target:"edge"|"face"|"vertex";key:number}
export interface StepSession {
  execute(command:"open", data:{file:ArrayBuffer|Uint8Array}):Promise<{model:Model}>;
  execute(command:"demo"|"sample"):Promise<{model:Model}>;
  execute(command:"measure",data:{revision:number;bodyKey?:number}&({target:"edge"|"face"|"vertex";keys:readonly number[];refs?:never}|{refs:readonly [ClearanceReference,ClearanceReference];target?:never;keys?:never})):Promise<{revision:number;distance:number;points:[[number,number,number],[number,number,number]];solutions:number}>;
  /** Read-only native plane intersection. Curve lengths are native; segments are display-only approximations. */
  execute(command:"section",data:{revision:number;offset:number}&({axis:"x"|"y"|"z";faceKey?:never;normal?:never}|{axis:"face";faceKey:number;normal?:never}|{axis:"custom";normal:[number,number,number];faceKey?:never})):Promise<{revision:number;axis:"x"|"y"|"z"|"face"|"custom";offset:number;normal:[number,number,number];coordinate:number;faceKey?:number;edges:{kind:string;length:number}[];length:number;segments:Float32Array;region:{status:"measured";total:number;parts:{bodyKey:number;area:number;faces:number}[]}|{status:"unavailable";reason:string}}>;
  /** Native analytic section curves, not material geometry. Validates a STEP reimport; refuses empty, stale or changed contour geometry. */
  execute(command:"exportSection",data:{revision:number;offset:number}&({axis:"x"|"y"|"z";faceKey?:never;normal?:never}|{axis:"face";faceKey:number;normal?:never}|{axis:"custom";normal:[number,number,number];faceKey?:never})):Promise<{file:Blob;revision:number;axis:"x"|"y"|"z"|"face"|"custom";offset:number;normal:[number,number,number];coordinate:number;faceKey?:number;edgeCount:number;length:number}>;
  /** Read-only native material intervals on an oriented line; signed distances from origin, independent per body. Boundary-coincident probes are refused. */
  execute(command:"thickness",data:{revision:number;origin:[number,number,number];direction:[number,number,number]}):Promise<{revision:number;origin:[number,number,number];direction:[number,number,number];total:number;parts:{bodyKey:number;total:number;intervals:{start:number;end:number;length:number}[]}[]}>;
  /** Read-only trimmed common area of two opposed coplanar planar faces on distinct exclusive non-interfering solids. Does not certify mechanical fit. */
  execute(command:"matingContact",data:{revision:number;keys:readonly [number,number]}):Promise<{revision:number;keys:[number,number];bodyKeys:[number,number];areas:[number,number];area:number;coverage:[number,number];patches:number;status:"full"|"partial"|"no-positive-area"}>;
  /** Pairwise native solid common, nonmutating. Zero positive volume does not establish clearance or distinguish tangency. */
  execute(command:"bodyOverlap",data:{revision:number;keys:readonly [number,number]}):Promise<{revision:number;keys:[number,number];volume:number;components:number;status:"positive"|"no-positive-volume"}>;
  execute(command:"export"):Promise<{file:Blob}>;
  /** Read-only STEP of exactly one current native solid, retaining model placement. */
  execute(command:"exportBody",data:{revision:number;bodyKey:number}):Promise<{file:Blob;revision:number;bodyKey:number;volume:number}>;
  /** Fresh current-quality tessellation of one committed native solid, preserving model coordinates. */
  execute(command:"meshBody",data:{revision:number;bodyKey:number}):Promise<{mesh:{positions:Float32Array;triangles:Uint32Array};revision:number;bodyKey:number;volume:number}>;
  /** True native model-axis partition of exactly one current solid into two.
   * Preview does not commit. Rejects disconnected or unmatched interfaces. */
  execute(command:"previewSplit"|"split",data:{revision:number;bodyKey:number;axis:"x"|"y"|"z";offset:number}):Promise<{model:Model;splitVolumes:[number,number];interfaceArea:number}>;
  execute(command:"edit"|"preview", data:FinishRequest):Promise<{model:Model;usedSize:number;usedDepth?:number}>;
  execute(command:"undo"|"redo"):Promise<{model?:Model}>;
  execute(command:"history"):Promise<{revision:number;history:FinishingHistory}>;
  execute(command:"restore",data:{revision:number;step:number}):Promise<{model?:Model}>;
  execute(command:"remesh",data:{tolerance:.01|.04|.15}):Promise<{model:Model}>;
  dispose():Promise<void>;
}
export function createStepSession(wasm:BufferSource|WebAssembly.Module):Promise<StepSession>;
