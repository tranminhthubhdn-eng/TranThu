import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
test('listing image upload and map coordinates are wired across Web, iOS and Android clients',async()=>{
 const [server,html,web,mobile,pkg]=await Promise.all(['server.js','public/index.html','public/app.js','mobile/App.js','mobile/package.json'].map(f=>readFile(path.join(root,f),'utf8')));
 const mobilePackage=JSON.parse(pkg);
 assert.match(server,/MAX_IMAGE_BYTES = 5 \* 1024 \* 1024/);
 assert.match(server,/MAX_LISTING_IMAGES = 8/);
 assert.match(server,/listingImageUploadMatch/);
 assert.match(server,/latitude REAL/); assert.match(server,/longitude REAL/);
 assert.match(html,/type="file"[^>]+multiple/); assert.match(html,/name="latitude"/); assert.match(html,/name="longitude"/);
 assert.match(web,/api\/my\/listings\/\$\{data\.listing\.id\}\/images/);
 assert.match(web,/openstreetmap\.org/); assert.match(web,/export\/embed\.html/); assert.match(server,/frame-src https:\/\/www\.openstreetmap\.org/);
 assert.match(mobile,/expo-image-picker/); assert.ok(mobilePackage.dependencies['expo-image-picker']);
 assert.match(html,/id="listingMapPicker"/); assert.match(web,/tile\.openstreetmap\.org/); assert.match(web,/listingPickerMap\.on\('click'/);
 assert.match(mobile,/WebView/); assert.match(mobile,/buildNativeMapHtml/); assert.match(mobile,/ReactNativeWebView\.postMessage/); assert.match(mobile,/tile\.openstreetmap\.org/); assert.ok(mobilePackage.dependencies['react-native-webview']); assert.equal(mobilePackage.dependencies['react-native-maps'],undefined);
 assert.match(server,/interactive-openstreetmap-location-picker-web-ios-android/); assert.match(server,/https:\/\/esm\.sh/);
 assert.match(server,/https:\/\/unpkg\.com/); assert.match(server,/https:\/\/tile\.openstreetmap\.org/);
 assert.match(mobile,/uploadListingImage/); assert.match(mobile,/openstreetmap\.org/); assert.match(mobile,/onMessage=/); assert.match(mobile,/mixedContentMode=\"never\"|mixedContentMode=\{\s*'never'\s*\}/);
});

test('mobile map bridge restricts top-level navigation and validates coordinate bounds', async()=>{
 const mobile=await readFile(path.join(root,'mobile/App.js'),'utf8');
 assert.match(mobile,/onShouldStartLoadWithRequest=\{navigation=>navigation\.url==='about:blank'\}/);
 assert.match(mobile,/message\.latitude>=-90&&message\.latitude<=90/);
 assert.match(mobile,/message\.longitude>=-180&&message\.longitude<=180/);
});

test('image upload retries resume the existing listing instead of creating duplicates',async()=>{
 const [mobile,web,server]=await Promise.all(['mobile/App.js','public/app.js','server.js'].map(f=>readFile(path.join(root,f),'utf8')));
 assert.match(mobile,/pendingImageListingId/);
 assert.match(mobile,/pendingImageIndex/);
 assert.match(web,/pendingListingUpload/);
 assert.match(web,/pendingListingUpload\.nextIndex/);
 assert.match(server,/BEGIN IMMEDIATE/);
 assert.match(server,/currentImages\.length >= MAX_LISTING_IMAGES/);
 assert.match(server,/await unlink\(filePath\)/);
});

test('map and media controls have translated labels in all 26 locales',async()=>{
 const {LANGUAGE_OPTIONS,WEB_TRANSLATIONS,MOBILE_TRANSLATIONS}=await import('../public/i18n.js');
 const keys=['mapPickerTitle','mapPickerHint','mapPickerNoSelection','mapPickerSelected','mapPickerLoadError','mapTapHint','chooseImages','imageTooLarge','imageTypeUnsupported','imageUploadResume'];
 const core=['vi','en','de','es','fr','pt','it','nl','ru','uk','pl','tr','ar','hi','th','ms','id','zh','ja','ko','bn','af','sq','am','az','bg'];
 for(const code of core) for(const key of keys){
  assert.ok(typeof WEB_TRANSLATIONS[code]?.[key]==='string'&&WEB_TRANSLATIONS[code][key].length>0,`Web ${code}.${key} missing`);
  assert.ok(typeof MOBILE_TRANSLATIONS[code]?.[key]==='string'&&MOBILE_TRANSLATIONS[code][key].length>0,`Mobile ${code}.${key} missing`);
 }
});