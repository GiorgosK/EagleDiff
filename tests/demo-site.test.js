const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { execFile, spawn } = require('node:child_process');
const { once } = require('node:events');
const { promisify } = require('node:util');

const demo = path.resolve(__dirname, '../examples/demo-site');

// The reviewer walkthrough in plugins/eaglediff/README.md: configure, take
// references, calibrate clean, then catch a CSS change without approving it.
test('the demo site walkthrough calibrates clean and catches a CSS change', async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'eaglediff-demo-'));
  const site = path.join(directory, 'site');
  const project = path.join(directory, 'project');
  await fs.cp(demo, site, { recursive: true });
  await fs.mkdir(project);
  const server = spawn(process.execPath, [path.join(demo, 'serve.js'), site, '0'], { stdio: ['ignore', 'pipe', 'inherit'] });
  t.after(async () => {
    server.kill();
    await fs.rm(directory, { recursive: true, force: true });
  });
  const [line] = await once(server.stdout, 'data');
  const baseURL = /http:\/\/127\.0\.0\.1:\d+/.exec(String(line))[0];

  const run = async (args, expectedExit = 0) => {
    let result;
    try {
      result = await promisify(execFile)(process.execPath, [path.resolve(__dirname, '../bin/eaglediff.js'), '--dir', project, ...args], {
        timeout: 120000,
        env: { ...process.env, INIT_CWD: '', EAGLEDIFF_DIR: '', EAGLEDIFF_CONFIG: '', GLOBAL_EAGLEDIFF_CONFIG: '', npm_config_config: '',
          npm_config_workers: '', EAGLEDIFF_DEFAULTS: 'none' }
      });
      result.code = 0;
    } catch (error) { result = error; }
    assert.equal(result.code, expectedExit, `${args.join(' ')}\n${result.stdout || ''}\n${result.stderr || ''}`);
    return result;
  };

  await run(['config', `--ref=${baseURL}`]);
  const config = JSON.parse(await fs.readFile(path.join(project, 'config.json'), 'utf8'));
  assert.deepEqual(config.scenarios.map(scenario => scenario.url).sort(), ['/', '/pricing.html']);
  await run(['reference']);
  const references = await fs.readdir(path.join(project, '.reg/reference'));
  assert.equal(references.length, config.scenarios.length * config.viewports.length);
  await run(['calibrate']);

  const stylesheet = path.join(site, 'style.css');
  await fs.writeFile(stylesheet, (await fs.readFile(stylesheet, 'utf8')).replace('background: #1f7a4d', 'background: #c0392b'));
  await run(['test'], 1);
  const out = JSON.parse(await fs.readFile(path.join(project, '.reg/run/out.json'), 'utf8'));
  // Only the home page has the button, so its captures fail at every viewport
  // and the pricing page's pass.
  const pricing = name => name.toLowerCase().includes('pricing');
  assert.equal(out.failedItems.length, config.viewports.length, out.failedItems.join(', '));
  assert.ok(!out.failedItems.some(pricing), out.failedItems.join(', '));
  assert.equal(out.passedItems.filter(pricing).length, config.viewports.length, out.passedItems.join(', '));
  assert.deepEqual(await fs.readdir(path.join(project, '.reg/reference')), references, 'references are not approved');
});
