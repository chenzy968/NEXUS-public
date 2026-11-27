import assert from "node:assert/strict";
import test from "node:test";
import { isKnowledgeRecordId, isLegacyConversation, isLegacyQuestionnaire, knowledgeRecordInputSchema } from "../src/shared/knowledge-records.ts";
import { assistantActionSchema, assistantPlanSchema } from "../src/shared/assistant.ts";
test("personal knowledge IDs cannot be confused with user Markdown note IDs",()=>{
  assert.equal(isKnowledgeRecordId("memory:a"),true);assert.equal(isKnowledgeRecordId("profile:a"),true);
  assert.equal(isKnowledgeRecordId(Buffer.from("自己的笔记.md").toString("base64url")),false);
  assert.equal(knowledgeRecordInputSchema.safeParse({id:"memory:a",title:"偏好",content:"内容",path:"D:/outside"}).success,false);
});
test("legacy questionnaire detection requires its generated provenance, not a similar title",()=>{
  assert.equal(isLegacyQuestionnaire("填写时间：2026/11/16\n\n来源：NEXUS 可选问卷 · 用户自述\n\n## 称呼\n小陈"),true);
  assert.equal(isLegacyQuestionnaire("填写时间：2026/11/16\n\n来源：[Mini-IPIP 官方题目](https://example.com)"),true);
  assert.equal(isLegacyQuestionnaire("# 我的基本资料\n这是我自己的文章，不是问卷"),false);
  assert.equal(isLegacyQuestionnaire("我在文章中提到来源：NEXUS 可选问卷"),false);
});
test("legacy conversation detection requires a dated generated entry and a source quote",()=>{
  assert.equal(isLegacyConversation("- 2026/11/16 · 喜欢安静\n  > 原话：我喜欢安静"),true);
  assert.equal(isLegacyConversation("我自己的笔记里也可能出现原话两个字。"),false);
});
test("AI can mention knowledge and reinforce private memories while note mutations stay in the note layer",()=>{
  const memory={title:"学习偏好",content:"偏好安静的环境",evidence:"我喜欢安静",existingId:"memory:abc",relatedIds:["profile:def","understanding:ghi"]};
  assert.equal(assistantPlanSchema.safeParse({reply:"好的",actions:[],memory,mentionedIds:["memory:abc","understanding:ghi"]}).success,true);
  assert.equal(assistantPlanSchema.safeParse({reply:"好的",actions:[],memory:{...memory,existingId:"understanding:ghi"}}).success,false);
  assert.equal(assistantActionSchema.safeParse({type:"note.append",id:"memory:abc",content:"不能借笔记接口改记忆"}).success,false);
});
