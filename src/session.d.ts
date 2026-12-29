export type FinishMode = "chamfer" | "fillet" | "chamfillet" | "flatillet";
export interface FinishRequest {
  mode: FinishMode;
  target?: "edge" | "vertex";
  /** Keys from the current committed Model. For vertex mode use vertex keys. */
  edges: readonly number[];
  size: number;
  radius?: number;
  angle?: number;
  side?: 0 | 1;
  clamp?: boolean;
}
export interface Vertex {key: number; id: number; point: [number, number, number]}
export interface Edge {
  key: number; edgeId: number; start: number; count: number;
  kind?: string; length?: number; crease?: number;
  tips?: (Omit<Vertex,"key"> & {dir: [number, number, number]})[];
}
export interface Model {
  positions: Float32Array;
  normals: Float32Array;
  triangles: Uint32Array;
  lines: Float32Array;
  vertices: Vertex[];
  edges: Edge[];
  volume: number;
  area: number;
  undo: number;
  redo: number;
}
export interface StepSession {
  execute(command:"open", data:{file:ArrayBuffer|Uint8Array}):Promise<{model:Model}>;
  execute(command:"demo"|"sample"):Promise<{model:Model}>;
  execute(command:"export"):Promise<{file:Blob}>;
  execute(command:"edit"|"preview", data:FinishRequest):Promise<{model:Model;usedSize:number}>;
  execute(command:"undo"|"redo"):Promise<{model?:Model}>;
  execute(command:"remesh",data:{tolerance:.01|.04|.15}):Promise<{model:Model}>;
  dispose():Promise<void>;
}
export function createStepSession(wasm:BufferSource|WebAssembly.Module):Promise<StepSession>;
