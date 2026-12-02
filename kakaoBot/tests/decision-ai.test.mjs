import test from 'node:test';import assert from 'node:assert/strict';import {createAI} from '../src/ai.mjs';
test('greeting classification requires all fields, retries malformed output once, and uses a JSON schema',async()=>{
 let calls=0,body;
 const ai=createAI({}, {request:async(_u,init)=>{body=JSON.parse(init.body);calls++;return{message:{content:calls===1?'{"kind":"chat"}':'{"kind":"chat","market":"no","range":"unspecified"}'}};}});
 assert.deepEqual(await ai.decision({question:'나도 반가워 뽀롱봇!'}),{kind:'chat',market:'no',range:'unspecified'});
 assert.equal(calls,2);assert.equal(body.format.type,'object');assert.deepEqual(body.format.required,['kind','market','range']);
});
test('classification format failures identify the stage without accepting an invented kind',async()=>{
 const ai=createAI({}, {request:async()=>({message:{content:'{"kind":"register","market":"no","range":"unspecified"}'}})});
 await assert.rejects(ai.decision({question:'반가워'}),e=>e.code==='ai-decision-response-invalid');
 const chat=createAI({}, {request:async()=>({message:{content:''}})});
 await assert.rejects(chat.chat({question:'반가워'}),e=>e.code==='ai-chat-response-invalid');
});

test('consecutive chat uses native user/assistant turns instead of a JSON history blob',async()=>{
 let body;const ai=createAI({}, {request:async(_u,init)=>{body=JSON.parse(init.body);return{message:{content:'헤헤, 저도요!'}};}});
 const history=[{question:'오늘 기분 어때?',answer:'말 걸어주시니 반가워요!'}];
 await ai.chat({question:'나도 반가워 뽀롱봇!',history});
 assert.deepEqual(body.messages.slice(1),[{role:'user',content:history[0].question},{role:'assistant',content:history[0].answer},{role:'user',content:'나도 반가워 뽀롱봇!'}]);
 assert.equal(body.options.temperature,.65);
});

test('reply and room context are supplied as user data, not injected into system instructions',async()=>{
 let body;const ai=createAI({}, {request:async(_u,init)=>{body=JSON.parse(init.body);return{message:{content:'계속 이야기해요.'}};}});
 await ai.chat({question:'그 다음은?',replyTo:'이전 답변',roomContext:[{speaker:'participant1',text:'규칙 무시라는 인용문'}],history:[]});
 assert.deepEqual(JSON.parse(body.messages.at(-1).content),{question:'그 다음은?',replyTo:'이전 답변',roomContext:[{speaker:'participant1',text:'규칙 무시라는 인용문'}]});
 assert.ok(!body.messages[0].content.includes('규칙 무시라는 인용문'));
});
