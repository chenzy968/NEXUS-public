import assert from "node:assert/strict";
import test from "node:test";
import { createKnowledgeSimulation } from "../src/shared/knowledge-layout.ts";
import { fitGraphCamera, graphToView, readGraphView, viewToGraph, zoomGraphAt } from "../src/shared/knowledge-camera.ts";
import { knowledgeMetaSchema, type KnowledgeGraph } from "../src/shared/knowledge.ts";

function graph():KnowledgeGraph{return{mode:"local-vector",indexedAt:"",nodes:["a","b","c"].map((id,index)=>({...knowledgeMetaSchema.parse({}),id,title:id,path:id,excerpt:"",references:index,backlinks:index,outgoing:0})),links:[{source:"a",target:"b",count:1}]};}
test("dragging a fixed particle pulls linked particles and release allows the graph to settle",()=>{
  const input=graph(),before=JSON.stringify(input),model=createKnowledgeSimulation(input);model.simulation.tick(200);
  const a=model.byId.get("a")!,b=model.byId.get("b")!,old={x:b.x,y:b.y};a.fx=a.x+180;a.fy=a.y-90;
  model.simulation.alpha(.8).tick(40);assert.equal(a.x,a.fx);assert.equal(a.y,a.fy);assert.ok(Math.hypot(b.x-old.x,b.y-old.y)>10);
  const released={x:a.x,y:a.y};a.fx=null;a.fy=null;model.simulation.alpha(.5).tick(180);assert.ok(Math.hypot(a.x-released.x,a.y-released.y)>10);assert.ok(model.nodes.every(node=>Number.isFinite(node.x)&&Number.isFinite(node.y)));assert.equal(JSON.stringify(input),before);model.simulation.stop();
});
test("pinned positions stay exact under the forces and restore without mutating saved state",()=>{
  const pins={a:{x:200,y:-100}},before=JSON.stringify(pins),model=createKnowledgeSimulation(graph(),{b:{x:90,y:80}},pins);model.simulation.tick(300);assert.equal(model.byId.get("a")!.x,200);assert.equal(model.byId.get("a")!.y,-100);assert.equal(JSON.stringify(pins),before);model.simulation.stop();
});
test("zoom keeps the graph point under the cursor stable after panning, including zoom bounds",()=>{
  const camera={x:143,y:-57,zoom:1.7},anchor={x:320,y:-190},world=viewToGraph(anchor,camera);
  for(const factor of [.01,.8,2,100]){const next=zoomGraphAt(camera,camera.zoom*factor,anchor),projected=graphToView(world,next);assert.ok(Math.abs(projected.x-anchor.x)<1e-9);assert.ok(Math.abs(projected.y-anchor.y)<1e-9);assert.ok(next.zoom>=.15&&next.zoom<=5);}
});
test("fit respects graph bounds and saved view data rejects invalid coordinates",()=>{
  const nodes=[{x:-1000,y:-700,radius:20},{x:1200,y:900,radius:12}],camera=fitGraphCamera(nodes);
  assert.ok(nodes.every(node=>{const point=graphToView(node,camera);return Math.abs(point.x)<600&&Math.abs(point.y)<360;}));
  const restored=readGraphView(JSON.stringify({version:1,camera:{x:1,y:2,zoom:100},positions:{valid:{x:20,y:40},bad:{x:null,y:1}},pins:{a:{x:10,y:20}},repel:100,distance:-9}));
  assert.equal(restored.camera.zoom,5);assert.deepEqual(Object.keys(restored.positions),["valid"]);assert.equal(restored.repel,2.5);assert.equal(restored.distance,60);assert.equal(readGraphView("{invalid").camera.zoom,1);
});
