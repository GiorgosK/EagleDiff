#!/usr/bin/env node
// Interactive release for maintainers: pnpm run release
// Asks before every step that changes something, and can be run again after a
// failure: steps already done (commit, push, npm version, tag) are skipped.
// Not part of the npm package.
const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const readline = require('readline/promises');

const root = path.resolve(__dirname, '..');
const changelogPath = path.join(root, 'CHANGELOG.md');
const packagePath = path.join(root, 'package.json');
// Agent plugin manifests carry the package version too.
const pluginManifests = ['plugins/eaglediff/.claude-plugin/plugin.json', 'plugins/eaglediff/.codex-plugin/plugin.json'];

function nextVersion(current, kind) {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(current);
  if (!match) throw new Error(`Unexpected current version: ${current}`);
  const [major, minor, patch] = match.slice(1).map(Number);
  if (kind === 'patch') return `${major}.${minor}.${patch + 1}`;
  if (kind === 'minor') return `${major}.${minor + 1}.0`;
  if (kind === 'major') return `${major + 1}.0.0`;
  if (/^\d+\.\d+\.\d+$/.test(kind)) return kind;
  throw new Error(`Answer patch, minor, major or a version such as 1.2.3, not "${kind}".`);
}

// Returns the "Unreleased" notes and the changelog with them moved under the
// new version, leaving an empty "Unreleased" section above.
function releaseChangelog(text, version, date) {
  const start = text.indexOf('\n## Unreleased\n');
  if (start === -1) throw new Error('CHANGELOG.md has no "## Unreleased" section.');
  const bodyStart = start + '\n## Unreleased\n'.length;
  const next = text.indexOf('\n## ', bodyStart);
  const notes = text.slice(bodyStart, next === -1 ? undefined : next).trim();
  if (!notes) throw new Error('The "Unreleased" section of CHANGELOG.md is empty. Add the changes first.');
  const updated = `${text.slice(0, start)}\n## Unreleased\n\n## ${version} - ${date}\n\n${notes}\n${next === -1 ? '' : text.slice(next)}`;
  return { notes, text: updated };
}

function repositorySlug(pkg) {
  const match = /github\.com[/:]([^/]+\/[^/.]+)/.exec(pkg.repository?.url || '');
  if (!match) throw new Error('package.json repository.url must point to GitHub.');
  return match[1];
}

function releasePageUrl(slug, tag, title, body) {
  const query = new URLSearchParams({ tag, title, body });
  return `https://github.com/${slug}/releases/new?${query}`;
}

const output = (command, args) => execFileSync(command, args, { cwd: root, encoding: 'utf8' }).trim();
const succeeds = (command, args) => {
  try { execFileSync(command, args, { cwd: root, stdio: 'ignore' }); return true; } catch { return false; }
};
const run = (command, args) => new Promise((resolve, reject) => {
  const child = spawn(command, args, { cwd: root, stdio: 'inherit' });
  child.on('error', reject);
  child.on('exit', code => code === 0 ? resolve() : reject(new Error(`${command} ${args.join(' ')} failed (exit ${code}).`)));
});
// Sets "version" in each JSON file, keeping key order and formatting.
function writeVersion(file, version) {
  const data = JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
  fs.writeFileSync(path.join(root, file), `${JSON.stringify({ ...data, version }, null, 2)}\n`);
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

// Polls GitHub's public API, so no gh login is needed. Bounded to 30 minutes.
async function waitForCi(slug, sha) {
  const deadline = Date.now() + 30 * 60 * 1000;
  let last = '';
  while (Date.now() < deadline) {
    const response = await fetch(`https://api.github.com/repos/${slug}/actions/runs?head_sha=${sha}`, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'eaglediff-release' }
    });
    if (!response.ok) throw new Error(`GitHub API answered HTTP ${response.status}; check CI on the Actions page instead.`);
    const runs = (await response.json()).workflow_runs || [];
    const status = runs.length ? runs.map(entry => `${entry.name}: ${entry.conclusion || entry.status}`).join(', ') : 'waiting for CI to start';
    if (status !== last) console.log(`  CI ${status}`);
    last = status;
    if (runs.length && runs.every(entry => entry.status === 'completed')) {
      const failed = runs.filter(entry => entry.conclusion !== 'success');
      if (failed.length) throw new Error(`CI failed: ${failed.map(entry => entry.html_url).join(' ')}`);
      return;
    }
    await sleep(20000);
  }
  throw new Error('CI did not finish within 30 minutes.');
}

async function main() {
  const prompt = readline.createInterface({ input: process.stdin, output: process.stdout });
  const ask = async question => (await prompt.question(`\n${question} `)).trim();
  const confirm = async question => !/^n/i.test(await ask(`${question} [Y/n]`));
  const step = title => console.log(`\n== ${title}`);
  try {
    step('Checks');
    const branch = output('git', ['branch', '--show-current']);
    if (branch !== 'main') throw new Error(`Release from main, not ${branch}.`);
    if (output('git', ['status', '--porcelain'])) throw new Error('Commit or stash your changes first (git status).');
    await run('git', ['fetch', '--quiet', 'origin', 'main', '--tags']);
    if (output('git', ['rev-list', '--count', 'HEAD..origin/main']) !== '0') throw new Error('origin/main has commits you do not have. Pull first.');
    if (!succeeds('npm', ['whoami'])) throw new Error('Not logged in to npm. Run npm login first.');
    console.log(`  On main, clean, up to date, logged in to npm as ${output('npm', ['whoami'])}.`);

    let pkg = JSON.parse(fs.readFileSync(packagePath, 'utf8'));
    const slug = repositorySlug(pkg);
    const defaults = JSON.parse(fs.readFileSync(path.join(root, 'config-default.json'), 'utf8')).version;
    const lastRelease = output('git', ['log', '-1', '--format=%s']);
    let version;
    let notes;

    // A release commit whose tag is not on GitHub yet: an earlier run stopped.
    if (lastRelease === `Release ${pkg.version}` && !output('git', ['ls-remote', '--tags', 'origin', `v${pkg.version}`])) {
      version = pkg.version;
      notes = releaseChangelogNotes(fs.readFileSync(changelogPath, 'utf8'), version);
      console.log(`  Resuming release ${version}: its commit exists but the release is not finished.`);
    } else {
      step('Version');
      const changelog = fs.readFileSync(changelogPath, 'utf8');
      const preview = releaseChangelog(changelog, '0.0.0', 'date').notes;
      console.log(`  Current version ${pkg.version}. Unreleased changes:\n\n${preview}\n`);
      version = nextVersion(pkg.version, (await ask('New version: patch, minor, major, or e.g. 1.2.3?')) || 'patch');
      if (!await confirm(`Default settings version stays ${defaults}. Right? (If defaults changed, answer n and bump config-default.json first.)`)) return;

      step('Tests');
      if (await confirm('Run pnpm run test:unit and the package smoke test (several minutes)?')) {
        await run('pnpm', ['run', 'test:unit']);
        await run('bash', ['.github/package-smoke.sh']);
      }

      step(`Release commit ${version}`);
      const released = releaseChangelog(changelog, version, new Date().toISOString().slice(0, 10));
      notes = released.notes;
      fs.writeFileSync(changelogPath, released.text);
      pkg = { ...pkg, version };
      fs.writeFileSync(packagePath, `${JSON.stringify(pkg, null, 2)}\n`);
      for (const file of pluginManifests) writeVersion(file, version);
      await run('git', ['--no-pager', 'diff', '--stat']);
      if (!await confirm(`Commit "Release ${version}"?`)) {
        await run('git', ['checkout', '--', 'CHANGELOG.md', 'package.json', ...pluginManifests]);
        console.log('  Undone; nothing changed.');
        return;
      }
      await run('git', ['commit', '-q', '-am', `Release ${version}`]);
    }

    const sha = output('git', ['rev-parse', 'HEAD']);
    step('Push and CI');
    if (output('git', ['rev-list', '--count', 'origin/main..HEAD']) !== '0') {
      if (!await confirm('Push main to GitHub?')) return;
      await run('git', ['push', 'origin', 'main']);
    }
    console.log('  Waiting for CI (checks every 20 seconds)...');
    await waitForCi(slug, sha);

    step('npm');
    if (succeeds('npm', ['view', `eaglediff@${version}`, 'version'])) console.log(`  ${version} is already on npm.`);
    else {
      if (!await confirm(`Publish eaglediff ${version} to npm? (npm asks for your 2FA code)`)) return;
      await run('npm', ['publish']);
    }

    step('Tag');
    const tag = `v${version}`;
    if (!succeeds('git', ['rev-parse', '-q', '--verify', `refs/tags/${tag}`])) {
      await run('git', ['tag', '-a', tag, sha, '-m', `Eaglediff ${version} (default settings ${defaults})`]);
    }
    if (!output('git', ['ls-remote', '--tags', 'origin', tag])) await run('git', ['push', 'origin', tag]);
    console.log(`  ${tag} is on GitHub.`);

    step('GitHub release');
    const url = releasePageUrl(slug, tag, `Eaglediff ${version}`, `Default settings: ${defaults}\n\n${notes}`);
    console.log(`  Opening the release page with the notes filled in; check them and click "Publish release".\n  ${url}`);
    const opener = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'explorer' : 'xdg-open';
    spawn(opener, [url], { stdio: 'ignore', detached: true }).on('error', () => {}).unref();

    console.log(`\nDone. Update your own copy with: npm install -g eaglediff`);
  } finally {
    prompt.close();
  }
}

// Notes of an already released version, for resuming after the commit.
function releaseChangelogNotes(text, version) {
  const heading = text.indexOf(`\n## ${version} - `);
  if (heading === -1) throw new Error(`CHANGELOG.md has no section for ${version}.`);
  const bodyStart = text.indexOf('\n', heading + 1) + 1;
  const next = text.indexOf('\n## ', bodyStart);
  return text.slice(bodyStart, next === -1 ? undefined : next).trim();
}

if (require.main === module) {
  main().catch(error => {
    console.error(`\nRelease stopped: ${error.message}`);
    process.exitCode = 1;
  });
}

module.exports = { pluginManifests, nextVersion, releaseChangelog, releaseChangelogNotes, repositorySlug, releasePageUrl, waitForCi };
