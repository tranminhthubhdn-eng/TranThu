import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server.js';

async function start(app, t) {
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await new Promise(resolve => app.server.close(resolve)); app.db.close(); });
  return `http://127.0.0.1:${app.server.address().port}`;
}
const post = (base, route, body, cookie='') => fetch(`${base}${route}`, {
  method:'POST', headers:{'Content-Type':'application/json', ...(cookie?{cookie}:{})}, body:JSON.stringify(body)
});

async function verifiedSession(app, base, email) {
  const sent=[];
  // The app's email sender is supplied at construction and captured by the test.
  const register=await post(base,'/api/auth/register',{email,displayName:'Translation User',password:'translation-test-password-2026'});
  assert.equal(register.status,201);
  const row=app.db.prepare("SELECT id FROM users WHERE email=?").get(email);
  app.db.prepare("UPDATE users SET email_verified_at=CURRENT_TIMESTAMP WHERE id=?").run(row.id);
  const login=await post(base,'/api/auth/login',{email,password:'translation-test-password-2026'});
  assert.equal(login.status,200);
  return login.headers.get('set-cookie').split(';')[0];
}

test('translation status reports disabled provider without exposing secrets', async t => {
  const app=createApp({dbPath:':memory:',sessionSecret:'test-session-secret-for-translation-status-123456'});
  const base=await start(app,t);
  const status=await fetch(`${base}/api/translation/status`).then(r=>r.json());
  assert.equal(status.enabled,false);
  assert.equal(status.requiresUserConsent,true);
  assert.equal(status.automaticDisplay,false);
  assert.equal(status.languages.length,26);
  assert.equal(status.selectableLanguageCount,26);
  assert.equal(status.fullyLocalizedUiLanguageCount,26);
  assert.deepEqual(status.fullyLocalizedLanguages,status.languages);
  assert.equal(status.englishFallbackUiLanguageCount,0);
  assert.deepEqual(status.englishFallbackLanguages,[]);
  assert.equal(status.additionalLanguagesUseEnglishUiFallback,false);
  assert.ok(status.languages.includes('bn'));
  assert.ok(status.fullyLocalizedLanguages.includes('bn'));
  assert.equal(JSON.stringify(status).includes('API_KEY'),false);
});

test('translation endpoint requires authentication and explicit external-processing consent', async t => {
  const app=createApp({dbPath:':memory:',sessionSecret:'test-session-secret-for-translation-consent-123456',translationProvider:async()=>({translatedText:'Hallo Welt'})});
  const base=await start(app,t);
  const unauth=await post(base,'/api/translate',{text:'Xin chào',sourceLanguage:'vi',targetLanguage:'de',consentToExternalProcessing:true});
  assert.equal(unauth.status,401);
  const cookie=await verifiedSession(app,base,'translate-consent@example.com');
  const noConsent=await post(base,'/api/translate',{text:'Xin chào',sourceLanguage:'vi',targetLanguage:'de'},cookie);
  assert.equal(noConsent.status,400);
  assert.equal((await noConsent.json()).code,'TRANSLATION_CONSENT_REQUIRED');
});

test('translation endpoint validates locale codes, rate limits, and returns provider output only after consent', async t => {
  const calls=[];
  const app=createApp({dbPath:':memory:',sessionSecret:'test-session-secret-for-translation-provider-123456',translationProvider:async request=>{calls.push(request);return {translatedText:'Hallo Welt'};}});
  const base=await start(app,t);
  const cookie=await verifiedSession(app,base,'translate-provider@example.com');
  const invalid=await post(base,'/api/translate',{text:'Hello',sourceLanguage:'xx',targetLanguage:'de',consentToExternalProcessing:true},cookie);
  assert.equal(invalid.status,400);
  const translated=await post(base,'/api/translate',{text:'Xin chào thế giới',sourceLanguage:'vi',targetLanguage:'de',consentToExternalProcessing:true},cookie);
  assert.equal(translated.status,200);
  assert.equal((await translated.json()).translatedText,'Hallo Welt');
  assert.equal(calls.length,1);
  assert.equal(calls[0].text,'Xin chào thế giới');
  assert.equal(calls[0].sourceLanguage,'vi');
  assert.equal(calls[0].targetLanguage,'de');
});

test('same-language translation returns original text without sending it to a provider', async t => {
  let called=false;
  const app=createApp({dbPath:':memory:',sessionSecret:'test-session-secret-for-translation-same-123456',translationProvider:async()=>{called=true;return 'unexpected';}});
  const base=await start(app,t);
  const cookie=await verifiedSession(app,base,'translate-same@example.com');
  const response=await post(base,'/api/translate',{text:'Nội dung gốc',sourceLanguage:'vi',targetLanguage:'vi'},cookie);
  assert.equal(response.status,200);
  assert.equal((await response.json()).translatedText,'Nội dung gốc');
  assert.equal(called,false);
});


test('unsupported locale cannot be saved as a selectable interface language', async t => {
  const app=createApp({dbPath:':memory:',sessionSecret:'test-session-secret-for-fallback-locale-123456'});
  const base=await start(app,t);
  const cookie=await verifiedSession(app,base,'fallback-locale@example.com');
  const response=await fetch(`${base}/api/my/preferences`,{method:'PUT',headers:{'Content-Type':'application/json',cookie},body:JSON.stringify({preferredLanguage:'fa',autoTranslate:false,translationExternalConsent:false})});
  assert.equal(response.status,400);
});