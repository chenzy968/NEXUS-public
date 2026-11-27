import assert from "node:assert/strict";
import test from "node:test";
import { createDefaultLayout, createDefaultTaskbarLayout } from "../src/shared/layout-presets.ts";
import { layoutTargetSchema, migrateLayoutDocument } from "../src/shared/layout.ts";
import { validateTargetLayout } from "../src/shared/taskbar-layout.ts";

test("taskbar migration copies appearance and widget settings once into an independent document",()=>{
  const island=createDefaultLayout();island.compact.canvas.backgroundColor="#112233";
  island.compact.items.find(item=>item.widgetId==="hardware.monitor")!.props={metrics:[{id:"gpu.0.temperature",label:"GPU"}],intervalSeconds:3};
  const before=structuredClone(island),taskbar=createDefaultTaskbarLayout(island,{width:400,height:36});
  assert.equal(taskbar.compact.canvas.width,400);assert.equal(taskbar.compact.canvas.height,36);assert.equal(taskbar.compact.canvas.backgroundColor,"#112233");
  assert.ok(taskbar.compact.items.some(item=>item.widgetId==="desktop.drag-handle"));
  assert.deepEqual(taskbar.compact.items.find(item=>item.widgetId==="hardware.monitor")!.props,island.compact.items.find(item=>item.widgetId==="hardware.monitor")!.props);
  taskbar.compact.canvas.backgroundColor="#abcdef";taskbar.compact.items.find(item=>item.widgetId==="hardware.monitor")!.props.intervalSeconds=10;
  taskbar.expanded.items[0].typography.changed={fontSize:24};
  assert.deepEqual(island,before);
  assert.ok(taskbar.compact.items.every(item=>item.rect.x>=0&&item.rect.y>=0&&item.rect.x+item.rect.w<=400&&item.rect.y+item.rect.h<=36));
});
test("taskbar and island validate independently without changing the v2 document format",()=>{
  const taskbar=createDefaultTaskbarLayout(undefined,{width:300,height:28});
  assert.equal(validateTargetLayout(migrateLayoutDocument(taskbar),"taskbar").version,2);
  assert.throws(()=>validateTargetLayout({...taskbar,compact:{...taskbar.compact,canvas:{...taskbar.compact.canvas,height:49}}},"taskbar"),/任务栏/);
  assert.throws(()=>validateTargetLayout(taskbar,"island"),/灵动岛/);
  assert.equal(validateTargetLayout(createDefaultLayout(),"island").compact.canvas.height,38);
  for(const value of ["../notes","C:/layout.json",{},null]) assert.equal(layoutTargetSchema.safeParse(value).success,false);
});
test("profile initialization accepts long existing IDs and keeps generated instance IDs unique",()=>{
  const source=createDefaultLayout();source.expanded.items.forEach((item,index)=>{item.instanceId="x".repeat(118)+String(index).padStart(2,"0");});
  const profile=createDefaultTaskbarLayout(source),parsed=migrateLayoutDocument(profile);
  assert.equal(new Set(parsed.expanded.items.map(item=>item.instanceId)).size,parsed.expanded.items.length);
  assert.ok(parsed.expanded.items.every(item=>item.instanceId.length<=120));
});
