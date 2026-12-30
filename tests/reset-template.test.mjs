import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

// Load only local functions. No credentials, external modules or network.
const local = {};
for (const name of ['art', 'template', 'sender']) {
  const source = readFileSync(new URL('../supabase/functions/request-password-code/'+name+'.ts',import.meta.url),'utf8');
  const {outputText} = ts.transpileModule(source,{compilerOptions:{
    module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,
  }});
  const exports = {};
  vm.runInNewContext(outputText,{exports,require:id=>local[id] ?? {}});
  local['./'+name+'.ts'] = exports;
}
const {envelope} = local['./sender.ts'];
const address = 'reader+test@example.invalid';

test('reset code stays selectable and private in HTML and plain text',()=>{
  for (const code of ['006320','08173502','0098674321']) {
    const mail = envelope(address,code);
    assert.equal(mail.from.address,'reset@studdybuddyapp.com');
    assert.equal(mail.to.length,1);
    assert.equal(mail.to[0].address,address);
    assert.ok(!mail.subject.includes(code));
    for (const part of [mail.html,mail.text]) {
      assert.equal(part.split(code).length,2);
      assert.ok(!part.includes(address));
      assert.match(part,/Never share/);
      assert.match(part,/ignore this email/);
      assert.doesNotMatch(part,/https?:|url\s*\(|\bhref\s*=|<script|<iframe|<form/i);
    }
    assert.ok(mail.html.includes('>'+code+'</div>'));
    assert.ok(mail.text.includes('\n'+code+'\n'));
    assert.ok(mail.html.length<12000);
    assert.match(mail.html,/prefers-color-scheme:dark/);
  }
});

test('artwork is inline PNG with no remote or disk references',()=>{
  const {attachments,html}=envelope(address,'08173502');
  assert.equal(attachments.length,2);
  const ids = Array.from(html.matchAll(/src="cid:([^"]+)"/g),m=>m[1]);
  assert.equal(new Set(ids).size,2);
  assert.equal((html.match(/<img /g)??[]).length,2);
  let size = 0;
  for (const item of attachments) {
    assert.ok(ids.includes(item.cid));
    assert.equal(item.contentType,'image/png');
    assert.equal(item.contentDisposition,'inline');
    assert.ok(!item.path && !item.href);
    const bytes = Buffer.from(item.content,item.encoding);
    assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
    size+=bytes.length;
  }
  assert.ok(size<48000);
});

test('recipient and numeric code validation precede rendering',()=>{
  for (const bad of ['x','a@b','someone@example.org\r\nBcc: b@example.org','a@example.org,b@example.org']) {
    assert.throws(()=>envelope(bad,'08173502'));
  }
  for (const bad of ['12345','12345678901','12 3456','<i>4356','000000\n','12345a']) {
    assert.throws(()=>envelope(address,bad));
  }
});
