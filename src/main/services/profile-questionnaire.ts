import { createHash } from "node:crypto";
import { readFile, readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { app } from "electron";
import { z } from "zod";
import { buildProfileNotes, emptyProfileDraft, profileDraftInputSchema, profileDraftSchema, profileGroupSchema, profilePublishInputSchema, type ProfileQuestionnaireState, type ProfilePublishResult } from "../../shared/profile-questionnaire";
import { listNoteDocuments } from "./notes";
import { mutateAiRecords, upsertAiRecord } from "./knowledge-records";
import { writeJsonAtomic } from "./settings-store";

const hash=(value:unknown)=>createHash("sha256").update(JSON.stringify(value)).digest("hex");
const savedEntrySchema=z.object({id:z.string().min(1).max(500),fingerprint:z.string(),answerHash:z.string()});
const storedSchema=z.object({draft:profileDraftSchema,saved:z.record(profileGroupSchema,savedEntrySchema).default({}),savedAt:z.string().optional()}).strict();
type Stored=z.infer<typeof storedSchema>;
let writeChain=Promise.resolve();
function serialized<T>(operation:()=>Promise<T>):Promise<T>{const job=writeChain.then(operation);writeChain=job.then(()=>undefined,()=>undefined);return job;}
const sourceKey=hash("NEXUS AI profile v2");
const profilePath=()=>join(app.getPath("userData"),"profile-questionnaire.json");
async function readStored():Promise<Stored>{
  try{return storedSchema.parse(JSON.parse(await readFile(profilePath(),"utf8")));}
  catch(error){if((error as NodeJS.ErrnoException).code!=="ENOENT")throw new Error("问卷草稿无法读取，原文件已保留。");}
  const files=(await readdir(app.getPath("userData"))).filter(name=>/^profile-questionnaire-[a-f0-9]{20}\.json$/.test(name));
  const candidates=await Promise.all(files.map(async name=>({path:join(app.getPath("userData"),name),at:(await stat(join(app.getPath("userData"),name))).mtimeMs})));
  for(const file of candidates.sort((a,b)=>b.at-a.at)){
    const stored=storedSchema.safeParse(JSON.parse(await readFile(file.path,"utf8")));
    if(stored.success)return{...stored.data,saved:{}};
  }
  return{draft:emptyProfileDraft(),saved:{}};
}
function checkSource(key:string){if(key!==sourceKey)throw new Error("问卷存储已升级，请重新打开了解我。");}
export async function loadProfileQuestionnaire():Promise<ProfileQuestionnaireState>{
  await writeChain;
  await listNoteDocuments();
  const stored=await readStored();
  return{draft:stored.draft,source:{mode:"local",directory:app.getPath("userData"),vaultName:null},sourceKey,savedAt:stored.savedAt};
}
export async function saveProfileDraft(input:unknown):Promise<void>{
  const parsed=profileDraftInputSchema.parse(input);checkSource(parsed.sourceKey);
  return serialized(async()=>{const stored=await readStored();await writeJsonAtomic(profilePath(),{...stored,draft:parsed.draft});});
}
export async function publishProfileQuestionnaire(input:unknown):Promise<ProfilePublishResult>{
  const parsed=profilePublishInputSchema.parse(input);checkSource(parsed.sourceKey);
  return serialized(async()=>{
    const stored=await readStored(), previews=buildProfileNotes(parsed.draft).filter(note=>parsed.groups.includes(note.group));
    if(previews.length!==parsed.groups.length||parsed.groups.some(group=>!parsed.draft.includeGroups.includes(group)))throw new Error("选中的主题还没有填写内容或未勾选保存。");
    const savedAt=new Date().toISOString(),date=new Date(savedAt).toLocaleString("zh-CN",{timeZone:"Asia/Shanghai",hour12:false});
    const next:Stored={draft:parsed.draft,saved:{...stored.saved},savedAt};
    const result:ProfilePublishResult={notes:[],preservedEdits:0,savedAt};
    await mutateAiRecords(async store=>{
      for(const preview of previews){
        const key=`questionnaire:${preview.group}`,previous=store.records.find(record=>record.key===key),answerHash=hash(preview);
        const unchanged=previous&&stored.saved[preview.group]?.answerHash===answerHash;
        if(previous&&!unchanged&&previous.history.length)result.preservedEdits++;
        const note=unchanged?previous.note:upsertAiRecord(store,{key,title:preview.title,content:`填写时间：${date}（中国标准时间）\n\n${preview.content}`,origin:"questionnaire",personal:preview.group!=="mini"});
        next.saved[preview.group]={id:note.id,fingerprint:hash(note.content),answerHash};result.notes.push({group:preview.group,id:note.id,title:note.title});
      }
      await writeJsonAtomic(profilePath(),next);
    });
    return result;
  });
}
