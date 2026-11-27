import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Maximize2, Minus, Pin, PinOff, Plus, RotateCcw, SlidersHorizontal } from "lucide-react";
import type { KnowledgeGraph } from "../../../shared/knowledge";
import { createKnowledgeSimulation, graphLinkKey, graphNodeRadius, type KnowledgeParticle, type KnowledgeSimulation } from "../../../shared/knowledge-layout";
import { emptyGraphView, fitGraphCamera, readGraphView, viewToGraph, zoomGraphAt, type GraphCamera, type GraphPoint, type GraphViewState } from "../../../shared/knowledge-camera";

const STORAGE="nexus.knowledge.graph-view.v1";
interface Gesture { pointer:number; id?:string; capture:SVGElement; start:GraphPoint; camera:GraphCamera; offset:GraphPoint; moved:boolean }
export function KnowledgeCanvas({graph,selected,onSelect,onOpen}:{graph:KnowledgeGraph;selected:string|null;onSelect(id:string|null):void;onOpen(id:string):void}){
  const svg=useRef<SVGSVGElement>(null),world=useRef<SVGGElement>(null),engine=useRef<KnowledgeSimulation|null>(null);
  const nodeElements=useRef(new Map<string,SVGGElement>()),lineElements=useRef(new Map<string,SVGLineElement>());
  const saved=useRef<GraphViewState|null>(null);if(!saved.current){try{saved.current=readGraphView(localStorage.getItem(STORAGE));}catch{saved.current=emptyGraphView();}}
  const camera=useRef({...saved.current.camera}),gesture=useRef<Gesture|null>(null),frame=useRef(0),lastFrame=useRef(0),accumulator=useRef(0),suppressClickUntil=useRef(0),autoFit=useRef(!Object.keys(saved.current.positions).length);
  const reduced=useRef(matchMedia("(prefers-reduced-motion: reduce)").matches),[hovered,setHovered]=useState<string|null>(null),[pinVersion,setPinVersion]=useState(0);
  const [zoom,setZoom]=useState(camera.current.zoom),[repel,setRepel]=useState(saved.current.repel),[distance,setDistance]=useState(saved.current.distance);
  const lastSettings=useRef({repel,distance});
  const topology=JSON.stringify([graph.nodes.map(node=>[node.id,graphNodeRadius(node)]),graph.links.map(link=>[link.source,link.target,link.count])]);
  const focus=hovered??selected;
  const connected=useMemo(()=>new Set(graph.links.filter(link=>link.source===focus||link.target===focus).flatMap(link=>[link.source,link.target])),[graph.links,focus]);
  function rememberPositions(){for(const node of engine.current?.nodes??[])saved.current!.positions[node.id]={x:node.x,y:node.y};}
  function persist(){rememberPositions();saved.current!.camera={...camera.current};try{localStorage.setItem(STORAGE,JSON.stringify(saved.current));}catch{/* Layout remains usable without storage. */}}
  function paint(){
    const current=engine.current;if(!current)return;
    world.current?.setAttribute("transform",`translate(${camera.current.x},${camera.current.y}) scale(${camera.current.zoom})`);
    svg.current?.setAttribute("data-density",camera.current.zoom<.65?"far":"near");
    for(const node of current.nodes)nodeElements.current.get(node.id)?.setAttribute("transform",`translate(${node.x},${node.y})`);
    for(const link of current.links){const element=lineElements.current.get(link.key);if(!element)continue;const source=link.source as KnowledgeParticle,target=link.target as KnowledgeParticle;element.setAttribute("x1",String(source.x));element.setAttribute("y1",String(source.y));element.setAttribute("x2",String(target.x));element.setAttribute("y2",String(target.y));}
  }
  function animate(time:number){
    frame.current=0;const current=engine.current;if(!current)return;
    const elapsed=lastFrame.current?Math.max(0,Math.min(50,time-lastFrame.current)):1000/60;lastFrame.current=time;accumulator.current+=elapsed;
    if(!reduced.current){let steps=0;while(accumulator.current>=1000/60&&steps<3){current.simulation.tick();accumulator.current-=1000/60;steps++;}}
    paint();
    if(!reduced.current&&(current.simulation.alpha()>current.simulation.alphaMin()||!!gesture.current?.id))frame.current=requestAnimationFrame(animate);
    else{lastFrame.current=0;accumulator.current=0;persist();}
  }
  function wake(alpha=.3){const simulation=engine.current?.simulation;if(!simulation)return;simulation.alpha(Math.max(alpha,simulation.alpha()));if(!frame.current)frame.current=requestAnimationFrame(animate);}
  function point(clientX:number,clientY:number):GraphPoint{
    const element=svg.current!,matrix=element.getScreenCTM();if(!matrix)return{x:0,y:0};
    const value=element.createSVGPoint();value.x=clientX;value.y=clientY;return value.matrixTransform(matrix.inverse());
  }
  function setCamera(value:GraphCamera){camera.current=value;setZoom(value.zoom);paint();}
  function zoomAt(value:number,anchor:GraphPoint={x:0,y:0}){setCamera(zoomGraphAt(camera.current,value,anchor));persist();}
  function fit(){setCamera(fitGraphCamera(engine.current?.nodes??[]));persist();}
  function endGesture(pointer?:number){
    const current=gesture.current;if(!current||(pointer!==undefined&&pointer!==current.pointer))return;
    gesture.current=null;svg.current?.classList.remove("is-dragging");
    const node=current.id?engine.current?.byId.get(current.id):null;
    if(node){if(saved.current!.pins[node.id]){saved.current!.pins[node.id]={x:node.x,y:node.y};node.fx=node.x;node.fy=node.y;}else{node.fx=null;node.fy=null;}engine.current?.simulation.alphaTarget(0);if(reduced.current){engine.current?.simulation.tick(100);paint();}else wake(current.moved ? .3 : .08);}
    if(current.moved)suppressClickUntil.current=Date.now()+350;
    if(!current.id&&!current.moved)onSelect(null);
    if(current.capture.hasPointerCapture(current.pointer))current.capture.releasePointerCapture(current.pointer);
    persist();
  }
  function start(event:ReactPointerEvent<SVGElement>,id?:string){
    if(gesture.current||!(event.button===0||event.button===1))return;
    event.preventDefault();event.stopPropagation();svg.current?.focus({preventScroll:true});
    const view=point(event.clientX,event.clientY),node=id&&event.button===0?engine.current?.byId.get(id):null;
    const graphPoint=viewToGraph(view,camera.current);
    gesture.current={pointer:event.pointerId,id:node?node.id:undefined,capture:event.currentTarget,start:{x:event.clientX,y:event.clientY},camera:{...camera.current},offset:node?{x:node.x-graphPoint.x,y:node.y-graphPoint.y}:{x:view.x,y:view.y},moved:false};
    event.currentTarget.setPointerCapture(event.pointerId);
    if(node){onSelect(node.id);node.fx=node.x;node.fy=node.y;}
    svg.current?.classList.add("is-dragging");
  }
  function move(event:ReactPointerEvent<SVGSVGElement>){
    const drag=gesture.current;if(!drag||drag.pointer!==event.pointerId)return;
    if(!drag.moved&&Math.hypot(event.clientX-drag.start.x,event.clientY-drag.start.y)<3)return;
    drag.moved=true;
    const view=point(event.clientX,event.clientY);
    if(drag.id){const node=engine.current?.byId.get(drag.id);if(!node)return;const location=viewToGraph(view,camera.current);node.fx=node.x=location.x+drag.offset.x;node.fy=node.y=location.y+drag.offset.y;node.vx=0;node.vy=0;engine.current?.simulation.alphaTarget(.12);wake();}
    else{camera.current={...drag.camera,x:drag.camera.x+view.x-drag.offset.x,y:drag.camera.y+view.y-drag.offset.y};if(!frame.current)frame.current=requestAnimationFrame(animate);}
  }
  function togglePin(id:string){const node=engine.current?.byId.get(id);if(!node)return;if(saved.current!.pins[id]){delete saved.current!.pins[id];node.fx=null;node.fy=null;}else{saved.current!.pins[id]={x:node.x,y:node.y};node.fx=node.x;node.fy=node.y;}setPinVersion(version=>version+1);persist();if(!reduced.current)wake(.25);}
  function rearrange(){
    endGesture();engine.current?.nodes.forEach((node,index)=>{if(!saved.current!.pins[node.id]){node.x=Math.cos(index*2.399963)*Math.sqrt(index+1)*55;node.y=Math.sin(index*2.399963)*Math.sqrt(index+1)*48;node.vx=0;node.vy=0;}});
    engine.current?.simulation.alpha(1).alphaTarget(0).tick(120);fit();if(!reduced.current)wake(.15);else paint();
  }
  useEffect(()=>{
    rememberPositions();engine.current?.simulation.stop();
    const current=createKnowledgeSimulation(graph,saved.current!.positions,saved.current!.pins,{repel,distance});engine.current=current;saved.current!.repel=repel;saved.current!.distance=distance;
    const settingsChanged=lastSettings.current.repel!==repel||lastSettings.current.distance!==distance;lastSettings.current={repel,distance};
    const first=current.nodes.some(node=>!saved.current!.positions[node.id]);
    if(first)current.simulation.tick(120);else current.simulation.alpha(0);
    if(gesture.current?.id){const node=current.byId.get(gesture.current.id);if(node){node.fx=node.x;node.fy=node.y;}else endGesture();}
    if(autoFit.current&&current.nodes.length){camera.current=fitGraphCamera(current.nodes);setZoom(camera.current.zoom);autoFit.current=false;}
    if(reduced.current&&settingsChanged)current.simulation.alpha(.5).tick(120);
    paint();if(!reduced.current&&(first||settingsChanged))wake(settingsChanged ? .5 : .12);else persist();
    return()=>{rememberPositions();current.simulation.stop();};
  },[topology,repel,distance]);
  useEffect(()=>{
    const element=svg.current;if(!element)return;
    const wheel=(event:WheelEvent)=>{event.preventDefault();event.stopPropagation();const delta=event.deltaY*(event.deltaMode===1?16:event.deltaMode===2?720:1);zoomAt(camera.current.zoom*Math.exp(-delta*.0016),point(event.clientX,event.clientY));};
    const media=matchMedia("(prefers-reduced-motion: reduce)");
    const preference=()=>{reduced.current=media.matches;if(media.matches){engine.current?.simulation.alphaTarget(0).tick(120);paint();persist();}};
    const blur=()=>endGesture();element.addEventListener("wheel",wheel,{passive:false});media.addEventListener("change",preference);window.addEventListener("blur",blur);
    return()=>{element.removeEventListener("wheel",wheel);media.removeEventListener("change",preference);window.removeEventListener("blur",blur);endGesture();if(frame.current)cancelAnimationFrame(frame.current);frame.current=0;engine.current?.simulation.stop();persist();};
  },[]);
  // Coordinates are owned by the simulation; React updates only labels, focus and controls.
  useEffect(()=>{paint();});
  const pinned=!!(selected&&saved.current.pins[selected]);void pinVersion;
  return <section className="knowledge-canvas" aria-label="知识关系图">
    <div className="knowledge-canvas-caption">{graph.nodes.length} 个主题 · {graph.links.length} 条关联</div>
    <svg ref={svg} className="knowledge-network" viewBox="-600 -360 1200 720" tabIndex={0} aria-label="AI 知识网络" aria-describedby="knowledge-graph-help" onPointerDown={event=>start(event)} onPointerMove={move} onPointerUp={event=>endGesture(event.pointerId)} onPointerCancel={event=>endGesture(event.pointerId)} onLostPointerCapture={event=>endGesture(event.pointerId)} onContextMenu={event=>event.preventDefault()} onKeyDown={event=>{
      if(event.key==="+"||event.key==="="){event.preventDefault();zoomAt(camera.current.zoom*1.25);}else if(event.key==="-"){event.preventDefault();zoomAt(camera.current.zoom/1.25);}else if(event.key==="Home"){event.preventDefault();fit();}else if(event.key==="Escape"){endGesture();onSelect(null);}else if(event.key.startsWith("Arrow")){event.preventDefault();const step=event.shiftKey?100:35;setCamera({...camera.current,x:camera.current.x+(event.key==="ArrowLeft"?step:event.key==="ArrowRight"?-step:0),y:camera.current.y+(event.key==="ArrowUp"?step:event.key==="ArrowDown"?-step:0)});persist();}
    }}>
      <g ref={world}>
        {graph.links.map(link=><line key={graphLinkKey(link.source,link.target)} ref={element=>{const key=graphLinkKey(link.source,link.target);if(element)lineElements.current.set(key,element);else lineElements.current.delete(key);}} strokeWidth={Math.min(2.5,.7+Math.log1p(link.count)*.35)} className={focus&&(link.source===focus||link.target===focus)?"is-connected":""}/>)}
        {graph.nodes.map(node=>{const radius=graphNodeRadius(node);return <g key={node.id} ref={element=>{if(element)nodeElements.current.set(node.id,element);else nodeElements.current.delete(node.id);}} className={`knowledge-node ${node.id.startsWith("understanding:")?"is-understanding":node.id.startsWith("source:")?"is-source":""} ${selected===node.id?"is-selected":""} ${hovered===node.id?"is-hovered":""} ${focus&&focus!==node.id&&!connected.has(node.id)?"is-dim":""} ${saved.current!.pins[node.id]?"is-pinned":""}`} role="button" tabIndex={0} aria-label={`${node.title}，被引用${node.references}次，提及${node.mentionCount}次`} onPointerDown={event=>start(event,node.id)} onPointerEnter={()=>setHovered(node.id)} onPointerLeave={()=>setHovered(null)} onClick={event=>{event.stopPropagation();if(Date.now()>suppressClickUntil.current)onSelect(node.id);}} onDoubleClick={event=>{event.stopPropagation();if(Date.now()>suppressClickUntil.current)onOpen(node.id);}} onContextMenu={event=>{event.preventDefault();event.stopPropagation();onSelect(node.id);togglePin(node.id);}} onKeyDown={event=>{if(event.key==="Enter"){event.preventDefault();event.stopPropagation();onSelect(node.id);onOpen(node.id);}else if(event.key===" "){event.preventDefault();event.stopPropagation();onSelect(node.id);}}}>
          <title>{node.title}{saved.current!.pins[node.id]?" · 已固定":""}</title><rect className="knowledge-node-hit" x={-radius-7} y={-radius-7} width={(radius+7)*2} height={radius*2+40}/><circle r={radius}/><text y={radius+16} textAnchor="middle">{node.title.length>18?`${node.title.slice(0,17)}…`:node.title}</text>
        </g>;})}
      </g>
    </svg>
    {!graph.nodes.length?<div className="knowledge-empty"><strong>暂无匹配的主题</strong><p>导入你的文章，或调整关键词与显示范围。</p></div>:null}
    <div className="knowledge-graph-options">{selected&&graph.nodes.some(node=>node.id===selected)?<button className="knowledge-pin-button" aria-pressed={pinned} onClick={()=>togglePin(selected)}>{pinned?<PinOff size={13}/>:<Pin size={13}/>} {pinned?"取消固定":"固定主题"}</button>:null}<details><summary aria-label="图谱设置"><SlidersHorizontal size={15}/></summary><label>主题间距<input aria-label="主题间距" type="range" min={.3} max={2.5} step={.1} value={repel} onChange={event=>setRepel(Number(event.target.value))}/></label><label>连线长度<input aria-label="连线长度" type="range" min={60} max={220} step={5} value={distance} onChange={event=>setDistance(Number(event.target.value))}/></label></details></div>
    <div className="knowledge-zoom"><button aria-label="缩小知识网" onClick={()=>zoomAt(camera.current.zoom/1.25)}><Minus size={14}/></button><button aria-label="适应画布" title="适应画布" onClick={fit}><Maximize2 size={13}/><span>{Math.round(zoom*100)}%</span></button><button aria-label="放大知识网" onClick={()=>zoomAt(camera.current.zoom*1.25)}><Plus size={14}/></button><button aria-label="重新排布知识图" title="重新排布" onClick={rearrange}><RotateCcw size={13}/></button></div>
    <span id="knowledge-graph-help" className="knowledge-graph-help">拖动主题 · 空白处平移 · 滚轮缩放</span>
  </section>;
}
