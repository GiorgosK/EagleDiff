const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { pluginManifests } = require('../tools/release');

const root = path.resolve(__dirname, '..');
const readJson = file => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
const pkg = readJson('package.json');

test('agent plugin manifests carry the package version and name', () => {
  for (const file of pluginManifests) {
    const manifest = readJson(file);
    assert.equal(manifest.name, pkg.name, file);
    assert.equal(manifest.version, pkg.version, `${file} version (tools/release.js updates it)`);
  }
});

test('agent plugin marketplaces point at this repository root, which holds the skill', () => {
  const claude = readJson('.claude-plugin/marketplace.json');
  assert.deepEqual(claude.plugins.map(plugin => [plugin.name, plugin.source]), [[pkg.name, './']]);
  const codex = readJson('.agents/plugins/marketplace.json');
  assert.deepEqual(codex.plugins.map(plugin => [plugin.name, plugin.source.path]), [[pkg.name, './']]);
  assert.equal(readJson('.codex-plugin/plugin.json').skills, './skills/');
  assert.ok(fs.existsSync(path.join(root, 'skills', pkg.name, 'SKILL.md')));
});
