export const profileBase = 'https://studdybuddyapp.com/profile#';
export const validCode = (value:string) => /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);

type Kind='quiz'|'profile'|'invite';
const base='https://studdybuddyapp.com/';
const paths={quiz:'q',profile:'p',invite:'i'};

// A compact, reversible representation. Never truncate any bits of an invitation.
function encode(hex:string) {
  const bytes=hex.match(/../g)!.map(pair=>parseInt(pair,16));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
}
function unpack(text:string, channel=false){
  if(!(channel?/^[\w-]{11}$/:/^[\w-]{22}$/).test(text))return '';
  const bytes=atob(text.replace(/-/g,'+').replace(/_/g,'/')+(channel?'=':'=='));
  const hex=Array.from(bytes,c=>c.charCodeAt(0).toString(16).padStart(2,'0')).join('');
  if(encode(hex)!==text)return '';
  if(channel)return hex;
  const code=hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/,'$1-$2-$3-$4-$5');
  return validCode(code)?code:'';
}

export function shortLink(kind:Kind,code:string) {
  if(kind==='invite'){
    if(!/^[0-9a-f]{16}$/.test(code)){
      if(!/^[\w-]{4,128}$/.test(code))throw Error('Invalid invitation');
      return base+'invite/'+code;
    }
  }else if(!validCode(code))throw Error('Invalid link');
  return base+paths[kind]+'#'+encode(code.replace(/-/g,''));
}

export function invitationCode(kind:Kind,pathname:string,hash:string){
  const token=hash.slice(1);
  if(pathname==='/'+paths[kind])return unpack(token,kind==='invite');
  return kind!=='invite'&&validCode(token)?token:'';
}

export function studyLink(text:string){
  const m=/^https:\/\/(?:www\.)?studdybuddyapp\.com\/(profile|quiz|p|q)#([\w-]+)$/i.exec(text.trim());
  if(!m)return null;
  const path=m[1].toLowerCase();
  const kind=path==='q'||path==='quiz'?'quiz':'profile';
  const code=invitationCode(kind,'/'+path,'#'+m[2]);
  return code?{kind,code}:null;
}
export function profileCode(text:string){
  const link=studyLink(text);
  return link?.kind==='profile'?link.code:null;
}
export function invitationPath(url:string){
  const card=studyLink(url);
  if(card)return '/'+card.kind+'#'+card.code;
  const compact=/^https:\/\/(?:www\.)?studdybuddyapp\.com\/i#([\w-]+)$/.exec(url);
  if(compact&&unpack(compact[1],true))return '/i#'+compact[1];
  const invite=/^https:\/\/(?:www\.)?studdybuddyapp\.com(\/invite\/[a-zA-Z0-9_-]{4,128})$/.exec(url);
  return invite?.[1]??null;
}
export function invitationLabel(url:string){
  const path=invitationPath(url);
  return !path?null:path.startsWith('/quiz#')?'Study quiz':path.startsWith('/profile#')?'StudyGram profile':'Channel invitation';
}
