import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const base = 'https://project.supabase.co';
const user = '00000000-0000-4000-8000-000000000001';
const other = '00000000-0000-4000-8000-000000000002';
const oldPath = `${user}/avatars/${user}-123.png`;
const oldUrl = `${base}/storage/v1/object/public/chat-media/${oldPath}`;
const newUrl = `${base}/storage/v1/object/public/chat-media/${user}/avatars/${user}-456.png`;

const source = readFileSync(new URL('../src/lib/profileMedia.ts', import.meta.url), 'utf8')
  .replaceAll('import.meta.env.VITE_SUPABASE_URL', JSON.stringify(base));
const api = {};
vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText, { exports: api, URL });

test('profile disclosure recognizes only the previous public avatar of this user',()=>{
  assert.equal(api.replacedAvatarPath(oldUrl,newUrl,user),oldPath);
  assert.equal(api.replacedAvatarPath(oldUrl,oldUrl,user),null);
  assert.equal(api.replacedAvatarPath(oldUrl,newUrl,other),null);
  assert.equal(api.replacedAvatarPath('https://example.org/photo.png',newUrl,user),null);
  assert.equal(api.replacedAvatarPath(oldUrl.replace('/avatars/','/messages/'),newUrl,user),null);
});

test('profile replacement preserves old URLs and warns when the previous photo can still be seen',()=>{
  const read=name=>readFileSync(new URL('../src/'+name,import.meta.url),'utf8');
  const edit=read('components/chat/EditProfileDialog.tsx');
  assert.match(edit,/previous picture will still be visible/);
  assert.doesNotMatch(source+edit+read('lib/profilePicture.ts'),/removeReplacedAvatar|\.remove\s*\(|\.delete\s*\(/);
});
