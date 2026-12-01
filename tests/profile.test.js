const assert = require('node:assert/strict');
const { test } = require('node:test');
const cliFixture = require('./helpers/cli-fixture');

const row = (output, step) => output.split('\n').find(line => line.startsWith(`${step} `));

test('--profile prints step timings collected from every capture worker', async t => {
  const fixture = await cliFixture(t);
  fixture.config.core.workers = 2;
  fixture.config.onReadyScript = ['hooks/wait-for-fonts'];
  await fixture.save();
  await fixture.run(['reference']);

  const quiet = await fixture.run(['test']);
  assert.doesNotMatch(quiet.stdout, /\[profile\]/, 'no report without --profile');

  const { stdout } = await fixture.run(['test', '--profile']);
  assert.match(stdout, /\[profile\] Time per step/);
  // Two pages at one viewport, captured by two workers: both report back.
  assert.match(row(stdout, 'capture: navigation'), /^capture: navigation\s+2\s/);
  assert.match(row(stdout, 'capture: screenshot'), /^capture: screenshot\s+2\s/);
  assert.ok(row(stdout, 'run: compare (reg-suit)'), stdout);
  // The font hook runs again just before each screenshot: 2 captures, 4 runs.
  assert.match(row(stdout, 'hook: hooks/wait-for-fonts'), /^hook: hooks\/wait-for-fonts\s+4\s/);
  // The report comes before the completion line, sorted by total time.
  assert.ok(stdout.indexOf('[profile]') < stdout.indexOf('test completed'));
});
