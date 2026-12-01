const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs/promises');
const path = require('node:path');
const cliFixture = require('./helpers/cli-fixture');

const css = { headers: { 'Content-Type': 'text/css' }, body: 'body { background: rgb(0, 128, 0); }' };
const page = '<link rel="stylesheet" href="/style.css"><h1>Styled</h1>';

async function setUp(t, stylesheet) {
  const fixture = await cliFixture(t);
  fixture.config.scenarios = [{ url: '/one' }];
  fixture.config.core.temporaryErrorRetries = 2;
  fixture.pages['/one'] = page;
  let requests = 0;
  Object.defineProperty(fixture.pages, '/style.css', { enumerable: true, get: () => stylesheet(++requests) });
  await fixture.save();
  return { fixture, requests: () => requests };
}

// The capture's top-left pixel: green only when the stylesheet applied.
async function cornerColour(fixture) {
  const { PNG } = require(require.resolve('pngjs', { paths: [path.dirname(require.resolve('reg-suit/package.json'))] }));
  const [file] = await fixture.files();
  const png = PNG.sync.read(await fs.readFile(path.join(fixture.directory, '.reg/reference', file)));
  return [...png.data.subarray(0, 3)];
}

test('a stylesheet that fails temporarily is retried instead of captured without styles', async t => {
  const { fixture, requests } = await setUp(t, count => count === 1 ? { status: 503, body: 'busy' } : css);
  const result = await fixture.run(['reference']);
  assert.match(result.stderr, /Stylesheet did not load \(HTTP 503\): http:\/\/127\.0\.0\.1:\d+\/style\.css/);
  assert.match(result.stderr, /retrying 1\/2/);
  assert.equal(requests(), 2);
  assert.deepEqual(await cornerColour(fixture), [0, 128, 0]);
});

test('a stylesheet that keeps failing fails the capture and keeps the references', async t => {
  let broken = false;
  const { fixture } = await setUp(t, () => broken ? { status: 502, body: 'gateway' } : css);
  await fixture.run(['reference']);
  const before = await fixture.files();

  broken = true;
  const result = await fixture.run(['reference'], 1);
  assert.match(result.stderr, /Capture failed/);
  assert.match(result.stderr, /Stylesheet did not load \(HTTP 502\)/);
  assert.deepEqual(await fixture.files(), before);
  assert.deepEqual(await cornerColour(fixture), [0, 128, 0], 'the styled reference is unchanged');
});

test('a stylesheet answering 404 only warns, because every visit looks the same', async t => {
  const { fixture, requests } = await setUp(t, () => ({ status: 404, body: 'missing' }));
  const result = await fixture.run(['reference']);
  assert.match(result.stderr, /Warning: .*Stylesheet answered HTTP 404: http:\/\/127\.0\.0\.1:\d+\/style\.css/);
  assert.equal(requests(), 1, 'no retry');
  assert.deepEqual(await cornerColour(fixture), [255, 255, 255]);
});
