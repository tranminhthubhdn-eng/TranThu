// StayTrip commercial catalogue. Prices are initial proposed launch prices,
// not live payment offers. Payment activation is intentionally not implied here.
export const STAYTRIP_BUSINESS = Object.freeze({
  brand: 'StayTrip',
  commissionPercent: 0,
  freeListings: 2,
  freeListingRule: 'first_two_per_account',
  listingExpiryDays: [7, 15],
  moderationAutoHideThreshold: 3,
  moderationRequiresDistinctReporters: true,
  plans: Object.freeze([
    { code: 'vip_7', category: 'VIP', name: 'VIP 7 ngày', durationDays: 7, vnd: 39000, usd: 1.49 },
    { code: 'vip_15', category: 'VIP', name: 'VIP 15 ngày', durationDays: 15, vnd: 69000, usd: 2.49 },
    { code: 'vip_30', category: 'VIP', name: 'VIP 30 ngày', durationDays: 30, vnd: 109000, usd: 3.99 },
    { code: 'top_3', category: 'TOP', name: 'TOP 3 ngày', durationDays: 3, vnd: 29000, usd: 1.19 },
    { code: 'top_7', category: 'TOP', name: 'TOP 7 ngày', durationDays: 7, vnd: 49000, usd: 1.99 },
    { code: 'top_15', category: 'TOP', name: 'TOP 15 ngày', durationDays: 15, vnd: 89000, usd: 3.49 },
    { code: 'basic_monthly', category: 'Thành viên', name: 'Basic', durationDays: 30, vnd: 149000, usd: 5.99 },
    { code: 'pro_monthly', category: 'Thành viên', name: 'Pro', durationDays: 30, vnd: 299000, usd: 11.99 },
    { code: 'business_monthly', category: 'Thành viên', name: 'Business', durationDays: 30, vnd: 599000, usd: 22.99 }
  ])
});

export function getStayTripCatalogue(currency = 'VND') {
  const normalized = String(currency || '').toUpperCase() === 'VND' ? 'VND' : 'USD';
  return {
    brand: STAYTRIP_BUSINESS.brand,
    commissionPercent: STAYTRIP_BUSINESS.commissionPercent,
    freeListings: STAYTRIP_BUSINESS.freeListings,
    currency: normalized,
    plans: STAYTRIP_BUSINESS.plans.map(({ code, category, name, durationDays, vnd, usd }) => ({
      code, category, name, durationDays, price: normalized === 'VND' ? vnd : usd
    }))
  };
}
