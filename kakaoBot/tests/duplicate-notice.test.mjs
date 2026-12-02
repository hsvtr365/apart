import test from 'node:test';
import assert from 'node:assert/strict';
import {duplicateNotices} from '../src/duplicate-notice.mjs';
const post={title:'제10차 정기 회의',body:'입주자 회의실',category:'NOTICE',noticeStartDate:'2026-10-21',noticeEndDate:'2026-10-30'};
const found=posts=>({today:'2026-10-21',posts,truncated:false});
test('different images/titles can match by AI but unrelated or hidden candidates cannot supply links',async()=>{
  const existing={...post,id:'old',title:'10차 입주자대표회의'};
  const ai={duplicateNotice:async({candidates})=>{assert.deepEqual(candidates.map(p=>p.id),['old']);return{ids:['old']};}};
  assert.deepEqual((await duplicateNotices(post,{search:async()=>found([existing,{...existing,id:'hidden',hidden:true}])},ai)).map(p=>p.id),['old']);
  await assert.rejects(duplicateNotices(post,{search:async()=>found([existing])},{duplicateNotice:async()=>({ids:['invented']})}),e=>e.code==='ai-duplicate-response-invalid');
});
test('same title in another period is not duplicate; truncated search gets a targeted lookup',async()=>{
  assert.deepEqual(await duplicateNotices(post,{search:async()=>found([{...post,id:'past',noticeStartDate:'2025-10-21',noticeEndDate:'2025-10-30'}])},{}),[]);
  const calls=[];
  const result=await duplicateNotices(post,{search:async input=>{calls.push(input);return calls.length===1?{...found([]),truncated:true}:found([{...post,id:'exact'}]);}},{duplicateNotice:async()=>({ids:['exact']})});
  assert.equal(result[0].id,'exact');assert.equal(calls[1].query,post.title);
});

 test('recurring meetings compare photo even when titles and posting periods match',async()=>{
 const old={...post,id:'old',body:'11월 20일 개최'}; const images=[{base64:'sample'}];
 const ai={duplicateNotice:async d=>{assert.deepEqual(d.images,images);return {ids:[]}}};
 assert.deepEqual(await duplicateNotices({...post,body:'11월 27일 개최'}, {search:async()=>found([old])},ai,images),[]);
 });
