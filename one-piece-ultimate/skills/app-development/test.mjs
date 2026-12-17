import { test } from 'node:test';
import assert from 'node:assert/strict';
import { run } from './index.mjs';
test('app skill distinguishes mobile and desktop app requests', () => {
  assert.equal(run({ request: 'Build an Android and iOS mobile app' }).platform, 'mobile');
  assert.equal(run({ request: 'Build a desktop app for Windows' }).platform, 'desktop');
});
