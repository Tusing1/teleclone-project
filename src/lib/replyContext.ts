import type { MessageWithSender } from '@/types/chat';

// Older servers and cached rows have no reply column. Keep their drafts sendable.
export const replyTarget=(row?:MessageWithSender|null)=> row && row.reply_to_message_id!==undefined ? row.id : undefined;

export function legacyQuote(content:string){
  const m=/^(?:↪ ([^\r\n:]{1,80}): ([^\r\n]{1,300})\r?\n|> ([^\r\n:]{1,80}): ([^\r\n]{1,160})\r?\n\r?\n)([\s\S]+)$/.exec(content);
  return m?{name:m[1]||m[3],text:m[2]||m[4],body:m[5]}:null;
}
export function excerpt(row:MessageWithSender){
  const text=row.content||'';
  return ((row.reply_to_message_id?text:legacyQuote(text)?.body || text) || row.file_name || 'Attachment')
    .replace(/\s+/g,' ').trim().slice(0,160);
}
export function composeReply(body:string,row?:MessageWithSender|null){
  if (!row || replyTarget(row)) return body.trim();
  const name=(row.sender?.full_name || row.sender?.username || 'Student').replace(/[:\r\n]+/g,' ').slice(0,80);
  return '↪ '+name+': '+excerpt(row)+'\n'+body.trim();
}

export function findReply(message:MessageWithSender,rows:Map<string,MessageWithSender>){
  const id=message.reply_to_message_id;
  if(!id)return;
  const row=rows.get(id);
  if(row && row.conversation_id===message.conversation_id &&
    (row.reply_to_channel_message_id??null)===(message.reply_to_channel_message_id??null))return row;
}
