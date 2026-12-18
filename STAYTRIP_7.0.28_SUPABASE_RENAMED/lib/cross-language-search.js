// Offline, deterministic cross-language search vocabulary for common property intents.
// This is a lexical expansion aid, not an AI/semantic translation engine.
const CONCEPTS = [
  ['apartment','flat','condo','căn hộ','chung cư','wohnung','appartement','apartamento','appartamento','квартира','квартири','mieszkanie','daire','شقة','अपार्टमेंट','อพาร์ตเมนต์','apartemen','apartmen','公寓','アパート','아파트'],
  ['house','home','nhà','nhà riêng','haus','casa','maison','дом','будинок','dom','ev','منزل','घर','บ้าน','rumah','房屋','家','주택'],
  ['room','phòng','phòng trọ','zimmer','habitación','habitacion','chambre','quarto','camera','kamer','комната','кімната','pokój','pokoj','oda','غرفة','कमरा','ห้อง','kamar','bilik','房间','部屋','방'],
  ['land','plot','đất','lô đất','grundstück','grundstuck','terreno','terrain','terreno','terreno','grond','земля','ділянка','działka','dzialka','arsa','أرض','ज़मीन','ที่ดิน','tanah','土地','토지'],
  ['hotel','khách sạn','hotel','hôtel','hotel','отель','готель','hotel','otel','فندق','होटल','โรงแรม','hotel','酒店','ホテル','호텔'],
  ['homestay','nhà nghỉ','nhà ở cùng chủ','homestay','gastfamilie','alojamiento familiar','hébergement chez l’habitant','casa de família','casa vacanze','gastgezin','гостевой дом','гостьовий будинок','kwatera prywatna','pansiyon','إقامة منزلية','होमस्टे','โฮมสเตย์','penginapan rumah','民宿','民泊','홈스테이'],
  ['villa','biệt thự','biệt thự nghỉ dưỡng','villa','vila','вилла','вілла','willa','lüks villa','فيلا','विला','วิลล่า','vila','别墅','ヴィラ','빌라'],
  ['resort','khu nghỉ dưỡng','nghỉ dưỡng','resort','ferienanlage','complejo turístico','station balnéaire','resort','villaggio turistico','vakantiepark','курорт','курорт','ośrodek wypoczynkowy','tatil köyü','منتجع','रिसॉर्ट','รีสอร์ต','resor','度假村','リゾート','리조트'],
  ['serviced apartment','căn hộ dịch vụ','aparthotel','serviced apartment','möblierte wohnung','apartamento con servicios','appartement avec services','apartamento com serviços','appartamento servito','gemeubileerd appartement','апартаменты с обслуживанием','апартаменти з обслуговуванням','apartament z obsługą','eşyalı daire','شقة فندقية','सर्विस्ड अपार्टमेंट','เซอร์วิสอพาร์ตเมนต์','apartemen berlayanan','服务式公寓','サービスアパートメント','서비스 아파트'],
  ['rent','rental','thuê','cho thuê','long rent','lease','mieten','vermietung','alquiler','renta','louer','location','alugar','affitto','huren','аренда','оренда','wynajem','kiralık','إيجار','किराया','เช่า','sewa','出租','賃貸','임대'],
  ['buy','purchase','mua','mua nhà','kaufen','kauf','comprar','acheter','acquistare','kopen','купить','купівля','kupno','satın al','شراء','खरीदें','ซื้อ','beli','购买','購入','구매'],
  ['sell','sale','bán','bán nhà','verkaufen','verkauf','vender','vendre','vendere','verkopen','продать','продаж','sprzedaż','satılık','بيع','बेचना','ขาย','jual','出售','売却','판매'],
  ['short stay','short term','ngắn hạn','thuê ngắn hạn','kurzaufenthalt','kurzzeitmiete','estancia corta','court séjour','soggiorno breve','kort verblijf','краткосрочно','короткостроково','krótki pobyt','kısa süreli','إقامة قصيرة','अल्पकालिक','ระยะสั้น','jangka pendek','短租','短期滞在','단기'],
  ['long term','long-term','dài hạn','thuê dài hạn','langzeit','langfristig','larga duración','longue durée','lungo termine','lange termijn','долгосрочно','довгостроково','długoterminowo','uzun dönem','طويل الأجل','दीर्घकालिक','ระยะยาว','jangka panjang','长租','長期','장기'],
  ['beach','bãi biển','biển','strand','playa','plage','spiaggia','strand','пляж','пляж','plaża','plaza','شاطئ','समुद्र तट','ชายหาด','pantai','海滩','ビーチ','해변'],
  ['cheap','affordable','giá rẻ','rẻ','günstig','billig','barato','pas cher','economico','goedkoop','дешево','недорого','tani','ucuz','رخيص','सस्ता','ราคาถูก','murah','便宜','安い','저렴한']
];

function normalize(value) {
  return String(value || '').normalize('NFD').replace(/(\p{Script=Latin})\p{M}+/gu, '$1').normalize('NFC').toLocaleLowerCase().replace(/đ/g, 'd').replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ');
}
const INDEX = new Map();
for (const variants of CONCEPTS) {
  const normalized = [...new Set(variants.map(normalize).filter(Boolean))];
  for (const variant of normalized) INDEX.set(variant, { normalized, raw: [...new Set(variants)] });
}
export const normalizeCrossLanguageText = normalize;

export function expandCrossLanguageSearch(query, { maxTokens = 48 } = {}) {
  const normalizedQuery = normalize(query);
  if (!normalizedQuery) return { tokens: [], expandedTokens: [], sqlTerms: [], concepts: 0 };
  const sourceTokens = (normalizedQuery.match(/[\p{L}\p{M}\p{N}]{2,}/gu) || []).slice(0, 8);
  const expanded = new Set(sourceTokens);
  const sqlTerms = new Set(String(query || '').normalize('NFKC').match(/[\p{L}\p{N}]{2,}/gu) || []);
  const matchedGroups = new Set();
  for (const [variant, group] of INDEX) {
    const phraseMatch = variant.includes(' ') && normalizedQuery.includes(variant);
    const tokenMatch = !variant.includes(' ') && sourceTokens.includes(variant);
    if (phraseMatch || tokenMatch) {
      matchedGroups.add(group);
      for (const synonym of group.raw) sqlTerms.add(synonym);
      for (const synonym of group.normalized) {
        for (const token of (synonym.match(/[\p{L}\p{M}\p{N}]{2,}/gu) || [])) expanded.add(token);
      }
    }
  }
  const caseAwareSqlTerms = new Set();
  for (const term of [...sqlTerms].slice(0, maxTokens)) {
    caseAwareSqlTerms.add(term);
    caseAwareSqlTerms.add(term.toLocaleLowerCase());
    caseAwareSqlTerms.add(term.toLocaleUpperCase());
  }
  return {
    tokens: sourceTokens,
    expandedTokens: [...expanded].slice(0, maxTokens),
    sqlTerms: [...caseAwareSqlTerms],
    concepts: matchedGroups.size
  };
}

export const CROSS_LANGUAGE_SEARCH_CONCEPT_COUNT = CONCEPTS.length;