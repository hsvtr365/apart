// Read-only, allowlisted system-feed diagnostic. Never sends or advances cursors.
import { KakaoSource } from '../src/mac-source.mjs';
import { parseJoin } from '../src/welcome.mjs';
const rooms=(process.env.ALLOWED_ROOM_IDS||'').split(',').filter(Boolean);
try {
  const source=new KakaoSource(process.env.KAKAOCLI_BIN||'kakaocli',rooms,process.env.BOT_SENDER_ID);
  await source.assertPolicy();
  for(const roomId of source.rooms){
    source.checkRoom(roomId);
    const rows=await source.query(`SELECT CAST(logId AS TEXT), message, CAST(sentAt AS TEXT) FROM NTChatMessage WHERE chatId=${roomId} AND type=0 ORDER BY logId DESC LIMIT 20`);
    let joins=0,members=0,unknown=0,leaves=0;
    for(const [id,text,sentAt] of rows){
      const event=parseJoin({id,roomId,messageType:0,text,occurredAt:Number(sentAt)*1000},{rooms:source.rooms,selfId:source.selfId});
      if(event){joins++;members+=event.members.length;}
      else {let type;try{type=JSON.parse(text)?.feedType;}catch{}if(type===2)leaves++;else unknown++;}
    }
    console.log(JSON.stringify({roomId,systemRows:rows.length,recognizedJoins:joins,recognizedMembers:members,leaves,unknown,readOnly:true,sent:false}));
  }
}catch{console.error(JSON.stringify({event:'welcome-check-failed'}));process.exitCode=1}
