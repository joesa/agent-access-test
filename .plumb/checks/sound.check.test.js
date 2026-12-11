// plumb-requirement: R21
// Acceptance check: sounds are synthesised locally with WebAudio — no audio
// files, no network, nothing fetched.
// Run: node --test .plumb/checks/sound.check.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../../src/audio.js', import.meta.url), 'utf8');

test('the sound module synthesises with WebAudio only', () => {
  assert.match(source, /AudioContext/);
  assert.match(source, /createOscillator/);
  assert.match(source, /createGain/);
});

test('the sound module never touches the network or files', () => {
  for (const forbidden of ['fetch(', 'XMLHttpRequest', 'WebSocket', 'new Audio(', '.mp3', '.ogg', '.wav', 'import(']) {
    assert.ok(!source.includes(forbidden), `audio.js must not use ${forbidden}`);
  }
});

test('the sound module can be switched off and never throws without audio', async () => {
  const { createSound } = await import('../../src/audio.js');
  const sound = createSound();
  assert.equal(sound.isEnabled(), true);
  sound.setEnabled(false);
  assert.equal(sound.isEnabled(), false);
  // No AudioContext exists in plain Node; every sound must degrade silently.
  sound.keyClick();
  sound.equals();
  sound.error();
  sound.unlock();
});