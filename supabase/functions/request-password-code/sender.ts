import {createClient} from 'npm:@supabase/supabase-js@2.87.1';
import nodemailer from 'npm:nodemailer@11.4.1';

// This is only the verifier for a 384-bit random server credential. The
// credential itself lives outside the repository and never enters the browser.
const verifier='958bbfd4156118e68ff82bb24e2d2da47ccc750577203258cce00bac9dc1ceee';
const mailbox='reset@studdybuddyapp.com';
const result=(status:number)=>new Response(null,{status,headers:{'Cache-Control':'no-store'}});
export function validEmail(value:unknown):value is string{
  return typeof value==='string' && value.length<=254 && /^[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/.test(value);
}
export function envelope(email:string,code:string){
  if(!validEmail(email)||!/^\d{6,10}$/.test(code))throw Error('Invalid mail parameters');
  return {
    from:{name:'StudyGram',address:mailbox},to:[{address:email,name:''}],
    subject:'Your StudyGram password reset code',
    text:['Enter this code on the StudyGram password reset page:',code,'',
      'Use only the newest code. Keep it private, even from StudyGram support.',
      'If you did not request this, ignore this email. Your password has not changed.'].join('\n'),
  };
}
export async function sendCode(email:string,password:string){
  const mail=nodemailer.createTransport({
    host:'smtp.titan.email',port:465,secure:true,
    auth:{user:mailbox,pass:password},tls:{servername:'smtp.titan.email',minVersion:'TLSv1.2',rejectUnauthorized:true},
    connectionTimeout:7000,greetingTimeout:6000,socketTimeout:10000,
    logger:false,debug:false,disableFileAccess:true,disableUrlAccess:true,
  });
  try{
    // Do not invalidate a working link if the SMTP setup is unavailable.
    await mail.verify();
    const client=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{
      auth:{autoRefreshToken:false,persistSession:false,detectSessionInUrl:false},
    });
    const {data,error}=await client.auth.admin.generateLink({type:'recovery',email});
    if(error||data?.user?.email?.toLowerCase()!==email.toLowerCase()||data.properties.verification_type!=='recovery')return false;
    const sent=await mail.sendMail(envelope(email,data.properties.email_otp));
    return sent.accepted?.length===1;
  }finally{mail.close();}
}
export async function handle(req:Request){
  if(req.method!=='POST'||req.headers.get('content-type')!=='application/json')return result(405);
  const key=req.headers.get('X-StudyGram-Gate')||'';
  if(!/^[a-zA-Z0-9_-]{64}$/.test(key))return result(403);
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(key))),b=>b.toString(16).padStart(2,'0')).join('');
  if(hash!==verifier)return result(403);
  const password=Deno.env.get('STUDYGRAM_TITAN_PASSWORD');
  if(!password)return result(503);
  if(Number(req.headers.get('content-length'))>512)return result(413);
  const input=await req.json().catch(()=>null);
  if(input?.check===true)return result(204);
  if(!validEmail(input?.email))return result(400);
  // The caller is the rate-limited server. No user enumeration or SMTP details in public responses.
  try{return result(await sendCode(input.email,password)?204:202);}catch{return result(502);}
}
