export const profileBase = 'https://studdybuddyapp.com/profile#';
export const validCode = (value:string) => /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
export function profileCode(text:string){
  const value=text.trim();
  const code=value.slice(profileBase.length);
  return value.startsWith(profileBase) && validCode(code) ? code : null;
}
