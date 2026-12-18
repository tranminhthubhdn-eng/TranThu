import test from 'node:test';
import assert from 'node:assert/strict';
import { STAYTRIP_BUSINESS, getStayTripCatalogue } from '../shared/staytrip-business.js';

test('StayTrip catalogue preserves the agreed zero-commission and two-free-listing model', () => {
  assert.equal(STAYTRIP_BUSINESS.brand, 'StayTrip');
  assert.equal(STAYTRIP_BUSINESS.commissionPercent, 0);
  assert.equal(STAYTRIP_BUSINESS.freeListings, 2);
  assert.equal(STAYTRIP_BUSINESS.plans.length, 9);
});

test('Vietnam and international price catalogues return the agreed proposed prices', () => {
  const vn = getStayTripCatalogue('VND');
  const global = getStayTripCatalogue('USD');
  assert.equal(vn.plans.find(x => x.code === 'vip_30').price, 109000);
  assert.equal(vn.plans.find(x => x.code === 'top_7').price, 49000);
  assert.equal(vn.plans.find(x => x.code === 'basic_monthly').price, 149000);
  assert.equal(global.plans.find(x => x.code === 'vip_30').price, 3.99);
  assert.equal(global.plans.find(x => x.code === 'top_7').price, 1.99);
  assert.equal(global.plans.find(x => x.code === 'basic_monthly').price, 5.99);
});
