import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
function compile(path,imports={},globals={}){
  const {outputText}=ts.transpileModule(readFileSync(new URL('../src/'+path,import.meta.url),'utf8'),{fileName:path,compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React}});
  const exports={};
  vm.runInNewContext(outputText,{exports,require:key=>imports[key],...globals});
  return exports;
}
test('profile links only use the exact site and a random v4 fragment',()=>{
 const {profileCode,profileBase}=compile('lib/profileLinks.ts');
 const code='600f7c3a-63b5-4ef2-bb5d-f3334315fc51';
 assert.equal(profileCode(profileBase+code),code);
 const {invitationPath}=compile('lib/profileLinks.ts');
 assert.equal(profileCode('https://www.studdybuddyapp.com/profile#'+code),code);
 assert.equal(invitationPath('https://studdybuddyapp.com/quiz#'+code),'/quiz#'+code);
 assert.equal(invitationPath('https://www.studdybuddyapp.com/invite/Hello-01'),'/invite/Hello-01');
 for(const url of ['https://studdybuddyapp.com.invalid/quiz#'+code,'https://studdybuddyapp.com/quiz?token='+code,'http://studdybuddyapp.com/profile#'+code,'https://studdybuddyapp.com/reset-password#'+code]) assert.equal(invitationPath(url),null);
 for(const link of [profileBase+'a',profileBase+code+'?ref=x',profileBase+code+'#',profileBase.replace('.com','.com.invalid')+code,profileBase.replace('https','http')+code,profileBase.replace('#','?code=')+code])assert.equal(profileCode(link),null);
});
test('saved files migrate without network access and survive a fresh offline reader for the same account',async()=>{
 const native=new Map(),db=new Map();
 let auth={user:{id:'first'}},requests=0;
 const store={
   list:async owner=>Array.from(native.values()).filter(row=>row.owner===owner),
   info:async(owner,url)=>native.get(owner+url),read:async(owner,url)=>native.get(owner+url),
   write:async(owner,file)=>{if(file.url==='full')throw Error('disk full');native.set(owner+file.url,{...file,owner});},
   remove:async(owner,url)=>native.delete(owner+url)
 };
 const imports={react:{useCallback:f=>f},'./useAuth':{useAuth:()=>auth},'@/lib/offlineFiles':{nativeStore:store},
   'idb-keyval':{get:async key=>db.get(key),set:async(k,v)=>db.set(k,v),keys:async()=>[...db.keys()],del:async k=>db.delete(k)},
   '@/lib/storageBudget':compile('lib/storageBudget.ts')};
 const start=()=>compile('hooks/useFileCache.tsx',imports,{window:{dispatchEvent(){}},Event,navigator:{},fetch:async()=>{requests++;throw Error('offline')}}).useFileCache();
 const blob=new Blob(['study']);
 for(const url of ['old','full'])db.set('studygram-file:first:'+url,{url,name:'old.txt',blob,size:blob.size,cachedAt:1,savedOffline:true});
 const first=start();
 await first.cacheFile('new',blob,'notes.txt',true);
 assert.equal((await first.getDownloadedFiles()).length,3);
 assert.equal(db.size,1);
 assert.equal(db.has('studygram-file:first:full'),true);
 auth={user:null,offlineOwner:'first'};
 const offline=start();
 assert.equal(await (await offline.saveOffline('new','notes.txt')).text(),'study');
 assert.equal(await (await offline.getCachedFile('old')).blob.text(),'study');
 assert.equal((await offline.getDownloadedFiles()).length,3);
 assert.equal(requests,0);
 await offline.clearFileCache('new');
 assert.equal(await offline.getCachedFile('new'),null);
 auth={user:null};assert.equal((await start().getDownloadedFiles()).length,0);
 auth={user:{id:'second'}};assert.equal((await start().getDownloadedFiles()).length,0);
});

test('short profile, quiz and invitation links preserve every byte and open older formats',()=>{
 const {shortLink,studyLink,invitationCode,invitationPath,profileCode}=compile('lib/profileLinks.ts',{},{btoa,atob});
 const id='4bedf8ab-17e5-4934-a33b-46b956a8ea8d', origin='https://studdybuddyapp.com/';
 assert.equal(shortLink('quiz',id),origin+'q#S-34qxflSTSjO0a5VqjqjQ');
 assert.equal(shortLink('profile',id),origin+'p#S-34qxflSTSjO0a5VqjqjQ');
 assert.equal(shortLink('invite','abcdef0012345678'),origin+'i#q83vABI0Vng');
 assert.equal(invitationCode('invite','/i','#q83vABI0Vng'),'abcdef0012345678');
 assert.equal(invitationPath(shortLink('invite','abcdef0012345678')),'/i#q83vABI0Vng');
 assert.equal(shortLink('invite','OldCode-01'),origin+'invite/OldCode-01');
 for(let i=0;i<100;i++){
  const code=crypto.randomUUID();
  for(const kind of ['profile','quiz']){
   const url=shortLink(kind,code);
   assert.equal(url.length,51);
   assert.equal(studyLink(url).code,code);
   assert.equal(studyLink(origin+kind+'#'+code).code,code);
   assert.equal(invitationPath(url),'/'+kind+'#'+code);
   assert.equal(profileCode(url),kind==='profile'?code:null);
  }
 }
 for(const suffix of ['p#S-34qxflSTSjO0a5VqjqjR','q#invalid','q#S-34qxflSTSjO0a5VqjqjQ?x','i#q83vABI0Vng#'])assert.equal(invitationPath(origin+suffix),null);
});

test('compact link display keeps the destination visible and copying retains full URLs',()=>{
 const profile=compile('lib/profileLinks.ts',{},{btoa,atob});
 const links=compile('lib/messageLinks.ts',{},{URL});
 const labels=compile('lib/linkLabels.ts',{'./profileLinks':profile,'./messageLinks':links},{URL});
 const url='https://example.org/course/this-is-a-long-filename.pdf?utm_campaign=test#p42';
 const text='Read '+url+' today.';
 assert.equal(labels.compactMessage(text),'Read example.org/course/… today.');
 assert.equal(links.splitMessageLinks(text)[1].url,url);
 const quiz=profile.shortLink('quiz',crypto.randomUUID());
 assert.equal(labels.linkLabel(quiz),'Study quiz · studdybuddyapp.com');
 assert.equal(labels.linkLabel(quiz.replace('.com/','.com.example.org/')),'studdybuddyapp.com.example.org/q/…');
 assert.equal(labels.linkLabel('https://example.org'),'https://example.org');
});
