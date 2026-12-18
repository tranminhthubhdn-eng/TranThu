import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const read=async file=>readFile(path.join(root,file),'utf8');

test('GPS, address search and nearby radius are wired across all clients',async()=>{
 const [server,web,mobile,appJson,pkg]=await Promise.all(['server.js','public/app.js','mobile/App.js','mobile/app.json','mobile/package.json'].map(read));
 const config=JSON.parse(appJson),dependencies=JSON.parse(pkg).dependencies;
 assert.match(server,/nominatim\.openstreetmap\.org/);assert.match(server,/radiusKm/);assert.match(server,/distanceKm/);
 assert.match(web,/navigator\.geolocation\.getCurrentPosition/);assert.match(web,/api\/geocode\/search/);assert.match(mobile,/expo-location/);assert.ok(dependencies['expo-location']);
 assert.ok(config.expo.ios.infoPlist.NSLocationWhenInUseUsageDescription);assert.ok(config.expo.android.permissions.includes('ACCESS_FINE_LOCATION'));
});

test('GPS browser permission policy allows same-origin geolocation only',async()=>{
 const server=await read('server.js');
 assert.match(server,/Permissions-Policy':\s*'camera=\(\), microphone=\(\), geolocation=\(self\)'/);
 assert.doesNotMatch(server,/geolocation=\(\)/);
});

test('image management APIs are owner-scoped and metadata sanitizer is used for uploads',async()=>{
 const [server,mobile,web]=await Promise.all(['server.js','mobile/App.js','public/app.js'].map(read));
 assert.match(server,/listingImageManageMatch/);assert.match(server,/req\.method==='DELETE'/);assert.match(server,/req\.method==='PUT'/);assert.match(server,/processListingImage\(buffer,mime\)/);
 assert.match(mobile,/manageListingImage/);assert.match(web,/images\/\$\{index\}/);
});

test('translation controls require explicit consent and preserve source text',async()=>{
 const [server,web,mobile]=await Promise.all(['server.js','public/app.js','mobile/App.js'].map(read));
 assert.match(server,/consentToExternalProcessing!==true/);assert.match(web,/translateContent\(text/);assert.match(web,/Cho phép gửi nội dung này/);assert.match(mobile,/consentToExternalProcessing:true/);assert.match(mobile,/translationConsent/);
});

test('deployment template keeps database and images on persistent storage behind Caddy HTTPS',async()=>{
 const [compose,caddy,docker,env,lockText]=await Promise.all(['compose.yaml','deploy/Caddyfile','Dockerfile','.env.example','package-lock.json'].map(read));const lock=JSON.parse(lockText);
 assert.match(compose,/global_home_data:\/app\/data/);assert.match(compose,/443:443/);assert.match(caddy,/reverse_proxy app:3000/);assert.match(caddy,/X-Real-IP/);assert.match(docker,/COPY package\.json package-lock\.json \.\//);assert.match(docker,/npm ci --omit=dev/);assert.match(docker,/chown -R node:node \/app\/data/);assert.match(compose,/read_only: true/);assert.match(compose,/no-new-privileges:true/);assert.match(compose,/cap_drop:/);assert.equal(lock.lockfileVersion,3);assert.equal(lock.packages['node_modules/sharp'].version,'0.34.1');assert.match(lock.packages['node_modules/sharp'].resolved,/registry\.npmjs\.org/);assert.match(env,/PUBLIC_DOMAIN=/);
});