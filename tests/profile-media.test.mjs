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

function harness() {
  const removals = [];
  let failure = null;
  const module = { exports: {} };
  const source = readFileSync(new URL('../src/lib/profileMedia.ts', import.meta.url), 'utf8')
    .replaceAll('import.meta.env.VITE_SUPABASE_URL', JSON.stringify(base));
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText, {
    module, exports: module.exports, URL,
    require: name => {
      assert.equal(name, '@/integrations/supabase/client');
      return { supabase: { storage: { from: bucket => ({
        remove: async paths => { removals.push({ bucket, paths }); return { error: failure }; },
      }) } } };
    },
  });
  return { api: module.exports, removals, fail: error => { failure = error; } };
}

test('replacing a profile photo removes only the user’s previous avatar object', async () => {
  const { api, removals } = harness();
  assert.equal(await api.removeReplacedAvatar(oldUrl, newUrl, user), true);
  assert.equal(removals.length, 1);
  assert.equal(removals[0].bucket, 'chat-media');
  assert.equal(removals[0].paths[0], oldPath);
  assert.equal(await api.removeReplacedAvatar(oldUrl, oldUrl, user), false);
  assert.equal(await api.removeReplacedAvatar(`${base}/storage/v1/object/public/chat-media/${other}/avatars/photo.png`, newUrl, user), false);
  assert.equal(await api.removeReplacedAvatar('https://example.org/photo.png', newUrl, user), false);
  assert.equal(await api.removeReplacedAvatar(`${base}/storage/v1/object/public/chat-media/${user}/messages/photo.png`, newUrl, user), false);
  assert.equal(removals.length, 1);
});

test('a failed old-photo removal is surfaced so the save can retry it', async () => {
  const { api } = harness();
  const error = new Error('Storage unavailable');
  // The mock reads this failure through a fresh harness closure.
  const failing = harness();
  failing.fail(error);
  await assert.rejects(failing.api.removeReplacedAvatar(oldUrl, newUrl, user), /Storage unavailable/);
  assert.equal(api.replacedAvatarPath(oldUrl, newUrl, user), oldPath);
});
