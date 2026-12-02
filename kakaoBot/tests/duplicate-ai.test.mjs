import test from 'node:test';
import assert from 'node:assert/strict';
import {createAI} from '../src/ai.mjs';
const data={post:{title:'공고'},candidates:[{id:'existing',title:'공고'}]};
test('duplicate comparison enforces candidate IDs in JSON schema and normalizes legacy empty array',async()=>{
 let body;
 const ai=createAI({}, {request:async(_u,init)=>{body=JSON.parse(init.body);return {message:{content:'[]'}};}});
 assert.deepEqual(await ai.duplicateNotice(data),{ids:[]});
 assert.equal(body.format.type,'object');assert.deepEqual(body.format.required,['ids']);
 assert.deepEqual(body.format.properties.ids.items.enum,['existing']);
});
test('malformed duplicate output is retried only once and cannot invent links',async()=>{
 let calls=0;
 const ai=createAI({}, {request:async()=>{calls++;return {message:{content:calls===1?'null':'{"ids":["existing"]}'}};}});
 assert.deepEqual(await ai.duplicateNotice(data),{ids:['existing']});assert.equal(calls,2);
 let invalidCalls=0;
 const invalid=createAI({}, {request:async()=>{invalidCalls++;return {message:{content:'{"ids":["invented"]}'}};}});
 await assert.rejects(invalid.duplicateNotice(data),e=>e.code==='ai-duplicate-response-invalid');assert.equal(invalidCalls,2);
});
