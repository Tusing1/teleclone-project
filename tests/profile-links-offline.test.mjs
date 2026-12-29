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
