import assert from 'node:assert/strict';
import { test } from 'node:test';
import { crash } from '../src/app/api/v1/api-response';

test('a crash is logged with its code and location, never its message', async (t) => {
  const log = t.mock.method(console, 'error', () => {});
  const error = Object.assign(new Error('bad value "secret family recipe"'), {
    code: '22P02',
  });
  const response = crash(error, 'RECIPE_SAVE_FAILED', 'Not saved.');
  assert.equal(response.status, 500);
  assert.equal((await response.json()).error.code, 'RECIPE_SAVE_FAILED');
  const logged = String(log.mock.calls[0].arguments[0]);
  assert.match(logged, /RECIPE_SAVE_FAILED: Error 22P02/);
  assert.match(logged, /api-response\.test/);
  assert.doesNotMatch(logged, /secret/);
});
