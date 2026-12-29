import { invitationLabel } from './profileLinks';
import { splitMessageLinks } from './messageLinks';

// Labels are for display only. The anchor, long-press and forwarding handlers
// always use the original URL, including any query or fragment.
export function linkLabel(url:string, original=url){
  const invite=invitationLabel(url);
  if(invite)return invite+' · studdybuddyapp.com';
  if(original.length<=40)return original;
  const destination=new URL(url);
  const host=(destination.protocol==='http:'?'http://':'')+destination.host;
  const first=destination.pathname.split('/')[1];
  const hint=/^[A-Za-z][A-Za-z0-9_-]{0,15}$/.test(first)?'/'+first:'';
  return host+hint+'/…';
}
export function compactMessage(text:string){
  if(text.length<=40||!text.includes('.'))return text;
  return splitMessageLinks(text).map(p=>p.url?linkLabel(p.url,p.text):p.text).join('');
}
