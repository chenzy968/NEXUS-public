import assert from "node:assert/strict";
import test from "node:test";
import {retryLayoutWrite} from "../src/shared/layout-write.ts";
test("a transient Windows file lock is retried without dropping the pending layout",async()=>{
  const delays:number[]=[];let writes=0,saved="";
  await retryLayoutWrite(async()=>{writes++;if(writes<3)throw Object.assign(new Error("locked"),{code:"EPERM"});saved="latest layout";},async ms=>{delays.push(ms);});
  assert.equal(writes,3);assert.equal(saved,"latest layout");assert.deepEqual(delays,[20,60]);
});
test("persistent file locks and non-transient errors remain visible to the editor",async()=>{
  let writes=0;await assert.rejects(retryLayoutWrite(async()=>{writes++;throw Object.assign(new Error("busy"),{code:"EBUSY"});},async()=>{}),/busy/);assert.equal(writes,4);
  writes=0;await assert.rejects(retryLayoutWrite(async()=>{writes++;throw Object.assign(new Error("invalid path"),{code:"ENOENT"});},async()=>{}),/invalid path/);assert.equal(writes,1);
});
