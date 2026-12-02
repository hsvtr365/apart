// Application schedule, driven by the existing Mac bot loop; no extra process.
export function createDailyNews({env,queue,build,now=Date.now}) {
 const allowed=(env.ALLOWED_ROOM_IDS||'').split(',').filter(Boolean);
 const rooms=(env.DAILY_NEWS_ROOM_IDS||env.ALLOWED_ROOM_IDS||'').split(',').filter(id=>id&&allowed.includes(id));
 const retries=new Map(), startedAt=now();
 return {async tick(){
  if(env.DAILY_NEWS_ENABLED!=='true')return [];
  const at=now(),date=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul'}).format(new Date(at));
  const hour=Number(new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Seoul',hour:'2-digit',hourCycle:'h23'}).format(new Date(at)));
  const scheduledAt=Date.parse(`${date}T09:00:00+09:00`);
  if(hour<9 || scheduledAt<=startedAt)return []; // No catch-up merely because the server restarted.
  const id=`daily-news:${date}`,results=[];
  for(const roomId of rooms){
   if(queue.has({id,roomId,kind:'schedule'})||(retries.get(roomId)||0)>at)continue;
   try{
    const result=await build({roomId,date});
    if(!result?.reply||result.code||result.ignored)throw Error('daily-news-build-failed');
    const expiresAt=Date.parse(`${date}T00:00:00+09:00`)+86400000;
    queue.enqueue({id,roomId,kind:'schedule',text:`${date} 오늘의 소식\n\n${result.reply}`,createdAt:at,expiresAt});
    results.push({roomId,queued:true});
   }catch{retries.set(roomId,at+60000);results.push({roomId,queued:false});}
  }
  return results;
 }};
}
