// GLOBAL HOME 7.0.26 — restored approved 10-category marketplace taxonomy.
// Shared by Web and the React Native app (iOS/Android).
// Legacy listing types remain accepted and mapped where their meaning fits a current category.
export const CATEGORIES = Object.freeze([
  { value: 'room', key: null, vi: 'Nhà trọ', en: 'Rental rooms', image: '/category-assets/Cat_01.png' },
  { value: 'property_home', key: null, vi: 'Căn hộ - nhà ở', en: 'Apartments & homes', image: '/category-assets/Cat_03.png' },
  { value: 'hotel', key: null, vi: 'Khách sạn', en: 'Hotels', image: '/category-assets/Cat_02.png' },
  { value: 'restaurant', key: null, vi: 'Nhà hàng', en: 'Restaurants', image: '/category-assets/Cat_04.png' },
  { value: 'office_space', key: null, vi: 'Văn phòng - mặt bằng', en: 'Offices & commercial spaces', image: '/category-assets/Cat_05.png' },
  { value: 'resort_villa', key: null, vi: 'Resort & Villa', en: 'Resorts & villas', image: '/category-assets/Cat_06.png' },
  { value: 'homestay', key: null, vi: 'Homestay', en: 'Homestays', image: '/category-assets/Cat_07.png' },
  { value: 'transport_ticket', key: null, vi: 'Vé tàu - vé máy bay', en: 'Train & flight tickets', image: '/category-assets/Cat_08.png' },
  { value: 'travel_company', key: null, vi: 'Công ty du lịch', en: 'Travel companies', image: '/category-assets/Cat_09.png' },
  { value: 'tour_cruise', key: null, vi: 'Tour - du thuyền', en: 'Tours & cruises', image: '/category-assets/Cat_10.png' }
]);

// Legacy types are deliberately retained for old listings and incoming historical records.
export const CATEGORY_TYPE_GROUPS = Object.freeze({
  room: Object.freeze(['room']),
  property_home: Object.freeze(['property_home', 'apartment', 'serviced_apartment', 'house']),
  hotel: Object.freeze(['hotel', 'hostel']),
  restaurant: Object.freeze(['restaurant']),
  office_space: Object.freeze(['office_space', 'commercial_space']),
  resort_villa: Object.freeze(['resort_villa', 'resort', 'villa']),
  homestay: Object.freeze(['homestay']),
  transport_ticket: Object.freeze(['transport_ticket', 'train_ticket', 'flight_ticket', 'ferry_ticket']),
  travel_company: Object.freeze(['travel_company']),
  tour_cruise: Object.freeze(['tour_cruise', 'tour', 'cruise'])
});

// 'land' is accepted as an archived listing type but is not a current category.
export const LEGACY_LISTING_TYPES = Object.freeze([
  'apartment', 'serviced_apartment', 'house', 'hostel', 'commercial_space',
  'resort', 'villa', 'land'
]);
export const LISTING_TYPE_VALUES = Object.freeze([
  ...new Set([...Object.keys(CATEGORY_TYPE_GROUPS), ...Object.values(CATEGORY_TYPE_GROUPS).flat(), ...LEGACY_LISTING_TYPES])
]);

export function listingTypesForCategory(value) {
  if (CATEGORY_TYPE_GROUPS[value]) return [...CATEGORY_TYPE_GROUPS[value]];
  for (const types of Object.values(CATEGORY_TYPE_GROUPS)) if (types.includes(value)) return [...types];
  return [];
}

export function listingMatchesCategory(listingType, categoryValue) {
  return listingTypesForCategory(categoryValue).includes(listingType);
}

export function canonicalCategoryForType(value) {
  if (CATEGORY_TYPE_GROUPS[value]) return value;
  return Object.entries(CATEGORY_TYPE_GROUPS).find(([, types]) => types.includes(value))?.[0] || '';
}

// Ten category labels in each of the app's existing 26 selectable languages.
export const CATEGORY_LABELS = Object.freeze({
  vi: ['Nhà trọ', 'Căn hộ - nhà ở', 'Khách sạn', 'Nhà hàng', 'Văn phòng - mặt bằng', 'Resort & Villa', 'Homestay', 'Vé tàu - vé máy bay', 'Công ty du lịch', 'Tour - du thuyền'],
  en: ['Rental rooms', 'Apartments & homes', 'Hotels', 'Restaurants', 'Offices & commercial spaces', 'Resorts & villas', 'Homestays', 'Train & flight tickets', 'Travel companies', 'Tours & cruises'],
  de: ['Mietzimmer', 'Wohnungen & Häuser', 'Hotels', 'Restaurants', 'Büros & Gewerbeflächen', 'Resorts & Villen', 'Homestays', 'Zug- & Flugtickets', 'Reiseunternehmen', 'Touren & Kreuzfahrten'],
  es: ['Habitaciones en alquiler', 'Apartamentos y viviendas', 'Hoteles', 'Restaurantes', 'Oficinas y locales comerciales', 'Resorts y villas', 'Alojamientos en casas', 'Billetes de tren y avión', 'Empresas de viajes', 'Tours y cruceros'],
  fr: ['Chambres à louer', 'Appartements et maisons', 'Hôtels', 'Restaurants', 'Bureaux et locaux commerciaux', 'Complexes hôteliers et villas', 'Hébergements chez l’habitant', 'Billets de train et d’avion', 'Agences de voyage', 'Circuits et croisières'],
  pt: ['Quartos para alugar', 'Apartamentos e casas', 'Hotéis', 'Restaurantes', 'Escritórios e espaços comerciais', 'Resorts e villas', 'Hospedagens em casas', 'Passagens de trem e avião', 'Empresas de turismo', 'Passeios e cruzeiros'],
  it: ['Camere in affitto', 'Appartamenti e case', 'Hotel', 'Ristoranti', 'Uffici e spazi commerciali', 'Resort e ville', 'Alloggi in famiglia', 'Biglietti di treno e aereo', 'Aziende di viaggio', 'Tour e crociere'],
  nl: ['Huurkamers', 'Appartementen en woningen', 'Hotels', 'Restaurants', 'Kantoren en bedrijfsruimtes', 'Resorts en villa’s', 'Gastverblijven', 'Trein- en vliegtickets', 'Reisbedrijven', 'Tours en cruises'],
  ru: ['Комнаты в аренду', 'Квартиры и дома', 'Отели', 'Рестораны', 'Офисы и коммерческие помещения', 'Курорты и виллы', 'Проживание в семье', 'Билеты на поезд и самолёт', 'Туристические компании', 'Туры и круизы'],
  uk: ['Кімнати в оренду', 'Квартири та будинки', 'Готелі', 'Ресторани', 'Офіси й комерційні приміщення', 'Курорти та вілли', 'Проживання в родині', 'Квитки на потяг і літак', 'Туристичні компанії', 'Тури та круїзи'],
  pl: ['Pokoje na wynajem', 'Mieszkania i domy', 'Hotele', 'Restauracje', 'Biura i lokale komercyjne', 'Kurorty i wille', 'Noclegi u gospodarzy', 'Bilety kolejowe i lotnicze', 'Firmy turystyczne', 'Wycieczki i rejsy'],
  tr: ['Kiralık odalar', 'Daireler ve evler', 'Oteller', 'Restoranlar', 'Ofisler ve ticari alanlar', 'Tatil köyleri ve villalar', 'Aile yanı konaklama', 'Tren ve uçak biletleri', 'Seyahat şirketleri', 'Turlar ve kruvaziyerler'],
  ar: ['غرف للإيجار', 'شقق ومنازل', 'فنادق', 'مطاعم', 'مكاتب ومساحات تجارية', 'منتجعات وفلل', 'إقامة منزلية', 'تذاكر القطارات والطيران', 'شركات السفر', 'جولات ورحلات بحرية'],
  hi: ['किराए के कमरे', 'अपार्टमेंट और घर', 'होटल', 'रेस्तराँ', 'कार्यालय और व्यावसायिक स्थान', 'रिसॉर्ट और विला', 'होमस्टे', 'ट्रेन और हवाई टिकट', 'यात्रा कंपनियाँ', 'टूर और क्रूज़'],
  th: ['ห้องเช่า', 'อพาร์ตเมนต์และบ้าน', 'โรงแรม', 'ร้านอาหาร', 'สำนักงานและพื้นที่เชิงพาณิชย์', 'รีสอร์ตและวิลล่า', 'โฮมสเตย์', 'ตั๋วรถไฟและเครื่องบิน', 'บริษัทท่องเที่ยว', 'ทัวร์และเรือสำราญ'],
  ms: ['Bilik sewa', 'Apartmen & rumah', 'Hotel', 'Restoran', 'Pejabat & ruang komersial', 'Resort & vila', 'Inap desa', 'Tiket kereta api & kapal terbang', 'Syarikat pelancongan', 'Lawatan & kapal persiaran'],
  id: ['Kamar sewa', 'Apartemen & rumah', 'Hotel', 'Restoran', 'Kantor & ruang komersial', 'Resor & vila', 'Homestay', 'Tiket kereta & pesawat', 'Perusahaan perjalanan', 'Tur & kapal pesiar'],
  zh: ['出租房间', '公寓与住宅', '酒店', '餐厅', '办公室与商业空间', '度假村与别墅', '民宿', '火车票与机票', '旅游公司', '旅游团与邮轮'],
  ja: ['賃貸ルーム', 'アパート・住宅', 'ホテル', 'レストラン', 'オフィス・商業スペース', 'リゾート＆ヴィラ', 'ホームステイ', '鉄道・航空券', '旅行会社', 'ツアー・クルーズ'],
  ko: ['임대 객실', '아파트 및 주택', '호텔', '레스토랑', '사무실 및 상업 공간', '리조트 및 빌라', '홈스테이', '기차 및 항공권', '여행사', '투어 및 크루즈'],
  bn: ['ভাড়ার কক্ষ', 'অ্যাপার্টমেন্ট ও বাড়ি', 'হোটেল', 'রেস্তোরাঁ', 'অফিস ও বাণিজ্যিক স্থান', 'রিসোর্ট ও ভিলা', 'হোমস্টে', 'ট্রেন ও বিমান টিকিট', 'ভ্রমণ কোম্পানি', 'ট্যুর ও ক্রুজ'],
  af: ['Huurkamers', 'Woonstelle en huise', 'Hotelle', 'Restaurante', 'Kantore en kommersiële ruimtes', 'Oorde en villas', 'Tuisverblyf', 'Trein- en vliegkaartjies', 'Reismaatskappye', 'Toere en vaarte'],
  sq: ['Dhoma me qira', 'Apartamente dhe shtëpi', 'Hotele', 'Restorante', 'Zyra dhe hapësira tregtare', 'Resorte dhe vila', 'Akomodim në familje', 'Bileta treni dhe avioni', 'Kompani udhëtimi', 'Ture dhe kroçera'],
  am: ['የኪራይ ክፍሎች', 'አፓርታማዎች እና ቤቶች', 'ሆቴሎች', 'ምግብ ቤቶች', 'ቢሮዎች እና የንግድ ቦታዎች', 'ሪዞርቶች እና ቪላዎች', 'የቤተሰብ ማረፊያ', 'የባቡር እና የአውሮፕላን ትኬቶች', 'የጉዞ ኩባንያዎች', 'ጉብኝቶች እና የመርከብ ጉዞዎች'],
  az: ['Kirayə otaqlar', 'Mənzillər və evlər', 'Otellər', 'Restoranlar', 'Ofislər və kommersiya sahələri', 'Kurortlar və villalar', 'Ailə yanında qalma', 'Qatar və təyyarə biletləri', 'Səyahət şirkətləri', 'Turlar və kruizlər'],
  bg: ['Стаи под наем', 'Апартаменти и къщи', 'Хотели', 'Ресторанти', 'Офиси и търговски площи', 'Курорти и вили', 'Настаняване в домакинство', 'Билети за влак и самолет', 'Туристически компании', 'Турове и круизи']
});

// Archived land listings remain readable, but land is not exposed as a current category.
const LEGACY_LABELS = Object.freeze({
  vi: 'Đất đai', en: 'Land', de: 'Grundstücke', es: 'Terrenos', fr: 'Terrains', pt: 'Terrenos', it: 'Terreni', nl: 'Grond', ru: 'Земельные участки', uk: 'Земельні ділянки', pl: 'Działki', tr: 'Araziler', ar: 'أراضٍ', hi: 'ज़मीन', th: 'ที่ดิน', ms: 'Tanah', id: 'Tanah', zh: '土地', ja: '土地', ko: '토지', bn: 'জমি', af: 'Grond', sq: 'Tokë', am: 'መሬት', az: 'Torpaq', bg: 'Земя'
});

export function categoryLabel(value, translations = {}, language = 'en') {
  if (value === 'land') return LEGACY_LABELS[language] || LEGACY_LABELS.en;
  const category = CATEGORIES.find(item => item.value === value) ||
    CATEGORIES.find(item => CATEGORY_TYPE_GROUPS[item.value]?.includes(value));
  if (!category) return value;
  const labels = CATEGORY_LABELS[language] || CATEGORY_LABELS.en;
  const index = CATEGORIES.findIndex(item => item.value === category.value);
  return labels[index] || CATEGORY_LABELS.en[index] || category.en;
}
