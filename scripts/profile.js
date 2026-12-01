// Timing report for --profile. Capture workers record how long each step and
// hook took and send the totals to the parent process, which prints one table
// sorted by total time. Worker times add up across parallel captures, so the
// totals can exceed the run's wall time.
const enabled = () => process.env.EAGLEDIFF_PROFILE === '1';
const totals = new Map();

function add(name, ms, count = 1, max = ms) {
  const entry = totals.get(name) || { name, count: 0, total: 0, max: 0 };
  entry.count += count;
  entry.total += ms;
  entry.max = Math.max(entry.max, max);
  totals.set(name, entry);
}

async function time(name, fn) {
  if (!enabled()) return fn();
  const started = performance.now();
  try {
    return await fn();
  } finally {
    add(name, performance.now() - started);
  }
}

const entries = () => [...totals.values()];

function merge(list) {
  for (const entry of list || []) add(entry.name, entry.total, entry.count, entry.max);
}

function format() {
  const rows = entries().sort((a, b) => b.total - a.total);
  if (!rows.length) return '';
  const width = Math.max(4, ...rows.map(row => row.name.length));
  const line = (name, count, total, average, max) =>
    `${name.padEnd(width)}  ${count.padStart(5)}  ${total.padStart(9)}  ${average.padStart(8)}  ${max.padStart(8)}`;
  return [
    '[profile] Time per step. Capture steps add up across workers, so totals can exceed the wall time.',
    line('Step', 'Count', 'Total s', 'Avg ms', 'Max ms'),
    ...rows.map(row => line(row.name, String(row.count), (row.total / 1000).toFixed(1),
      String(Math.round(row.total / row.count)), String(Math.round(row.max))))
  ].join('\n');
}

module.exports = { enabled, time, add, entries, merge, format };
