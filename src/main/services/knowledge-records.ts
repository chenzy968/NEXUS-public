import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { app } from "electron";
import { z } from "zod";
import { type NoteDocument } from "../../shared/domain";
import { knowledgeMetaSchema } from "../../shared/knowledge";
import { isLegacyConversation, isLegacyQuestionnaire, knowledgeRecordInputSchema, knowledgeRecordSchema, type KnowledgeRecord } from "../../shared/knowledge-records";
import { writeJsonAtomic } from "./settings-store";
import { PROFILE_GROUPS } from "../../shared/profile-questionnaire";

const schema = z.object({version:z.literal(1),records:z.array(knowledgeRecordSchema).max(5000),legacy:z.array(z.object({directory:z.string(),id:z.string(),recordId:z.string()})).max(10000),meta:z.record(knowledgeMetaSchema)}).strict();
type Store = z.infer<typeof schema>;
let chain = Promise.resolve();
const path = () => join(app.getPath("userData"),"ai-knowledge-records.json");
const hash = (value:string) => createHash("sha256").update(value).digest("hex");
async function readRaw():Promise<Store>{try{return schema.parse(JSON.parse(await readFile(path(),"utf8")));}catch(error){if((error as NodeJS.ErrnoException).code==="ENOENT")return{version:1,records:[],legacy:[],meta:{}};throw new Error("AI 知识资料无法读取，原记录已保留。");}}
export async function readAiRecords(){await chain;return readRaw();}
export function mutateAiRecords<T>(operation:(store:Store)=>T|Promise<T>):Promise<T>{const job=chain.then(async()=>{const store=await readRaw(), result=await operation(store);await writeJsonAtomic(path(),schema.parse(store));return result;});chain=job.then(()=>undefined,()=>undefined);return job;}
function makeNote(id:string,title:string,content:string,at:string):NoteDocument{return{id,title,content,updatedAt:at,relativePath:`${id.startsWith("profile:")?"自述资料":"对话记忆"}/${id.split(":").slice(1).join("_")}.md`,frontmatter:"",excerpt:content.replace(/[*_`>#]/g,"").replace(/\s+/g," ").slice(0,180)};}
export function upsertAiRecord(store:Store,input:{id?:string;key:string;title:string;content:string;origin:KnowledgeRecord["origin"];personal:boolean;at?:string}){
  const existing=input.id?store.records.find(record=>record.note.id===input.id):store.records.find(record=>record.key===input.key);
  if(input.id&&!existing)throw new Error("知识资料已不存在。");
  if(existing&&existing.note.title===input.title&&existing.note.content===input.content)return existing.note;
  const id=existing?.note.id??`${input.origin==="questionnaire"?"profile":"memory"}:${randomUUID()}`,at=input.at??new Date().toISOString();
  const history=existing?[{at:existing.note.updatedAt,title:existing.note.title,content:existing.note.content},...existing.history].slice(0,8):[];
  const record:KnowledgeRecord={note:makeNote(id,input.title,input.content,at),key:input.key,origin:input.origin,history};
  const index=store.records.findIndex(record=>record.note.id===id);if(index<0)store.records.push(record);else store.records[index]=record;
  store.meta[id]=knowledgeMetaSchema.parse(store.meta[id]??{personal:input.personal});return record.note;
}
/** Copies only records with NEXUS provenance. The source Markdown is never rewritten or deleted. */
export async function separateLegacyKnowledge(directory:string,docs:NoteDocument[]):Promise<NoteDocument[]>{
  const root=resolve(directory),current=await readAiRecords();
  let saved:Record<string,{id:string}>={},oldMeta:Record<string,unknown>={};
  try{saved=JSON.parse(await readFile(join(app.getPath("userData"),`profile-questionnaire-${hash(JSON.stringify(directory)).slice(0,20)}.json`),"utf8")).saved??{};}catch(error){if((error as NodeJS.ErrnoException).code!=="ENOENT")throw new Error("旧问卷记录无法读取，未修改源文件。");}
  try{oldMeta=JSON.parse(await readFile(join(app.getPath("userData"),`knowledge-${hash(directory).slice(0,20)}.json`),"utf8"));}catch(error){if((error as NodeJS.ErrnoException).code!=="ENOENT")throw new Error("旧知识记录无法读取，未修改源文件。");}
  const byId=new Map(Object.entries(saved).map(([group,value])=>[value.id,group]));
  const candidates=docs.filter(note=>byId.has(note.id)||isLegacyQuestionnaire(note.content)||((oldMeta[note.id] as {personal?:boolean}|undefined)?.personal&&isLegacyConversation(note.content)));
  const fresh=candidates.filter(note=>!current.legacy.some(item=>item.directory===root&&item.id===note.id));
  if(fresh.length)await mutateAiRecords(store=>{
    for(const note of fresh){if(store.legacy.some(item=>item.directory===root&&item.id===note.id))continue;
      const group=byId.get(note.id)??(isLegacyQuestionnaire(note.content)?PROFILE_GROUPS.find(group=>group.title===note.title)?.id:undefined),questionnaire=!!group||isLegacyQuestionnaire(note.content),key=questionnaire&&group?`questionnaire:${group}`:`legacy:${hash(root+"\0"+note.id)}`;
      let target=store.records.find(record=>record.key===key)?.note;
      if(!target)target=upsertAiRecord(store,{key,title:note.title,content:note.content,origin:questionnaire?"questionnaire":"conversation",personal:group!=="mini",at:note.updatedAt});
      const meta=knowledgeMetaSchema.safeParse(oldMeta[note.id]);if(meta.success)store.meta[target.id]=meta.data;
      store.legacy.push({directory:root,id:note.id,recordId:target.id});
    }
  });
  const hidden=new Set((fresh.length?(await readAiRecords()):current).legacy.filter(item=>item.directory===root).map(item=>item.id));
  return docs.filter(note=>!hidden.has(note.id));
}
export async function getAiRecord(input:unknown){const id=z.string().max(500).parse(input);return(await readAiRecords()).records.find(record=>record.note.id===id)??null;}
export async function editAiRecord(input:unknown){const value=knowledgeRecordInputSchema.parse(input);await mutateAiRecords(store=>{const record=store.records.find(record=>record.note.id===value.id);if(!record)throw new Error("资料已不存在。");upsertAiRecord(store,{...value,key:record.key,origin:record.origin,personal:store.meta[value.id]?.personal??false});});}
export async function deleteAiRecord(input:unknown){const id=z.string().max(500).parse(input);await mutateAiRecords(store=>{if(!store.records.some(record=>record.note.id===id))throw new Error("资料已不存在。");store.records=store.records.filter(record=>record.note.id!==id);delete store.meta[id];});}
