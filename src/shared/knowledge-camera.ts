export interface GraphPoint { x: number; y: number }
export interface GraphCamera { x: number; y: number; zoom: number }
export const GRAPH_ZOOM_MIN = 0.15, GRAPH_ZOOM_MAX = 5;
export const clampGraphZoom = (value: number) => Math.max(GRAPH_ZOOM_MIN, Math.min(GRAPH_ZOOM_MAX, value));
export const graphToView = (point: GraphPoint, camera: GraphCamera): GraphPoint => ({x:point.x*camera.zoom+camera.x,y:point.y*camera.zoom+camera.y});
export const viewToGraph = (point: GraphPoint, camera: GraphCamera): GraphPoint => ({x:(point.x-camera.x)/camera.zoom,y:(point.y-camera.y)/camera.zoom});
export function zoomGraphAt(camera: GraphCamera, zoom: number, anchor: GraphPoint): GraphCamera {
  const point=viewToGraph(anchor,camera),next=clampGraphZoom(zoom);
  return {zoom:next,x:anchor.x-point.x*next,y:anchor.y-point.y*next};
}
export function fitGraphCamera(nodes: (GraphPoint & {radius:number;title?:string})[]): GraphCamera {
  if (!nodes.length) return {x:0,y:0,zoom:1};
  const left=Math.min(...nodes.map(node=>node.x-Math.max(node.radius+12,Math.min(110,(node.title?.length??0)*4))));
  const right=Math.max(...nodes.map(node=>node.x+Math.max(node.radius+12,Math.min(110,(node.title?.length??0)*4))));
  const top=Math.min(...nodes.map(node=>node.y-node.radius-12)),bottom=Math.max(...nodes.map(node=>node.y+node.radius+32));
  const zoom=Math.min(2,clampGraphZoom(Math.min(1040/Math.max(1,right-left),560/Math.max(1,bottom-top))));
  return {zoom,x:-(left+right)*zoom/2,y:-(top+bottom)*zoom/2};
}
export interface GraphViewState { version:1; camera:GraphCamera; positions:Record<string,GraphPoint>; pins:Record<string,GraphPoint>; repel:number; distance:number }
export const emptyGraphView = ():GraphViewState => ({version:1,camera:{x:0,y:0,zoom:1},positions:{},pins:{},repel:1,distance:110});
export function readGraphView(raw: string | null):GraphViewState {
  const fallback=emptyGraphView();if(!raw)return fallback;
  try {
    const value=JSON.parse(raw);if(value.version!==1)return fallback;
    const finite=(n:unknown):n is number=>typeof n==="number"&&Number.isFinite(n)&&Math.abs(n)<=1_000_000;
    const point=(p:any):p is GraphPoint=>!!p&&finite(p.x)&&finite(p.y);
    const points=(input:any)=>Object.fromEntries(Object.entries(input??{}).slice(0,10000).filter(([id,p])=>id.length<=500&&point(p))) as Record<string,GraphPoint>;
    return {...fallback,camera:point(value.camera)&&finite(value.camera.zoom)?{x:value.camera.x,y:value.camera.y,zoom:clampGraphZoom(value.camera.zoom)}:fallback.camera,positions:points(value.positions),pins:points(value.pins),repel:finite(value.repel)?Math.max(.3,Math.min(2.5,value.repel)):1,distance:finite(value.distance)?Math.max(60,Math.min(220,value.distance)):110};
  }catch{return fallback;}
}
