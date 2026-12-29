import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

// Run the real button handlers with no microphone, network, navigation or account.
function fixture(isNative = true) {
  const log = [];
  const effects = [];
  const mediaDevices = {};
  const jsx = (type, props) => ({ type, props });
  const react = {
    useState: initial => [initial, () => {}],
    useRef: current => ({ current }),
    useEffect: effect => effects.push(effect),
    useLayoutEffect() {},
    useSyncExternalStore: (_, snapshot) => snapshot(),
  };
  const deps = {
    react, 'react/jsx-runtime': { jsx, jsxs: jsx },
    'react-router-dom': { useNavigate: () => path => log.push(path) },
    '@/components/ui/button': { Button: 'button' },
    '@/hooks/useAuth': { useAuth: () => ({}) },
    '@/hooks/useTheme': { useTheme: () => ({}) },
    '@/hooks/useCallPreferences': { useCallPreferences: () => ({}) },
    '@/hooks/useFileCache': { useFileCache: () => ({}) },
    '@/hooks/useRecent': { useRecentEnabled: () => false },
    '@/hooks/useAppInstall': { useAppInstall: () => ({ installed: false }) },
    '@/hooks/useCallSounds': { useCallSounds: () => ({ playControlTone: () => log.push('tone') }) },
    '@/lib/mobile': { isNative, publicOrigin: () => 'https://studygram.example' },
    './openNativeLink': { openNativeLink: async url => { log.push(url); return true; } },
    sonner: { toast: { info() {}, error: assert.fail } },
    '@/lib/utils': { cn: () => '' },
    '@/lib/microphoneCheck': { checkMicrophoneAccess: () => log.push('mic') },
    '@/integrations/supabase/client': { supabase: { functions: { invoke: () => { log.push('relay'); return {}; } } } },
  };
  function load(file, globals = {}) {
    const exports = {};
    const source = readFileSync(new URL('../src/' + file, import.meta.url), 'utf8');
    const { outputText } = ts.transpileModule(source, { fileName: file, compilerOptions: {
      target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX,
    } });
    vm.runInNewContext(outputText, { exports, require: name => deps[name] || {}, navigator: { mediaDevices },
      AbortSignal, URL, window: { open: (...args) => log.push(args) }, ...globals });
    return exports;
  }
  const activity = deps['@/lib/callActivity'] = load('lib/callActivity.ts');
  deps['./callActivity'] = activity;
  deps['./mobile'] = deps['@/lib/mobile'];
  const navigation = deps['@/lib/callNavigation'] = load('lib/callNavigation.ts');
  deps['@/hooks/useCallActivity'] = load('hooks/useCallActivity.ts');
  return { load, log, react, effects, mediaDevices, activity, navigation };
}

function nodes(tree) {
  if (Array.isArray(tree)) return tree.flatMap(nodes);
  return tree?.props ? [tree, ...nodes(tree.props.children)] : [tree];
}

function button(tree, label) {
  const match = nodes(tree).find(node => node?.type === 'button' &&
    (node.props['aria-label'] === label || nodes(node).includes(label)));
  assert.ok(match, 'Missing button ' + label);
  return match.props;
}

test('Settings and diagnostics reject even stale taps until the last call or lecture leaves', async () => {
  const { load, log, react, activity } = fixture();
  const { SettingsDialog } = load('components/chat/SettingsDialog.tsx');
  const { default: Install } = load('pages/Install.tsx');
  const settings = () => SettingsDialog({ open: true, onClose: () => log.push('closed') });
  function controls() {
    const home = settings();
    const useState = react.useState;
    react.useState = initial => { react.useState = useState; return ['calls', () => {}]; };
    return [
      button(home, 'Check call audio'),
      button(settings(), 'Check call connection'), button(Install(), 'Check'), button(Install(), 'Play tone'),
    ];
  }
  const before = controls();
  const endCall = activity.holdCallActivity();
  const leaveLecture = activity.holdCallActivity();
  for (const control of controls()) {
    assert.equal(control.disabled, true);
    assert.ok(control['aria-describedby']);
  }
  assert.ok(!button(settings(), 'Storage and downloads').disabled);
  for (const control of before) await control.onClick();
  assert.deepEqual(log, []);
  const privacy = button(settings(), 'Privacy and community rules');
  assert.ok(!privacy.disabled);
  privacy.onClick();
  assert.deepEqual(log, ['https://studygram.example/privacy']);
  endCall();
  assert.ok(controls().every(control => control.disabled));
  leaveLecture();
  log.length = 0;
  button(settings(), 'Privacy and community rules').onClick();
  for (const control of controls()) {
    assert.ok(!control.disabled);
    await control.onClick();
  }
  assert.deepEqual(log, ['/privacy', 'closed', '/install', 'closed', 'relay', 'mic', 'tone']);
});

test('secondary page links do not replace the call or forward private data to a browser', () => {
  const { activity, navigation: { handlePageDuringCall }, log } = fixture(false);
  assert.equal(handlePageDuringCall('/install'), false);
  const release = activity.holdCallActivity();
  assert.equal(handlePageDuringCall('/?conversation=one'), false);
  for (const path of ['/install', '/auth#secret', '/profile#secret', '/invite/private', '//elsewhere.test']) {
    assert.equal(handlePageDuringCall(path), true);
  }
  assert.deepEqual(log, []);
  assert.equal(handlePageDuringCall('/help?private=true#secret'), true);
  assert.deepEqual(log, [['https://studygram.example/help', '_blank', 'noopener,noreferrer']]);
  release();
  assert.equal(handlePageDuringCall('/profile#secret'), false);
});

test('voice capture waits during a call but text and attachments remain available', () => {
  const { load, log, activity } = fixture();
  const { Composer } = load('components/chat/Composer.tsx');
  const compose = value => Composer({ value, busy: false, onVoice: () => log.push('voice'), onSend: () => log.push('sent') });
  const mic = button(compose(''), 'Record voice message');
  const release = activity.holdCallActivity();
  mic.onClick();
  assert.ok(nodes(compose('')).some(node => node?.props?.disabled && node.props.title?.includes('call')));
  assert.ok(!button(compose(''), 'Attach file').disabled);
  const send = button(compose('question'), 'Send message');
  assert.ok(!send.disabled);
  send.onClick();
  assert.deepEqual(log, ['sent']);
  release();
  button(compose(''), 'Record voice message').onClick();
  assert.deepEqual(log, ['sent', 'voice']);
});

test('a voice note permission granted after joining a call immediately releases only its own mic', async () => {
  const { load, log, react, effects, mediaDevices, activity } = fixture();
  react.useLayoutEffect = effect => effects.push(effect);
  const { VoiceRecorder } = load('components/chat/VoiceRecorder.tsx');
  let grant;
  mediaDevices.getUserMedia = () => new Promise(resolve => { grant = resolve; });
  const recorder = VoiceRecorder({ onCancel: () => log.push('cancel'), onRecordingComplete: () => log.push('sent') });
  const cleanup = effects.map(effect => effect()).filter(Boolean);
  const request = recorder.props.onClick();
  const release = activity.holdCallActivity();
  grant({ getTracks: () => [{ stop: () => log.push('stopped') }] });
  await request;
  cleanup.forEach(dispose => dispose());
  assert.deepEqual(log, ['cancel', 'stopped']);
  assert.equal(activity.hasActiveCall(), true);
  release();
});

test('joining a call while recording a voice note releases the microphone without sending a message', async () => {
  const { load, log, react, effects, mediaDevices, activity } = fixture();
  react.useLayoutEffect = effect => effects.push(effect);
  const { VoiceRecorder } = load('components/chat/VoiceRecorder.tsx', {
    AudioContext: class {
      createMediaStreamSource() { return { connect() {} }; }
      createAnalyser() { return { frequencyBinCount: 1, getByteFrequencyData() {} }; }
      close() { log.push('context closed'); }
    },
    MediaRecorder: class {
      static isTypeSupported() { return true; }
      start() { this.state = 'recording'; }
      stop() { this.state = 'inactive'; log.push('recorder stopped'); this.onstop?.(); }
    },
    requestAnimationFrame: () => 1, cancelAnimationFrame() {}, setInterval: () => 1, clearInterval() {},
  });
  mediaDevices.getUserMedia = async () => ({ getTracks: () => [{ stop: () => log.push('mic stopped') }] });
  const recorder = VoiceRecorder({ onCancel: () => log.push('cancel'), onRecordingComplete: () => log.push('sent') });
  const cleanup = effects.map(effect => effect()).filter(Boolean);
  await recorder.props.onClick();
  assert.deepEqual(log, []);
  const release = activity.holdCallActivity();
  cleanup.forEach(dispose => dispose());
  assert.deepEqual(log, ['context closed', 'mic stopped', 'recorder stopped', 'cancel']);
  assert.equal(activity.hasActiveCall(), true);
  release();
});
