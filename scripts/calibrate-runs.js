// calibrate --runs N: repeats calibration and lists the captures that changed
// in any run, in how many runs, and where, to find what makes a site unstable.
// Each run is an ordinary calibrate in a child process, so a single run keeps
// its own exit code, report and results entry.
const fs = require('fs/promises');
const path = require('path');
const { spawn } = require('child_process');
const { createRequire } = require('module');
const { regCliRequire } = require('./pixel-limit');

function validateRuns(value) {
  const runs = Number(value);
  if (!Number.isInteger(runs) || runs < 1 || String(value).trim() === '') {
    throw new Error(`Invalid --runs value: ${value}. Expected a whole number of 1 or more.`);
  }
  return runs;
}

// Width and height from a PNG header, without decoding the image.
async function pngSize(file) {
  const handle = await fs.open(file);
  try {
    const { buffer } = await handle.read(Buffer.alloc(24), 0, 24, 0);
    return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
  } finally {
    await handle.close();
  }
}

// reg-cli's diff image draws unchanged pixels in grey and changed ones in
// colour (red, or yellow for antialiasing), so the coloured pixels' bounding
// box is the changed area, measured with the comparison's own colour threshold.
async function changedArea(diffFile, PNG) {
  const { width, height, data } = PNG.sync.read(await fs.readFile(diffFile));
  let left = width, top = height, right = -1, bottom = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = (y * width + x) * 4;
      if (data[index] === data[index + 1] && data[index + 1] === data[index + 2]) continue;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
    }
  }
  return right < 0 ? null : { left, top, right, bottom };
}

// Reads the run's comparison and returns what changed per screenshot, or null
// when the run stopped before comparing.
async function readRun(workingDir, PNG) {
  let result;
  try { result = JSON.parse(await fs.readFile(path.join(workingDir, 'out.json'), 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  const changed = new Map();
  for (const name of result.failedItems || []) {
    const [expected, actual] = await Promise.all(['expected', 'actual'].map(dir =>
      pngSize(path.join(workingDir, dir, name)).catch(error => { if (error.code === 'ENOENT') return null; throw error; })));
    const area = await changedArea(path.join(workingDir, 'diff', name), PNG).catch(error => {
      if (error.code === 'ENOENT') return null; throw error;
    });
    changed.set(name, { area, expected, actual });
  }
  // A capture that failed has no actual screenshot, so it compares as deleted.
  return { changed, failedCaptures: [...(result.deletedItems || []), ...(result.newItems || [])] };
}

function merge(first, second) {
  if (!first) return second;
  if (!second) return first;
  return {
    left: Math.min(first.left, second.left), top: Math.min(first.top, second.top),
    right: Math.max(first.right, second.right), bottom: Math.max(first.bottom, second.bottom)
  };
}

function summarize(runs, names, totalCaptures) {
  const items = new Map();
  const entry = name => {
    if (!items.has(name)) items.set(name, { changedRuns: [], failedRuns: [], area: null, sizes: new Set(), reference: null });
    return items.get(name);
  };
  runs.forEach((run, index) => {
    for (const [name, change] of run.changed) {
      const item = entry(name);
      item.changedRuns.push(index + 1);
      item.area = merge(item.area, change.area);
      if (change.expected) item.reference = change.expected;
      if (change.expected && change.actual
        && (change.expected.width !== change.actual.width || change.expected.height !== change.actual.height)) {
        item.sizes.add(`${change.actual.width}×${change.actual.height}`);
      }
    }
    for (const name of run.failedCaptures) entry(name).failedRuns.push(index + 1);
  });

  const count = runs.length;
  const lines = [];
  const stable = totalCaptures - items.size;
  lines.push(`[eaglediff] ${count} calibration run(s): ${items.size} capture(s) changed or failed, ${stable} matched the references every time.`);
  const sorted = [...items].sort(([a, first], [b, second]) =>
    second.changedRuns.length + second.failedRuns.length - first.changedRuns.length - first.failedRuns.length || a.localeCompare(b));
  for (const [name, item] of sorted) {
    const parts = [];
    const runList = list => list.length === count ? '' : ` (run ${list.join(', ')})`;
    if (item.changedRuns.length) parts.push(`changed in ${item.changedRuns.length} of ${count} run(s)${runList(item.changedRuns)}`);
    if (item.area) parts.push(`area x ${item.area.left}–${item.area.right}, y ${item.area.top}–${item.area.bottom}`);
    if (item.sizes.size && item.reference) parts.push(`size ${item.reference.width}×${item.reference.height} → ${[...item.sizes].join(', ')}`);
    if (item.failedRuns.length) parts.push(`capture failed in ${item.failedRuns.length} of ${count} run(s)${runList(item.failedRuns)}`);
    lines.push(`  ${names.get(name) || name}: ${parts.join('; ')}`);
  }
  if (items.size) {
    lines.push('Areas are in screenshot pixels. Changed in every run: the references may be out of date. Changed in some runs: the page is unstable there; steady or hide that part. The report shows the last run only.');
  }
  return lines.join('\n');
}

function runOnce(args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(__dirname, 'run.js'), 'calibrate', ...args], { stdio: 'inherit', env });
    child.on('error', reject);
    child.on('exit', (code, signal) => resolve({ code, signal }));
  });
}

// Runs calibrate `runs` times and prints the summary. Returns the exit code:
// 1 when any run changed, failed or stopped.
async function calibrateRuns({ runs, args, workingDir, names, totalCaptures, env = process.env }) {
  const PNG = loadPng();
  const completed = [];
  let exitCode = 0;
  for (let run = 1; run <= runs; run += 1) {
    console.log(`[eaglediff] Calibration run ${run} of ${runs}`);
    const { code, signal } = await runOnce(args, env);
    if (signal) throw new Error(`Calibration run ${run} was stopped by ${signal}.`);
    if (code !== 0) exitCode = 1;
    const result = await readRun(workingDir, PNG);
    if (!result) {
      console.error(`[eaglediff] Calibration run ${run} stopped before comparing; skipping the remaining runs.`);
      break;
    }
    completed.push(result);
  }
  if (completed.length) console.log(summarize(completed, names, totalCaptures));
  return exitCode;
}

// pngjs is a dependency of img-diff-js, which reg-cli uses for comparisons.
function loadPng() {
  return createRequire(regCliRequire().resolve('img-diff-js/package.json'))('pngjs').PNG;
}

module.exports = { calibrateRuns, changedArea, summarize, validateRuns };
