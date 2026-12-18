// Exercises the same image sanitizer pipeline locally; this is not a production upload test.
import sharp from 'sharp';
import { processListingImage, IMAGE_LIMITS } from '../lib/image-sanitize.js';
const count = Math.max(1, Math.min(100, Number(process.env.IMAGE_TEST_COUNT || 12)));
const concurrency = Math.max(1, Math.min(16, Number(process.env.IMAGE_TEST_CONCURRENCY || 4)));
const width = Math.max(64, Math.min(IMAGE_LIMITS.inputDimension, Number(process.env.IMAGE_TEST_WIDTH || 2400)));
const height = Math.max(64, Math.min(IMAGE_LIMITS.inputDimension, Number(process.env.IMAGE_TEST_HEIGHT || 1600)));
const source = await sharp({ create: { width, height, channels: 3, background: { r: 90, g: 120, b: 160 } } }).jpeg({ quality: 88 }).toBuffer();
if (source.length > IMAGE_LIMITS.inputBytes) throw new Error('Generated fixture exceeds the configured upload input limit.');
let next = 0, failed = 0, totalOutput = 0;
const durations = [];
async function worker() {
  while (true) {
    const i = next++;
    if (i >= count) return;
    const start = performance.now();
    try { const out = await processListingImage(source, 'image/jpeg'); totalOutput += out.buffer.length; durations.push(performance.now() - start); }
    catch (error) { failed++; console.error(`Image ${i + 1}: ${error.message}`); }
  }
}
const start = performance.now();
await Promise.all(Array.from({ length: Math.min(concurrency, count) }, worker));
const elapsed = performance.now() - start;
const sorted = durations.sort((a,b) => a-b);
console.log(JSON.stringify({ mode: 'local-image-pipeline-only', count, concurrency, sourceBytes: source.length, outputBytesTotal: totalOutput, elapsedMs: Math.round(elapsed), throughputImagesPerSecond: Number((durations.length / (elapsed / 1000)).toFixed(2)), latencyMs: { p95: Math.round(sorted[Math.max(0, Math.ceil(sorted.length * .95) - 1)] || 0) }, failures: failed, processMemory: process.memoryUsage() }, null, 2));
if (failed) process.exitCode = 1;