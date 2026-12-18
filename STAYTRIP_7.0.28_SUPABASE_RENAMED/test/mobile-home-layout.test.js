import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

test('StayTrip native home screen contains the approved layout and all local category illustrations', () => {
  const root = path.resolve('.');
  const app = fs.readFileSync(path.join(root, 'mobile', 'App.js'), 'utf8');
  for (const label of ['Tìm kiếm', 'nơi ở lý tưởng', 'TÌM THUÊ', 'ĐĂNG TIN CHO THUÊ', 'Tin nổi bật', 'Xem tất cả', 'Yêu thích']) {
    assert.ok(app.includes(label), `Missing home UI label: ${label}`);
  }
  assert.match(app, /homeFeaturedRail/);
  assert.match(app, /navAdd/);
  for (let i = 1; i <= 10; i++) {
    const filename = `Cat_${String(i).padStart(2, '0')}.png`;
    assert.ok(fs.existsSync(path.join(root, 'public', 'category-assets', filename)), `Missing shared category art: ${filename}`);
    assert.ok(app.includes(`../public/category-assets/${filename}`), `Native app does not use shared category art: ${filename}`);
  }
  assert.ok(fs.existsSync(path.join(root, 'mobile', 'assets', 'home-header.jpg')) || fs.existsSync(path.join(root, 'public', 'category-assets', 'home-header.jpg')));
});
