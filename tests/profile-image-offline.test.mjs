import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

function compile(path, imports = {}, env = {}) {
  const source = readFileSync(new URL('../src/' + path, import.meta.url), 'utf8');
  const code = ts.transpileModule(source, { fileName: path, compilerOptions: {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX,
  }}).outputText;
  const exports = {};
  const jsx = (type, props) => ({ type, props });
  vm.runInNewContext(code, { AbortController, exports, require: name => name === 'react/jsx-runtime' ? { jsx, jsxs: jsx } : imports[name] || {}, ...env });
  return exports;
}

// Keep hook state between renders and run effects after each changed dependency.
function harness() {
  let index, effects;
  const state = [];
  const react = {
    lazy: () => null,
    useRef: initial => state[index++] ??= { current: initial },
    useState(initial) {
      const slot = index++;
      if (!(slot in state)) state[slot] = typeof initial === 'function' ? initial() : initial;
      return [state[slot], value => { state[slot] = typeof value === 'function' ? value(state[slot]) : value; }];
    },
    useEffect(effect, deps) {
      const slot = index++;
      if (!state[slot] || deps.some((dep, i) => dep !== state[slot].deps[i])) {
        effects.push(() => {
          state[slot]?.cleanup?.();
          state[slot] = { deps, cleanup: effect() };
        });
      }
    },
  };
  return { react, render(fn) { index = 0; effects = []; const result = fn(); effects.forEach(f => f()); return result; } };
}

function find(node, match) {
  if (!node?.props) return;
  if (match(node.props)) return node.props;
  for (const child of [node.props.children].flat(Infinity)) {
    const found = find(child, match);
    if (found) return found;
  }
}

test('picture selection stays local until Save, survives a refresh and verifies the saved URL before reporting success', async () => {
  const ui = harness();
  const auth = { user: { id: 'me' }, profile: { user_id: 'me', username: 'student', avatar_url: 'old' } };
  const uploads = [], successes = [], errors = [], applied = [], changes = [];
  let saved = false;
  const supabase = {
    storage: { from: name => {
      assert.equal(name, 'chat-media');
      return { upload: async path => { uploads.push(path); return {}; }, getPublicUrl: path => ({ data: { publicUrl: path } }) };
    }},
    from(name) {
      assert.equal(name, 'profiles');
      return {
        update(fields) { changes.push(fields); return this; },
        eq(column, value) { assert.equal(column, 'user_id'); assert.equal(value, 'me'); return this; },
        select() { return this; },
        async single() { return { data: saved ? { ...auth.profile, ...changes.at(-1) } : auth.profile }; },
      };
    },
  };
  auth.refreshProfile = row => applied.push(row);
  const env = { navigator: { onLine: true }, crypto: { randomUUID: () => 'unique' }, URL: { createObjectURL: () => 'blob:local', revokeObjectURL() {} } };
  const imports = {
    react: ui.react, '@/hooks/useAuth': { useAuth: () => auth },
    '@/integrations/supabase/client': { supabase }, '@/lib/studyDetails': compile('lib/studyDetails.ts'),
    '@/lib/profileMedia': { replacedAvatarPath: () => null }, '@/lib/utils': { cn: () => '' }, sonner: { toast: { error: text => errors.push(text), success: text => successes.push(text) } },
  };
  imports['@/lib/profilePicture'] = compile('lib/profilePicture.ts', imports, env);
  const { EditProfileDialog } = compile('components/chat/EditProfileDialog.tsx', imports, env);
  const render = () => ui.render(() => EditProfileDialog({ open: true, onClose() {} }));
  render();
  find(render(), p => p.type === 'file').onChange({ target: { files: [{ type: 'image/png', size: 25, name: 'unsafe.html' }] } });
  auth.profile = { ...auth.profile, bio: 'saved elsewhere' };
  render();
  assert.ok(find(render(), p => p.src === 'blob:local'));
  assert.equal(uploads.length, 0);
  const save = () => find(render(), p => p.children === 'Save Profile').onClick();
  await save();
  assert.equal(errors.length, 1);
  assert.equal(successes.length, 0);
  assert.equal(applied.length, 0);
  saved = true;
  await save();
  assert.deepEqual(uploads, ['me/avatars/unique.png']);
  assert.deepEqual(Object.keys(changes.at(-1)), ['avatar_url']);
  assert.equal(applied[0].avatar_url, uploads[0]);
  assert.equal(applied[0].bio, 'saved elsewhere');
  assert.equal(successes.length, 1);
});

test('an earlier profile fetch and a different account cannot overwrite the new picture', async () => {
  const ui = harness();
  let signIn, resolveRead;
  const read = new Promise(resolve => { resolveRead = resolve; });
  const queryClient = { invalidateQueries() {} };
  const supabase = {
    auth: { onAuthStateChange(callback) { signIn = callback; return { data: { subscription: {} } }; } },
    from: () => ({ select() { return this; }, eq() { return this; }, maybeSingle: () => read }),
  };
  const events = new EventTarget();
  const { AuthProvider } = compile('hooks/AuthProvider.tsx', {
    react: ui.react, './useAuth': { AuthContext: {} }, '@/lib/recentChats': { startRecent() {} }, '@/lib/localNotes': { startNotes() {} },
    '@/integrations/supabase/client': { supabase }, '@tanstack/react-query': { useQueryClient: () => queryClient },
  }, { navigator: { onLine: true }, document: events, window: events, setTimeout: fn => fn() });
  const context = () => ui.render(() => AuthProvider({})).props.value;
  context();
  signIn('SIGNED_IN', { user: { id: 'me' } });
  await context().refreshProfile({ user_id: 'me', avatar_url: 'new' });
  resolveRead({ data: { user_id: 'me', avatar_url: 'old' } });
  await read;
  await context().refreshProfile({ user_id: 'other', avatar_url: 'other' });
  assert.equal(context().profile.avatar_url, 'new');
});

test('image saving uses the original reference, confirms only after storage, and reports offline and space failures separately', async () => {
  const ui = harness();
  const navigator = { onLine: false };
  const calls = [], alerts = [];
  let failure;
  const saveOffline = async (...args) => { calls.push(args); if (failure) throw failure; };
  const { useMediaDownload, mediaSaveError } = compile('hooks/useMediaDownload.ts', {
    react: ui.react, './useFileCache': { useFileCache: () => ({ saveOffline }) },
    sonner: { toast: { error: text => alerts.push(text), success: text => alerts.push(text) } },
  }, { navigator, Error });
  const url = 'https://example.test/storage/v1/object/authenticated/study-files/me/image.jpg';
  const save = () => ui.render(() => useMediaDownload(url, 'notes.jpg')).download();
  failure = new Error('network');
  await save();
  assert.match(alerts.pop(), /No internet.*I01/);
  assert.match(mediaSaveError(new Error('disk full')), /I03/);
  assert.match(mediaSaveError(new Error('Could not verify the offline copy.')), /I03/);
  failure = null;
  await save();
  assert.match(alerts.pop(), /Saved offline/);
  assert.deepEqual(calls.at(-1), [url, 'notes.jpg']);
});

test('a newly saved picture becomes visible even with data saver on and no network', async () => {
  const ui = harness();
  let cached, reads = 0;
  const getCachedFile = async () => cached;
  const { useLocalMedia } = compile('hooks/useLocalMedia.ts', {
    react: ui.react, './useFileCache': { useFileCache: () => ({ getCachedFile }) },
    '@/lib/attachments': { attachmentSource: async () => { reads++; return 'network'; } },
  }, { navigator: { onLine: false }, URL: { createObjectURL: blob => 'blob:' + blob.size, revokeObjectURL() {} } });
  const picture = saved => ui.render(() => useLocalMedia('original.jpg', true, saved));
  assert.equal(picture(false), undefined);
  await Promise.resolve();
  cached = { blob: new Blob(['image']) };
  picture(true);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(picture(true), 'blob:5');
  assert.equal(reads, 0);
});

test('the viewer explains a missing offline image without offering Retry, then reopens after reconnecting', async () => {
  const ui = harness();
  const window = new EventTarget(), navigator = { onLine: false };
  const getCachedFile = async () => null;
  let requests = 0;
  const { MediaViewer } = compile('components/chat/MediaViewer.tsx', {
    './ContentProtection': { useSavedShield:()=>true },
    react: ui.react, '@/hooks/useFileCache': { useFileCache: () => ({ getCachedFile }) },
    '@/hooks/useOfflineStatus': { useOfflineStatus: () => false },
    '@/hooks/useMediaDownload': { useMediaDownload: () => ({}) },
    '@/hooks/useRecent': { useOnline: () => navigator.onLine },
    '@/hooks/usePinchZoom': { usePinchZoom() {} },
    '@/lib/attachments': { attachmentSource: async () => { requests++; return 'signed.jpg'; } },
  }, { navigator, window });
  const render = () => ui.render(() => MediaViewer({ open: true, visualKind: 'image', url: 'private.jpg', fileName: 'notes.jpg' }));
  render();
  await new Promise(resolve => setImmediate(resolve));
  const offline = render();
  assert.ok(find(offline, props => String(props.children).includes('No internet')));
  assert.equal(find(offline, props => props.children === 'Try again'), undefined);
  assert.equal(requests, 0);
  navigator.onLine = true;
  window.dispatchEvent(new Event('online'));
  render();
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(find(render(), props => props.src === 'signed.jpg'));
  assert.equal(requests, 1);
});
