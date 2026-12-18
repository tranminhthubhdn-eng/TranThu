import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const readJson = async (file) => JSON.parse(await readFile(path.join(root, file), 'utf8'));

test('release version is consistent across backend, Web package and Expo clients', async () => {
  const rootPackage = await readJson('package.json');
  const mobilePackage = await readJson('mobile/package.json');
  const appJson = await readJson('mobile/app.json');
  const server = await readFile(path.join(root, 'server.js'), 'utf8');
  const healthRoute = server.match(/pathname === '\/api\/health'[\s\S]{0,260}?version: '([^']+)'/);
  assert.ok(healthRoute, 'health endpoint must publish a version');
  assert.equal(mobilePackage.version, rootPackage.version);
  assert.equal(appJson.expo.version, rootPackage.version);
  assert.equal(healthRoute[1], rootPackage.version);
});

test('all static assets referenced by the Web entry document exist locally', async () => {
  const html = await readFile(path.join(root, 'public/index.html'), 'utf8');
  const references = [...html.matchAll(/(?:src|href)="(\/(?:app\.css|app\.js|i18n\.js))"/g)].map(m => m[1]);
  assert.deepEqual(new Set(references), new Set(['/app.css', '/app.js']));
  for (const ref of references) await access(path.join(root, 'public', ref.slice(1)));
});

test('native client imports are declared runtime dependencies or React Native core', async () => {
  const pkg = await readJson('mobile/package.json');
  const app = await readFile(path.join(root, 'mobile/App.js'), 'utf8');
  const imports = [...app.matchAll(/from ['"]([^./][^'"]*)['"]/g)].map(m => m[1]);
  const external = [...new Set(imports.filter(x => !['react','react-native'].includes(x)))];
  for (const name of external) assert.ok(pkg.dependencies?.[name], `missing native runtime dependency: ${name}`);
});

test('Docker example binds to the standard IPv4 loopback used by a local reverse proxy', async () => {
  const readme = await readFile(path.join(root, 'README.md'), 'utf8');
  assert.match(readme, /docker run --name global-home -p 127\.0\.0\.1:3000:3000/);
  assert.doesNotMatch(readme, /docker run --name global-home -p 127\.0\.1\.1:3000:3000/);
});