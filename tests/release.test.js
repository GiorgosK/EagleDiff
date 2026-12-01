const assert = require('node:assert/strict');
const { test } = require('node:test');
const { nextVersion, releaseChangelog, releaseChangelogNotes, repositorySlug, releasePageUrl } = require('../tools/release');

const changelog = `# Changelog

Intro.

## Unreleased

### Fixed

- A fix.

## 0.1.1 - 2026-11-27

- Older.
`;

test('nextVersion bumps patch, minor and major, or takes an exact version', () => {
  assert.equal(nextVersion('0.1.1', 'patch'), '0.1.2');
  assert.equal(nextVersion('0.1.1', 'minor'), '0.2.0');
  assert.equal(nextVersion('0.1.1', 'major'), '1.0.0');
  assert.equal(nextVersion('0.1.1', '0.3.0'), '0.3.0');
  assert.throws(() => nextVersion('0.1.1', 'big'), /patch, minor, major/);
});

test('releaseChangelog moves Unreleased under the new version and keeps older releases', () => {
  const { notes, text } = releaseChangelog(changelog, '0.1.2', '2026-12-01');
  assert.equal(notes, '### Fixed\n\n- A fix.');
  assert.equal(text, `# Changelog

Intro.

## Unreleased

## 0.1.2 - 2026-12-01

### Fixed

- A fix.

## 0.1.1 - 2026-11-27

- Older.
`);
  // A resumed release reads the same notes back.
  assert.equal(releaseChangelogNotes(text, '0.1.2'), notes);
});

test('releaseChangelog refuses an empty Unreleased section', () => {
  const { text } = releaseChangelog(changelog, '0.1.2', '2026-12-01');
  assert.throws(() => releaseChangelog(text, '0.1.3', '2026-12-02'), /Unreleased" section of CHANGELOG.md is empty/);
});

test('the project changelog and package metadata work with the release script', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const pkg = require('../package.json');
  assert.equal(repositorySlug(pkg), 'GiorgosK/EagleDiff');
  const text = fs.readFileSync(path.join(__dirname, '..', 'CHANGELOG.md'), 'utf8');
  assert.match(text, /\n## Unreleased\n/);
  assert.ok(pkg.files.every(entry => !entry.startsWith('tools')), 'the release script is not published');
  const url = new URL(releasePageUrl('GiorgosK/EagleDiff', 'v0.1.2', 'Eaglediff 0.1.2', 'Notes & more'));
  assert.equal(url.pathname, '/GiorgosK/EagleDiff/releases/new');
  assert.equal(url.searchParams.get('tag'), 'v0.1.2');
  assert.equal(url.searchParams.get('body'), 'Notes & more');
});
