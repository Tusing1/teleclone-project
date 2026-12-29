import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import ts from 'typescript';
import {readFileSync} from 'node:fs';

test('long press opens once, consumes the tap and leaves scrolling and controls alone',()=>{
  const exports={};
  let timer,dispose,opened=0,prevented=0;
  const react={useRef:()=>({current:undefined}),useEffect:fn=>{dispose=fn();}};
  const window={setTimeout:(fn,ms)=>{assert.equal(ms,450);timer=fn;return 1;},clearTimeout:()=>{timer=null;}};
  const src=readFileSync(new URL('../src/hooks/useLongPress.ts',import.meta.url),'utf8');
  vm.runInNewContext(ts.transpileModule(src,{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,
    {exports,require:name=>{assert.equal(name,'react');return react;},window});
  const bind=exports.useLongPress()(()=>opened++);
  const event={button:0,isPrimary:true,target:{closest:()=>null},currentTarget:{contains:()=>true},clientX:4,clientY:5,
    preventDefault:()=>prevented++,stopPropagation:()=>{}};
  bind.onPointerDown(event);
  bind.onPointerMove({...event,clientY:18});
  assert.equal(timer,null);
  bind.onPointerDown(event);
  bind.onPointerUp(event);
  assert.equal(timer,null);
  bind.onPointerDown(event);
  timer();
  bind.onPointerUp(event);
  bind.onClickCapture(event);
  bind.onClickCapture(event);
  assert.equal(opened,1);
  assert.equal(prevented,1);
  bind.onPointerDown({...event,target:{closest:()=>true}});
  assert.equal(timer,null);
  bind.onPointerDown(event);
  dispose();
  assert.equal(timer,null);
});

test('auto scroll, search and pinned messages move just the thread, never the app shell',()=>{
  const source=readFileSync(new URL('../src/lib/threadScroll.ts',import.meta.url),'utf8');
  const api={};
  vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{exports:api});
  const list={scrollTop:0,scrollHeight:2325,clientHeight:556,getBoundingClientRect:()=>({top:163}),
    scrollTo({top}){this.scrollTop=top;}};
  const row={closest:q=>q==='[data-thread-scroll]'?list:null,getBoundingClientRect:()=>({top:363,height:36}),
    scrollIntoView(){assert.fail('Do not scroll the outer shell');}};
  api.scrollToLatest(list);
  assert.equal(list.scrollTop,2325);
  list.scrollTop=800;
  api.centerMessage(row);
  assert.equal(list.scrollTop,740);
  for(const name of ['ChatView','DiscussionView']){
    const code=readFileSync(new URL('../src/components/chat/'+name+'.tsx',import.meta.url),'utf8');
    assert.match(code,/data-thread-scroll className="relative /);
    assert.doesNotMatch(code,/scrollIntoView/);
  }
});
