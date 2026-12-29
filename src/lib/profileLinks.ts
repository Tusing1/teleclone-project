export const profileBase = 'https://studdybuddyapp.com/profile#';
export const validCode = (value:string) => /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
export function studyLink(text:string){
  const m=/^https:\/\/(?:www\.)?studdybuddyapp\.com\/(profile|quiz)#([a-f0-9-]+)$/i.exec(text.trim());
  return m && validCode(m[2]) ? {kind:m[1].toLowerCase(),code:m[2]}:null;
}
export function profileCode(text:string){
  const link=studyLink(text);
  return link?.kind==='profile'?link.code:null;
}

export function invitationPath(url:string){
  const card=studyLink(url);
  if(card)return '/'+card.kind+'#'+card.code;
  const invite=/^https:\/\/(?:www\.)?studdybuddyapp\.com(\/invite\/[a-zA-Z0-9_-]{4,128})$/.exec(url);
  return invite?.[1]??null;
}
