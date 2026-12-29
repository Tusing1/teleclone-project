import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

function loadHook(name, response) {
  const requests = [];
  let state = 0;
  const query = {
    select() { return this; }, eq() { return this; }, order() { return this; },
    update() { return this; }, in() { return this; },
    insert() { assert.fail('Clients must not create raw membership rows'); },
    then(resolve, reject) { return Promise.resolve({ data: [], error: null }).then(resolve, reject); },
  };
  const supabase = { from: () => query, rpc: async (endpoint, request) => {
    requests.push({ endpoint, body: JSON.parse(JSON.stringify(request)) });
    return response;
  } };
  const exports = {};
  const code = ts.transpileModule(readFileSync(new URL(`../src/hooks/${name}.tsx`, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText;
  vm.runInNewContext(code, {
    exports, console: { error() {} },
    require: path => {
      if(path==='@/lib/readReceipt')return {readKey:uid=>['opened-messages',uid],applySeen:rows=>rows};
      if (path === 'react') return {
        useState: initial => [name === 'useFriendRequests' && state++ === 0 ? [{ id: 'request', sender_id: 'friend' }] : initial, () => {}],
        useCallback: fn => fn, useEffect() {}, useMemo: fn => fn(),
      };
      if (path.includes('/supabase/client')) return { supabase };
      if (path.endsWith('/useAuth') || path === './useAuth') return { useAuth: () => ({ user: { id: 'host' } }) };
      if (path === '@/lib/connect')return {requestKey:id=>['study-requests',id],connectError:()=> 'Failed'};
      if (path === '@tanstack/react-query' && name==='useFriendRequests') return {
        useQuery:()=>({data:{incoming:[{id:'request',sender_id:'friend'}],sent:[],total:1}}),
        useQueryClient:()=>({invalidateQueries:async()=>{},cancelQueries:async()=>{},setQueryData(){}})
      };
      if (path === '@tanstack/react-query') return { useQuery: () => ({ data: [], isLoading: false }), useQueryClient: () => ({ invalidateQueries: async () => {} }) };
      if (path === 'sonner') return { toast: { success() {}, error() {} } };
      if (path === '@/lib/savedMessages') return { getSavedMessages: async () => 'saved-test-chat' };
      if (path === './useRecent') return {useOnline:()=>true, useRecent:()=>({pending:false}), useRecentEnabled:()=>false};
      if (path === '@/lib/recentChats') return {inboxKey:'inbox'};
      if (path === '@/lib/inbox' || path === '@/lib/encryptionSession') return {};
      throw new Error(path);
    },
  });
  return { hook: exports[name](), requests };
}

test('new direct chats use server-authorized membership creation', async () => {
  const { hook, requests } = loadHook('useConversations', { data: 'server-chat', error: null });
  assert.equal(await hook.createConversation('friend'), 'server-chat');
  assert.deepEqual(requests, [{ endpoint: 'study_direct_chat', body: { peer: 'friend' } }]);
});

test('direct chat creation does not claim success when the server fails', async () => {
  const { hook } = loadHook('useConversations', { data: null, error: new Error('Rejected') });
  assert.equal(await hook.createConversation('friend'), null);
});

test('accepted friend requests create their DM through the server', async () => {
  const { hook, requests } = loadHook('useFriendRequests', { data: 'server-chat', error: null });
  assert.equal(await hook.acceptRequest('request'), 'server-chat');
  assert.deepEqual(requests, [{ endpoint:'study_direct_chat', body:{peer:'friend', request_id:'request'} }]);
});
