import test from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

function load(name){
  const exports={};
  const source=readFileSync(new URL('../src/lib/'+name+'.ts',import.meta.url),'utf8');
  vm.runInNewContext(ts.transpile(source,{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}),{exports});
  return exports;
}
const {recallDeck,roots,newPattern,checkPattern}=load('medicalMatch');
const {recordingTitle,renamePatch}=load('recordingName');

test('Root Recall uses each root once with four different choices and alternating prompts',()=>{
  for(let i=0;i<100;i++){
    const deck=recallDeck();
    assert.equal(new Set(deck.map(q=>q.answer)).size,roots.length);
    deck.forEach(({options,answer,reverse},index)=>{
      assert.equal(options.length,4);
      assert.equal(new Set(options).size,4);
      assert(options.includes(answer));
      assert.equal(reverse,index%2===1);
      assert(options.every(v=>roots[v]));
    });
  }
});
test('Pulse Pattern accepts exact sequences and stops on a mistake, including repeated pads',()=>{
  const all=newPattern();
  assert.equal(all.length,7);
  assert(all.every(i=>i>=0&&i<4&&Number.isInteger(i)));
  assert.equal(checkPattern([2,2,0],[2,2]),'more');
  assert.equal(checkPattern([2,2,0],[2,2,1]),'miss');
  assert.equal(checkPattern([2,2,0],[2,2,0]),'complete');
});
const clip={file_url:'private:fixed',file_name:'Lecture.webm',content:'Lecture',message_type:'file'};
test('rename changes title only, preserving extension, links, separate captions and duration',()=>{
  const patch=renamePatch(clip,'  Anatomy.webm.webm ');
  assert.deepEqual({...patch},{content:'Anatomy',file_name:'Anatomy.webm'});
  assert.equal(recordingTitle({...clip,...patch}),'Anatomy');
  for(const content of ['🎤 Voice message (1:09)','Separate caption',null,'📤 Forwarded message']){
    assert.deepEqual({...renamePatch({...clip,content},'Title')},{file_name:'Title.webm'});
  }
  assert.equal(renamePatch({...clip,file_name:'Lecture.m4a',content:'📤 Forwarded:\nLecture'},'Unit 2').content,'📤 Forwarded:\nUnit 2');
  assert.equal(renamePatch({...clip,file_name:'Lecture.ogg'},'Unit 2').file_name,'Unit 2.ogg');
});
test('a rename rejects unsafe titles, inaccessible files and non-audio',()=>{
  for(const bad of ['.webm','/var',' ','../bad','bad\nname','bad\u202ename','x'.repeat(101)])
    assert.throws(()=>renamePatch(clip,bad));
  for(const extra of [{is_encrypted:true},{message_type:'image'},{file_url:null},{file_name:'lecture.pdf'}])
    assert.throws(()=>renamePatch({...clip,...extra},'Notes'));
});
