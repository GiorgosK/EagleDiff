const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { pluginManifests } = require('../tools/release');

const root = path.resolve(__dirname, '..');
const pluginRoot = path.join(root, 'plugins', 'eaglediff');
const readJson = file => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
const pkg = readJson('package.json');

test('agent plugin manifests carry the package version and name', () => {
  for (const file of pluginManifests) {
    const manifest = readJson(file);
    assert.equal(manifest.name, pkg.name, file);
    assert.equal(manifest.version, pkg.version, `${file} version (tools/release.js updates it)`);
  }
});

test('agent plugin marketplaces point at the skill-only plugin folder', () => {
  const claude = readJson('.claude-plugin/marketplace.json');
  assert.deepEqual(claude.plugins.map(plugin => [plugin.name, plugin.source]), [[pkg.name, './plugins/eaglediff']]);
  const codex = readJson('.agents/plugins/marketplace.json');
  assert.deepEqual(codex.plugins.map(plugin => [plugin.name, plugin.source.path]), [[pkg.name, './plugins/eaglediff']]);
  assert.equal(readJson('plugins/eaglediff/.codex-plugin/plugin.json').skills, './skills/');
  assert.ok(fs.existsSync(path.join(pluginRoot, 'skills', pkg.name, 'SKILL.md')));
  assert.ok(pkg.files.includes('plugins/eaglediff/skills/'), 'the npm package ships the skill');
});

// The plugin is installed on its own, so it holds copies of these files and
// no executable code (the CLI comes from npm).
test('the plugin folder holds current copies of the icon and license, and no scripts', () => {
  assert.deepEqual(fs.readFileSync(path.join(pluginRoot, '.claude-plugin', 'icon.png')), fs.readFileSync(path.join(root, 'docs/images/eaglediff-logo.png')));
  assert.deepEqual(fs.readFileSync(path.join(pluginRoot, 'LICENSE')), fs.readFileSync(path.join(root, 'LICENSE')));
  const files = fs.readdirSync(pluginRoot, { recursive: true }).map(String);
  assert.deepEqual(files.filter(file => /\.(?:[cm]?js|ts|sh|py)$/.test(file) || file.split(path.sep)[0] === 'bin'), []);
});
