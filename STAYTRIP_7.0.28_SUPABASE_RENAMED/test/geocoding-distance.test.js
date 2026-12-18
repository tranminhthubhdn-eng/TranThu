import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server.js';

async function start(app,t){await new Promise(resolve=>app.server.listen(0,'127.0.0.1',resolve));t.after(async()=>{await new Promise(resolve=>app.server.close(resolve));app.db.close();});return `http://127.0.0.1:${app.server.address().port}`;}

test('geocoding endpoints require login and normalize search/reverse results',async t=>{
 const app=createApp({dbPath:':memory:',sessionSecret:'test-geocode-secret-1234567890-ABCDEFGHIJ',geocodeProvider:async({reverse,query})=>reverse?{lat:'10.0452',lon:'105.7469',display_name:'Can Tho, Vietnam',address:{city:'Can Tho',country:'Vietnam'}}:[{lat:'10.0452',lon:'105.7469',display_name:`Result for ${query}`,address:{city:'Can Tho',country:'Vietnam'}}]});
 const base=await start(app,t);
 assert.equal((await fetch(`${base}/api/geocode/search?q=Can%20Tho`)).status,401);
 const register=await fetch(`${base}/api/auth/register`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:'geo@example.com',displayName:'Geo User',password:'geocode-test-password-2026'})});assert.equal(register.status,201);
 const row=app.db.prepare('SELECT id FROM users WHERE email=?').get('geo@example.com');app.db.prepare('UPDATE users SET email_verified_at=CURRENT_TIMESTAMP WHERE id=?').run(row.id);
 const login=await fetch(`${base}/api/auth/login`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:'geo@example.com',password:'geocode-test-password-2026'})});const cookie=login.headers.get('set-cookie').split(';')[0];
 const search=await fetch(`${base}/api/geocode/search?q=Can%20Tho`,{headers:{cookie}});assert.equal(search.status,200);const result=await search.json();assert.equal(result.results[0].latitude,10.0452);assert.equal(result.results[0].address.city,'Can Tho');
 const reverse=await fetch(`${base}/api/geocode/reverse?lat=10.0452&lon=105.7469`,{headers:{cookie}});assert.equal(reverse.status,200);assert.equal((await reverse.json()).result.displayName,'Can Tho, Vietnam');
 const invalid=await fetch(`${base}/api/geocode/reverse?lat=100&lon=105`,{headers:{cookie}});assert.equal(invalid.status,400);
});

test('nearby listing search validates radius and orders results by haversine distance',async t=>{
 const app=createApp({dbPath:':memory:',sessionSecret:'test-distance-secret-1234567890-ABCDEFGHIJ'});const base=await start(app,t);
 app.db.prepare('UPDATE listings SET latitude=10.0452,longitude=105.7469 WHERE id=1').run();
 app.db.prepare('UPDATE listings SET latitude=10.1452,longitude=105.7469 WHERE id=2').run();
 const response=await fetch(`${base}/api/listings?latitude=10.0452&longitude=105.7469&radiusKm=25`);assert.equal(response.status,200);const data=await response.json();assert.equal(data.listings[0].id,1);assert.equal(data.listings[0].distanceKm,0);assert.ok(data.listings.some(x=>x.id===2));
 const invalid=await fetch(`${base}/api/listings?latitude=10&longitude=105&radiusKm=500`);assert.equal(invalid.status,400);
});