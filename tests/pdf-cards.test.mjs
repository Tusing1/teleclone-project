import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

function load(name,imports={}){
  const exports={};
  const source=readFileSync(new URL('../src/lib/'+name+'.ts',import.meta.url),'utf8');
  const {outputText}=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}});
  vm.runInNewContext(outputText,{exports,require:id=>imports[id],crypto,TextEncoder,TextDecoder});
  return exports;
}
const {deckFrom,gradeCard,cropArea}=load('pdfCards');
const day=86400000;
const sample={id:'1',question:'Word part?',answer:'Sample answer',due:0,interval:0};

test('existing notes, bookmarks and highlights survive card indexing and preserve source pages',()=>{
  const pages={1:{saved:true,note:'Note',boxes:[{x:4,y:10,w:40,h:6}]},4:{cards:[sample]},2:{cards:[{...sample,id:'b',due:10}]}};
  const before=JSON.stringify(pages);
  assert.equal(deckFrom({1:pages[1]}).length,0);
  const cards=deckFrom(pages);
  assert.equal(cards.length,2);
  assert.equal(cards[0].page,4);
  assert.equal(cards[1].id,'b');
  assert.equal(JSON.stringify(pages),before);
});
test('known cards are spaced out, early practice does not inflate intervals, missed cards are due immediately',()=>{
  let card=gradeCard(sample,true,100);
  assert.equal(card.due,day+100);
  assert.equal(gradeCard(card,true,101).due,day+100);
  for(const interval of [2,4,8,16,30,30]){
    const now=card.due;
    card=gradeCard(card,true,now);
    assert.equal(card.due,now+interval*day);
  }
  assert.deepEqual({...gradeCard(card,false,999)},{...sample,due:999});
});
test('highlight crop follows normalized PDF coordinates and bounds memory for large scans',()=>{
  const clip=cropArea({x:10,y:50,w:30,h:4},500,600);
  assert(clip.dx<0&&clip.dy<0);
  assert(clip.width>=450&&clip.width<500);
  for(const x of [0,20,98]){
    const box=cropArea({x,y:0,w:100-x,h:100},6000,9000);
    assert(box.width<=1200&&box.height<=1000);
    assert(box.width>0&&box.height>0);
  }
  assert.throws(()=>cropArea({x:200,y:20,w:10,h:10},600,800));
});
test('cards stored with PDF notes are encrypted and separated by both account and document',async()=>{
  const store=new Map();
  const lib=load('localNotes',{'idb-keyval':{
    createStore:()=>store,get:k=>store.get(k),set:(k,v)=>store.set(k,v),
    update:(k,fn)=>store.set(k,fn(store.get(k))),del:k=>store.delete(k)
  }});
  const pages={1:{note:'Private note',cards:[sample]}};
  await lib.writeNote('a','pdf:one',pages);
  const raw=store.get('a:pdf:one');
  assert(raw.iv && raw.data && !new TextDecoder().decode(raw.data).includes('Sample answer'));
  assert.equal(JSON.stringify(await lib.readNote('a','pdf:one')),JSON.stringify(pages));
  assert.equal(await lib.readNote('b','pdf:one'),undefined);
  assert.equal(await lib.readNote('a','pdf:two'),undefined);
});

test('two visible pages use the most recent visible highlight, never a stale offscreen one',()=>{
  const {pickSourcePage}=load('pdfCards');
  const pages={1:{boxes:[{}]},2:{boxes:[{}]},7:{boxes:[{}]}};
  const visible=n=>n<=2;
  assert.equal(pickSourcePage(1,2,pages,visible),2);
  assert.equal(pickSourcePage(1,7,pages,visible),1);
  assert.equal(pickSourcePage(1,undefined,{2:pages[2]},visible),2);
  assert.equal(pickSourcePage(1,undefined,{7:pages[7]},visible),1);
});
