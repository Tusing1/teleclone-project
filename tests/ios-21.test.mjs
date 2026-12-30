import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import vm from 'node:vm';

const read = file => readFileSync(new URL('../'+file,import.meta.url),'utf8');
function load(name,platform,file){
  const api={};
  class FileReader {
    async readAsDataURL(blob) {
      this.result='data:;base64,'+Buffer.from(await blob.arrayBuffer()).toString('base64');
      this.onload();
    }
  }
  const bridge={Capacitor:{getPlatform:()=>platform},registerPlugin:()=>({file})};
  const code=ts.transpileModule(read('src/lib/'+name+'.ts'),{compilerOptions:{
    module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022
  }}).outputText;
  vm.runInNewContext(code,{exports:api,require:n=>n==='@capacitor/core'?bridge:{},Blob,FileReader,atob});
  return api;
}
for(const platform of ['ios','android','web']){
  test(platform+' selects the correct native bridge and notification path',async()=>{
    const api=load('android',platform);
    assert.equal(api.nativeDevice,platform!=='web');
    assert.equal(api.android,platform==='android');
    assert.equal(api.ios,platform==='ios');
    assert.equal(!!load('offlineFiles',platform).nativeStore,api.nativeDevice);
    if(!api.android) await api.alerts('demo','enable'); // no Android registration
  });
  if(platform==='web')continue;
  test(platform+' forwards account and offset on every chunk and aborts incomplete writes',async()=>{
    const owner=crypto.randomUUID(), url='https://example.invalid/sample';
    const bytes=Buffer.alloc(524315,55);
    bytes[262144]=1; bytes[524288]=255;
    const meta={size:bytes.length,type:'application/pdf',name:'sample.pdf',url,cachedAt:Date.now()};
    const trace=[],parts=new Map();
    let fail=false;
    const {nativeStore}=load('offlineFiles',platform,async args=>{
      assert.equal(args.url,url);
      assert.equal(args.owner,owner);
      trace.push(args.op);
      if(args.op==='append'){
        if(fail)throw new Error('full');
        parts.set(args.offset,args.data);
      }
      return {meta,data:parts.get(args.offset)};
    });
    const file={...meta,blob:new Blob([bytes])};
    await nativeStore.write(owner,file);
    assert.deepEqual([...parts.keys()],[0,262144,524288]);
    const saved=await nativeStore.read(owner,url);
    assert.deepEqual(Buffer.from(await saved.blob.arrayBuffer()),bytes);
    fail=true;
    await assert.rejects(nativeStore.write(owner,file),/full/);
    assert.deepEqual(trace.slice(-3),['start','append','abort']);
    assert.equal(trace.includes('remove'),false);
  });
}
test('iOS target includes the bridge, plugins, app lock and privacy resource',()=>{
  const project=read('ios/App/App.xcodeproj/project.pbxproj');
  for(const file of ['StudyFiles','StudyBridge','StudyDevice']){
    assert.equal(project.split(file+'.swift in Sources').length,3);
  }
  assert.match(project,/PrivacyInfo.xcprivacy in Resources/);
  assert.match(read('ios/App/App/Base.lproj/Main.storyboard'),/customClass="StudyBridge"/);
  const bridge=read('ios/App/App/StudyBridge.swift');
  for(const plugin of ['StudyFiles','StudyDevice']){
    assert.ok(bridge.includes('registerPluginInstance('+plugin+'Plugin())'));
  }
  assert.match(read('ios/App/App/Info.plist'),/NSFaceIDUsageDescription/);
});
