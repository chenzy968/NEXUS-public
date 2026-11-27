import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY, type SimulationLinkDatum, type SimulationNodeDatum } from "d3-force";
import type { KnowledgeGraph, KnowledgeNode } from "./knowledge.ts";
import type { GraphPoint } from "./knowledge-camera.ts";

export interface KnowledgeParticle extends KnowledgeNode, SimulationNodeDatum { x:number; y:number; radius:number }
export interface KnowledgeSpring extends SimulationLinkDatum<KnowledgeParticle> { count:number; key:string }
export const graphNodeRadius=(node:KnowledgeNode)=>6+Math.min(20,3*Math.log2(1+node.references+node.mentionCount));
export const graphLinkKey=(source:string,target:string)=>JSON.stringify([source,target]);
export function createKnowledgeSimulation(graph:KnowledgeGraph,positions:Record<string,GraphPoint>={},pins:Record<string,GraphPoint>={},settings={repel:1,distance:110}){
  const nodes:KnowledgeParticle[]=graph.nodes.map((node,index)=>({
    ...node,x:positions[node.id]?.x??Math.cos(index*2.399963)*Math.sqrt(index+1)*55,
    y:positions[node.id]?.y??Math.sin(index*2.399963)*Math.sqrt(index+1)*48,
    radius:graphNodeRadius(node),vx:0,vy:0,fx:pins[node.id]?.x??null,fy:pins[node.id]?.y??null,
  }));
  const byId=new Map(nodes.map(node=>[node.id,node]));
  const links:KnowledgeSpring[]=graph.links.filter(link=>byId.has(link.source)&&byId.has(link.target)).map(link=>({...link,key:graphLinkKey(link.source,link.target)}));
  const simulation=forceSimulation(nodes).stop()
    .force("charge",forceManyBody<KnowledgeParticle>().strength(-900*settings.repel).distanceMin(24).distanceMax(1800))
    .force("links",forceLink<KnowledgeParticle,KnowledgeSpring>(links).id(node=>node.id).distance(link=>settings.distance+(link.source as KnowledgeParticle).radius+(link.target as KnowledgeParticle).radius).strength(link=>Math.min(.22,.09+Math.log1p(link.count)*.015)))
    .force("collision",forceCollide<KnowledgeParticle>().radius(node=>node.radius+16).strength(.85).iterations(2))
    .force("x",forceX(0).strength(.018)).force("y",forceY(0).strength(.025))
    .velocityDecay(.36).alphaDecay(.055).alphaMin(.003);
  return {nodes,links,byId,simulation};
}
export type KnowledgeSimulation = ReturnType<typeof createKnowledgeSimulation>;
