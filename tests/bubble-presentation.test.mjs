import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

function compile(path, imports = {}) {
  const source = readFileSync(new URL('../src/' + path, import.meta.url), 'utf8');
  const module = { exports: {} };
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  vm.runInNewContext(code, { module, exports: module.exports, require: name => imports[name] });
  return module.exports;
}

const { displayMessage } = compile('components/chat/messagePresentation.ts', { '@/lib/media': compile('lib/media.ts') });
const { forwardTargets } = compile('components/chat/forwardTargets.ts');

test('nested forwards have one label, leave the source intact and preserve captions', () => {
  const message = Object.freeze({ content: '📤 Forwarded:\n📤 Forwarded:\r\nFirst line\nSecond line', file_url: 'cached', file_name: 'talk.webm' });
  const display = displayMessage(message);
  assert.equal(display.forwarded, true);
  assert.equal(display.text, 'First line\nSecond line');
  assert.equal(displayMessage({ content: 'User wrote 📤 Forwarded:\nNotes' }).forwarded, false);
  assert.equal(displayMessage({ content: '📤 Forwarded message' }).text, '📤 Forwarded message');
  const file = displayMessage({ content: '📤 Forwarded:\n📤 Forwarded message', file_url: 'notes.pdf' });
  assert.equal(file.forwarded, true);
  assert.equal(file.text, '');
});

test('visual tiles recognize signed and opaque paths while preserving explicit audio types', () => {
  assert.equal(displayMessage({ file_url: 'image.webp?token=fake' }).kind, 'image');
  assert.equal(displayMessage({ file_url: 'opaque', file_name: 'notes.AVIF' }).kind, 'image');
  assert.equal(displayMessage({ file_url: 'lecture.mp4#t=15' }).kind, 'video');
  assert.equal(displayMessage({ file_url: 'voice.webm?token=fake' }).kind, 'audio');
  assert.equal(displayMessage({ message_type: 'audio', file_url: 'sample.mp4' }).kind, 'audio');
  assert.equal(displayMessage({ message_type: 'video', file_url: 'sample.webm' }).kind, 'video');
  assert.equal(displayMessage({ file_url: 'signed-url', file_name: 'slides.pdf' }).kind, 'pdf');
  assert.equal(displayMessage({ content: 'no attachment', file_name: 'photo.jpg' }).kind, null);
});

test('only the synthetic voice stamp is omitted when the player presents the duration', () => {
  const voice = { file_name: 'voice_123456.m4a', file_url: 'attachment', content: '🎤 Voice message (0:21)' };
  assert.equal(displayMessage(voice).text, '');
  assert.equal(displayMessage({ ...voice, content: '📤 Forwarded:\n' + voice.content }).voice, true);
  assert.equal(displayMessage({ ...voice, content: voice.content + ' Test' }).text, voice.content + ' Test');
  assert.equal(displayMessage({ ...voice, file_name: 'talk.webm' }).text, voice.content);
});

test('forward search distinguishes identical names by username and does not expose phone numbers', () => {
  const chats = ['one', 'two'].map(id => ({
    id, type: 'direct', participants: [{ user_id: id, profile: { full_name: 'Jota', username: id, phone_number: '123456' } }],
  }));
  const matches = forwardTargets(chats, 'self', '  @TwO ');
  assert.equal(matches.length, 1);
  assert.equal(matches[0].id, 'two');
  assert.equal(matches[0].detail, '@two');
  assert.equal(forwardTargets(chats, 'self', 'Jota').length, 2);
  assert.equal(forwardTargets(chats, 'self', '123456').length, 0);
});

test('forward picker lists only writable channels and preserves the saved-chat exclusion', () => {
  const chats = ['owner', 'admin', 'member'].map(role => ({
    id: role, name: role, type: 'channel', participants: [{ user_id: 'self', role }, { user_id: 'other', role: 'admin' }],
  }));
  chats.push({ id: 'saved', isSavedMessages: true }, { id: 'class', type: 'group', name: 'Class' });
  assert.deepEqual(Array.from(forwardTargets(chats, 'self', ''), target => target.id), ['owner', 'admin', 'class']);
});
