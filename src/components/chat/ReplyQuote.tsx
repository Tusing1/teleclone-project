import type { MessageWithSender } from '@/types/chat';
import {excerpt,legacyQuote} from '@/lib/replyContext';
import {cn} from '@/lib/utils';

export interface QuoteProps { original?:MessageWithSender; jump?:(id:string)=>void }
export function presentedReply(message:MessageWithSender){
  const legacy=message.reply_to_message_id||message.file_url?null:legacyQuote(message.content||'');
  return {legacy,row:legacy?{...message,content:legacy.body}:message};
}
export function ReplyQuote({message,original,jump,own}:QuoteProps&{message:MessageWithSender;own?:boolean}){
  const target=message.reply_to_message_id;
  const {legacy}=presentedReply(message);
  if(!target && !legacy)return null;
  const label=original?.sender?.full_name||original?.sender?.username||(legacy?'Quoted text':'Reply');
  const preview=original?excerpt(original):legacy?legacy.name+': '+legacy.text:'View original message';
  const content=<><span className="block truncate font-semibold">{label}</span>
    <span className="line-clamp-2 break-words opacity-90">{preview}</span></>;
  const classes=cn('mx-2 mt-2 block w-[calc(100%-1rem)] min-w-0 rounded-lg border-l-[3px] px-2.5 py-1.5 text-left text-xs leading-4 [overflow-wrap:anywhere]',
    own?'border-current bg-black/10':'border-primary bg-primary/10 text-foreground');
  return target && jump ? <button type="button" className={classes} aria-label={'Go to original message · '+label}
    onClick={()=>jump(target)}>{content}</button> : <div className={classes}>{content}</div>;
}
