import {test} from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';

function load(file, deps, globals={}) {
  const exports={};
  const source=readFileSync(new URL('../src/'+file,import.meta.url),'utf8');
  const {outputText}=ts.transpileModule(source,{fileName:file,compilerOptions:{
    module:ts.ModuleKind.CommonJS, target:ts.ScriptTarget.ES2022, jsx:ts.JsxEmit.ReactJSX,
  }});
  vm.runInNewContext(outputText,{exports,require:key=>deps[key]||{},...globals});
  return exports;
}

function swipe(enabled=true) {
  const steps=[];
  let timer;
  const window={setTimeout:fn=>{timer=fn;return 1;},clearTimeout:()=>{timer=undefined;}};
  const react={useRef:()=>({}),useEffect:()=>{}};
  const hook=load('hooks/useLongPress.ts',{react},{window}).useLongPress();
  const handlers=hook(()=>steps.push('hold'),enabled?()=>steps.push('reply'):undefined);
  const node={dataset:{},contains:()=>true,getBoundingClientRect:()=>({top:20}),
    style:{setProperty(){},removeProperty(){}}};
  const fire=(name,x=140,y=50,extra={})=>handlers[name]({
    target:{closest:()=>null},currentTarget:node,isPrimary:true,button:0,pointerId:7,
    pointerType:'touch',clientX:x,clientY:y,preventDefault:()=>steps.push('blocked'),stopPropagation(){},...extra,
  });
  return {fire,node,steps,hold:()=>timer?.()};
}

test('a deliberate left swipe quotes once on release and suppresses accidental file opens',()=>{
  const {fire,node,steps,hold}=swipe();
  fire('onPointerDown');
  fire('onPointerMove',104);
  assert.equal(node.dataset.swipe,'drag');
  fire('onLostPointerCapture'); // transferred from the original child to the bubble
  hold();
  fire('onPointerMove',70);
  assert.equal(node.dataset.swipe,'ready');
  assert.deepEqual(steps,[]);
  fire('onPointerUp',70);
  assert.equal(node.dataset.swipe,undefined);
  fire('onClickCapture');
  fire('onClickCapture');
  assert.deepEqual(steps,['reply','blocked']);
});
test('scroll, short swipes, reversals, right swipes, multi-touch, mouse, controls and unavailable replies stay safe',()=>{
  for(const mode of ['vertical','short','reverse','right','second touch','mouse','control','disabled','cancel']){
    const {fire,steps}=swipe(mode!=='disabled');
    fire('onPointerDown',140,50,{pointerType:mode==='mouse'?'mouse':'touch',target:{closest:()=>mode==='control'}});
    if(mode==='vertical')fire('onPointerMove',137,70);
    if(mode==='right')fire('onPointerMove',159);
    if(mode==='second touch')fire('onPointerDown',140,50,{isPrimary:false,pointerId:8});
    fire('onPointerMove',mode==='short'?105:70);
    if(mode==='cancel')fire('onPointerCancel');
    fire('onPointerUp',mode==='reverse'||mode==='short'?105:70);
    assert.deepEqual(steps,[],mode);
  }
  const {fire,steps,hold}=swipe();
  fire('onPointerDown');
  hold();
  fire('onPointerMove',65);
  fire('onPointerUp',65);
  assert.deepEqual(steps,['hold']);
});

test('invite panel lists existing links and who joined with no keyboard fields until Create link',async()=>{
  const state=[],effects=[];
  let slot;
  const react={
    useState:initial=>{
      const index=slot++;
      if(!(index in state))state[index]=initial;
      return [state[index],value=>{state[index]=value;}];
    },
    useEffect:effect=>effects.push(effect),useCallback:fn=>fn,
  };
  const jsx=(type,props)=>({type,props});
  const fixture={channel_invite_links:[{id:'one',code:'test-code',uses_count:1,name:'Study club',is_active:true}],
    invite_link_uses:[{id:'join',user_id:'student',joined_at:'2026-01-01'}],
    study_directory:[{user_id:'student',username:'SampleStudent'}]};
  const supabase={from(name){return {select(){return this;},eq(){return this;},in(){return {data:fixture[name]};},order(){return {data:fixture[name]};}};}};
  const {ChannelInviteLinksDialog}=load('components/chat/ChannelInviteLinksDialog.tsx',{
    react,'react/jsx-runtime':{jsx,jsxs:jsx},'@/components/ui/input':{Input:'input'},'@/components/ui/button':{Button:'button'},
    '@/hooks/useAuth':{useAuth:()=>({user:{id:'teacher'}})},'@/integrations/supabase/client':{supabase},
  });
  const flatten=tree=>Array.isArray(tree)?tree.flatMap(flatten):tree?.props?[tree,...flatten(tree.props.children)]:[tree];
  function render(){
    slot=0;effects.length=0;
    return flatten(ChannelInviteLinksDialog({open:true,conversationId:'room'}));
  }
  async function settle(){
    render();
    for(const effect of effects)effect();
    await new Promise(resolve=>setImmediate(resolve));
    return render();
  }
  const fields=nodes=>nodes.filter(n=>n?.type==='input');
  const button=(nodes,label)=>nodes.find(n=>n?.type==='button'&&(n.props['aria-label']===label||flatten(n).includes(label))).props;
  let nodes=await settle();
  assert.equal(fields(nodes).length,0);
  assert.ok(nodes.includes('Study club'));
  button(nodes,'Create link').onClick();
  assert.equal(fields(render()).length,3);
  button(render(),'Cancel').onClick();
  assert.equal(fields(render()).length,0);
  button(render(),'View uses').onClick();
  nodes=await settle();
  assert.equal(fields(nodes).length,0);
  assert.ok(nodes.includes('SampleStudent'));
});
