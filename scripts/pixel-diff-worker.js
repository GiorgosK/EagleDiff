// Counts changed pixels for pixel-limit.js off the main thread. img-diff-js
// decodes and compares synchronously, so worker threads let several tall
// screenshots be checked at once.
const { parentPort, workerData } = require('worker_threads');

const { imgDiff } = require(workerData.imgDiffPath);

parentPort.on('message', async job => {
  try {
    const { diffCount } = await imgDiff(job.diff);
    parentPort.postMessage({ item: job.item, diffCount });
  } catch (error) {
    parentPort.postMessage({ item: job.item, error: error.stack || String(error) });
  }
});
