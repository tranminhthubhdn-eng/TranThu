import { LANGUAGE_OPTIONS, LANGUAGE_CODES, WEB_TRANSLATIONS, hasFullWebTranslation, detectSupportedLanguage, isRightToLeft, resolveTranslations, localizedApiError, formatPluralMessage, BATCH_1_PLURAL_FORMS } from './i18n.js';
import { CATEGORIES, categoryLabel, canonicalCategoryForType } from './categories.js';

const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];
function detectLanguage() { return detectSupportedLanguage([...(navigator.languages || []), navigator.language || 'en']); }
const savedLanguage = localStorage.getItem('gh_language');
const state = { user: null, tab: 'login', language: LANGUAGE_CODES.has(savedLanguage) ? savedLanguage : detectLanguage(), listings: [], nearby:null, autoTranslate:false };
const translations = WEB_TRANSLATIONS;
const activeTranslations = () => resolveTranslations(translations, state.language);
const t = key => activeTranslations()[key] ?? translations.en[key] ?? key;

// Localize native browser dialogs without changing their control flow or user-provided content.
// Translation consent asks whether to 'Cho phép gửi nội dung này' to the external provider.
const DIALOG_COPY = {
  'Đặt tên cho bộ tìm kiếm này:': {en:'Name this saved search:',de:'Geben Sie dieser gespeicherten Suche einen Namen:',fr:'Nommez cette recherche enregistrée :',es:'Pon un nombre a esta búsqueda guardada:',pt:'Dê um nome a esta pesquisa guardada:',ja:'保存する検索に名前を付けてください:',ko:'저장된 검색의 이름을 입력하세요:',zh:'为此已保存的搜索命名：'},
  'Chọn số để áp dụng:\
': {en:'Enter a number to apply:',de:'Geben Sie zur Anwendung eine Nummer ein:',fr:'Saisissez un numéro pour appliquer :',es:'Introduce un número para aplicar:',pt:'Digite um número para aplicar:',ja:'適用する番号を入力してください:',ko:'적용할 번호를 입력하세요:',zh:'输入要应用的编号：'},
  'Bạn chưa có thông báo nào.': {en:'You have no notifications.',de:'Sie haben keine Benachrichtigungen.',fr:'Vous n’avez aucune notification.',es:'No tienes notificaciones.',pt:'Você não tem notificações.',ja:'通知はありません。',ko:'알림이 없습니다.',zh:'您没有通知。'},
  'Bạn chưa có cuộc trò chuyện nào.': {en:'You have no conversations yet.',de:'Sie haben noch keine Unterhaltungen.',fr:'Vous n’avez encore aucune conversation.',es:'Aún no tienes conversaciones.',pt:'Você ainda não tem conversas.',ja:'まだ会話はありません。',ko:'아직 대화가 없습니다.',zh:'您还没有对话。'},
  'Đã gửi tin nhắn.': {en:'Message sent.',de:'Nachricht gesendet.',fr:'Message envoyé.',es:'Mensaje enviado.',pt:'Mensagem enviada.',ja:'メッセージを送信しました。',ko:'메시지를 보냈습니다.',zh:'消息已发送。'},
  'Thông báo này không gắn với cuộc trò chuyện.': {en:'This notification is not linked to a conversation.',de:'Diese Benachrichtigung ist keinem Gespräch zugeordnet.',fr:'Cette notification n’est liée à aucune conversation.',es:'Esta notificación no está vinculada a una conversación.',pt:'Esta notificação não está associada a uma conversa.',ja:'この通知は会話に関連付けられていません。',ko:'이 알림은 대화와 연결되어 있지 않습니다.',zh:'此通知未关联任何对话。'},
  'Chặn người này? Cuộc trò chuyện sẽ đóng và không thể tiếp tục nhắn tin.': {en:'Block this person? The conversation will close and messaging will stop.',de:'Diese Person blockieren? Das Gespräch wird geschlossen und Nachrichten sind nicht mehr möglich.',fr:'Bloquer cette personne ? La conversation sera fermée et la messagerie désactivée.',es:'¿Bloquear a esta persona? La conversación se cerrará y no podrás enviar más mensajes.',pt:'Bloquear esta pessoa? A conversa será encerrada e não será possível continuar enviando mensagens.',ja:'この相手をブロックしますか？会話が終了し、メッセージを送れなくなります。',ko:'이 사용자를 차단할까요? 대화가 종료되고 메시지를 보낼 수 없게 됩니다.',zh:'要屏蔽此用户吗？对话将关闭，无法继续发送消息。'},
  'Chấm điểm từ 1 đến 5 sao:': {en:'Rate from 1 to 5 stars:',de:'Bewertung von 1 bis 5 Sternen:',fr:'Attribuez une note de 1 à 5 étoiles :',es:'Califica de 1 a 5 estrellas:',pt:'Avalie de 1 a 5 estrelas:',ja:'1〜5つ星で評価してください:',ko:'별점 1~5점을 입력하세요:',zh:'请给出1至5星评分：'},
  'Nhận xét (để trống nếu không muốn viết):': {en:'Review (leave blank if you prefer not to write one):',de:'Bewertung (leer lassen, wenn Sie nichts schreiben möchten):',fr:'Avis (laissez vide si vous ne souhaitez rien écrire) :',es:'Reseña (déjalo en blanco si no quieres escribir):',pt:'Avaliação (deixe em branco se não quiser escrever):',ja:'コメント（書かない場合は空欄）:',ko:'후기(작성하지 않으려면 비워 두세요):',zh:'评价（不想填写可留空）：'},
  'Bạn muốn yêu cầu xóa tài khoản? Tài khoản chưa bị xóa ngay; bạn có 30 ngày để hủy.': {en:'Request account deletion? Your account will not be deleted immediately; you have 30 days to cancel.',de:'Kontolöschung beantragen? Ihr Konto wird nicht sofort gelöscht; Sie haben 30 Tage Zeit, den Antrag zurückzunehmen.',fr:'Demander la suppression du compte ? Votre compte ne sera pas supprimé immédiatement ; vous disposez de 30 jours pour annuler.',es:'¿Solicitar la eliminación de la cuenta? No se eliminará de inmediato; tienes 30 días para cancelar.',pt:'Solicitar a exclusão da conta? Ela não será excluída imediatamente; você terá 30 dias para cancelar.',ja:'アカウント削除を申請しますか？すぐには削除されず、30日以内なら取り消せます。',ko:'계정 삭제를 요청할까요? 즉시 삭제되지 않으며 30일 이내에 취소할 수 있습니다.',zh:'要申请删除账户吗？账户不会立即删除，您有30天时间取消。'},
  'Hủy yêu cầu xóa tài khoản và giữ nguyên dữ liệu?': {en:'Cancel the deletion request and keep your data?',de:'Löschantrag zurücknehmen und Ihre Daten behalten?',fr:'Annuler la demande de suppression et conserver vos données ?',es:'¿Cancelar la solicitud de eliminación y conservar tus datos?',pt:'Cancelar o pedido de exclusão e manter seus dados?',ja:'削除申請を取り消してデータを保持しますか？',ko:'삭제 요청을 취소하고 데이터를 유지할까요?',zh:'要取消删除申请并保留数据吗？'},
  'Chưa hết thời gian chờ 30 ngày.': {en:'The 30-day waiting period has not ended.',de:'Die 30-tägige Wartefrist ist noch nicht abgelaufen.',fr:'La période d’attente de 30 jours n’est pas terminée.',es:'Aún no ha terminado el período de espera de 30 días.',pt:'O período de espera de 30 dias ainda não terminou.',ja:'30日間の待機期間はまだ終了していません。',ko:'30일 대기 기간이 아직 끝나지 않았습니다.',zh:'30天等待期尚未结束。'},
  'Bạn chưa có tin thật đã được duyệt. Chỉ tin đã duyệt mới được quảng bá.': {en:'You have no approved real listings. Only approved listings can be promoted.',de:'Sie haben keine freigegebenen echten Anzeigen. Nur freigegebene Anzeigen können beworben werden.',fr:'Vous n’avez aucune annonce réelle approuvée. Seules les annonces approuvées peuvent être mises en avant.',es:'No tienes anuncios reales aprobados. Solo se pueden promocionar anuncios aprobados.',pt:'Você não tem anúncios reais aprovados. Apenas anúncios aprovados podem ser promovidos.',ja:'承認済みの実際の掲載情報がありません。承認済みの掲載情報のみ宣伝できます。',ko:'승인된 실제 매물이 없습니다. 승인된 매물만 홍보할 수 있습니다.',zh:'您没有已批准的真实房源。只有已批准的房源才能推广。'},
  'Bạn chưa có yêu cầu quảng bá nào.': {en:'You have no promotion requests.',de:'Sie haben keine Werbeanfragen.',fr:'Vous n’avez aucune demande de promotion.',es:'No tienes solicitudes de promoción.',pt:'Você não tem solicitações de promoção.',ja:'プロモーション申請はありません。',ko:'홍보 요청이 없습니다.',zh:'您没有推广申请。'},
  'Chỉ xác nhận nếu bạn đã kiểm tra và thực sự nhận được khoản thanh toán ngoài hệ thống. Tiếp tục?': {en:'Confirm only if you checked and actually received the off-platform payment. Continue?',de:'Bestätigen Sie nur, wenn Sie die Zahlung außerhalb der Plattform geprüft und tatsächlich erhalten haben. Fortfahren?',fr:'Confirmez uniquement si vous avez vérifié et réellement reçu le paiement hors plateforme. Continuer ?',es:'Confirma solo si has comprobado y recibido realmente el pago fuera de la plataforma. ¿Continuar?',pt:'Confirme apenas se verificou e realmente recebeu o pagamento fora da plataforma. Continuar?',ja:'プラットフォーム外での支払いを確認し、実際に受領した場合のみ確定してください。続行しますか？',ko:'플랫폼 외부 결제를 확인하고 실제로 받은 경우에만 확인하세요. 계속할까요?',zh:'仅在核实并确实收到平台外付款后确认。继续吗？'}
};
// Browser dialog copy for the newly completed Italian, Dutch, Russian, Turkish and Indonesian locales.
const DIALOG_COPY_EXTRA = [
 ['Đặt tên cho bộ tìm kiếm này:', {it:'Dai un nome a questa ricerca salvata:',nl:'Geef deze opgeslagen zoekopdracht een naam:',ru:'Назовите этот сохранённый поиск:',tr:'Bu kayıtlı aramaya bir ad verin:',id:'Beri nama untuk pencarian tersimpan ini:'}],
 ['Chọn số để áp dụng:', {it:'Inserisci il numero da applicare:',nl:'Voer het toe te passen nummer in:',ru:'Введите номер для применения:',tr:'Uygulamak için bir numara girin:',id:'Masukkan nomor yang akan diterapkan:'}],
 ['Bạn chưa có thông báo nào.', {it:'Non hai notifiche.',nl:'Je hebt geen meldingen.',ru:'У вас нет уведомлений.',tr:'Hiç bildiriminiz yok.',id:'Anda belum memiliki notifikasi.'}],
 ['Bạn chưa có cuộc trò chuyện nào.', {it:'Non hai ancora conversazioni.',nl:'Je hebt nog geen gesprekken.',ru:'У вас пока нет бесед.',tr:'Henüz hiç sohbetiniz yok.',id:'Anda belum memiliki percakapan.'}],
 ['Đã gửi tin nhắn.', {it:'Messaggio inviato.',nl:'Bericht verzonden.',ru:'Сообщение отправлено.',tr:'Mesaj gönderildi.',id:'Pesan terkirim.'}],
 ['Thông báo này không gắn với cuộc trò chuyện.', {it:'Questa notifica non è collegata a una conversazione.',nl:'Deze melding is niet gekoppeld aan een gesprek.',ru:'Это уведомление не связано с беседой.',tr:'Bu bildirim bir sohbetle bağlantılı değil.',id:'Notifikasi ini tidak terkait dengan percakapan.'}],
 ['Chặn người này? Cuộc trò chuyện sẽ đóng và không thể tiếp tục nhắn tin.', {it:'Bloccare questa persona? La conversazione verrà chiusa e non potrai più inviare messaggi.',nl:'Deze persoon blokkeren? Het gesprek wordt gesloten en berichten sturen is niet meer mogelijk.',ru:'Заблокировать этого человека? Беседа будет закрыта, и вы больше не сможете отправлять сообщения.',tr:'Bu kişi engellensin mi? Sohbet kapanacak ve mesaj gönderilemeyecek.',id:'Blokir orang ini? Percakapan akan ditutup dan Anda tidak dapat mengirim pesan lagi.'}],
 ['Chấm điểm từ 1 đến 5 sao:', {it:'Valuta da 1 a 5 stelle:',nl:'Geef een beoordeling van 1 tot 5 sterren:',ru:'Оцените от 1 до 5 звёзд:',tr:'1 ile 5 yıldız arasında puan verin:',id:'Beri nilai dari 1 sampai 5 bintang:'}],
 ['Nhận xét (để trống nếu không muốn viết):', {it:'Recensione (lascia vuoto se non vuoi scrivere):',nl:'Beoordeling (laat leeg als je niets wilt schrijven):',ru:'Отзыв (оставьте пустым, если не хотите писать):',tr:'Yorum (yazmak istemiyorsanız boş bırakın):',id:'Ulasan (kosongkan jika tidak ingin menulis):'}],
 ['Bạn muốn yêu cầu xóa tài khoản? Tài khoản chưa bị xóa ngay; bạn có 30 ngày để hủy.', {it:'Vuoi richiedere l’eliminazione dell’account? Non verrà eliminato subito; hai 30 giorni per annullare.',nl:'Wil je accountverwijdering aanvragen? Je account wordt niet direct verwijderd; je hebt 30 dagen om te annuleren.',ru:'Запросить удаление аккаунта? Он не будет удалён сразу; у вас есть 30 дней, чтобы отменить запрос.',tr:'Hesabın silinmesini istiyor musunuz? Hesap hemen silinmez; iptal etmek için 30 gününüz vardır.',id:'Ajukan penghapusan akun? Akun tidak langsung dihapus; Anda memiliki 30 hari untuk membatalkannya.'}],
 ['Hủy yêu cầu xóa tài khoản và giữ nguyên dữ liệu?', {it:'Annullare la richiesta di eliminazione e conservare i dati?',nl:'Het verwijderingsverzoek annuleren en je gegevens behouden?',ru:'Отменить запрос на удаление аккаунта и сохранить данные?',tr:'Silme talebini iptal edip verileri korumak istiyor musunuz?',id:'Batalkan permintaan penghapusan dan simpan data Anda?'}],
 ['Chưa hết thời gian chờ 30 ngày.', {it:'Il periodo di attesa di 30 giorni non è ancora terminato.',nl:'De wachttijd van 30 dagen is nog niet voorbij.',ru:'30-дневный период ожидания ещё не завершён.',tr:'30 günlük bekleme süresi henüz dolmadı.',id:'Masa tunggu 30 hari belum berakhir.'}],
 ['Bạn chưa có tin thật đã được duyệt. Chỉ tin đã duyệt mới được quảng bá.', {it:'Non hai annunci reali approvati. Solo gli annunci approvati possono essere promossi.',nl:'Je hebt geen goedgekeurde echte advertenties. Alleen goedgekeurde advertenties kunnen worden gepromoot.',ru:'У вас нет одобренных реальных объявлений. Продвигать можно только одобренные объявления.',tr:'Onaylanmış gerçek ilanınız yok. Yalnızca onaylanan ilanlar tanıtılabilir.',id:'Belum ada listing nyata yang disetujui. Hanya listing yang disetujui yang dapat dipromosikan.'}],
 ['Bạn chưa có yêu cầu quảng bá nào.', {it:'Non hai richieste di promozione.',nl:'Je hebt geen promotieverzoeken.',ru:'У вас нет запросов на продвижение.',tr:'Tanıtım talebiniz yok.',id:'Anda belum memiliki permintaan promosi.'}],
 ['Chỉ xác nhận nếu bạn đã kiểm tra và thực sự nhận được khoản thanh toán ngoài hệ thống. Tiếp tục?', {it:'Conferma solo se hai verificato e ricevuto davvero il pagamento esterno alla piattaforma. Continuare?',nl:'Bevestig alleen als je de betaling buiten het platform hebt gecontroleerd en echt ontvangen. Doorgaan?',ru:'Подтверждайте, только если вы проверили и действительно получили оплату вне платформы. Продолжить?',tr:'Yalnızca platform dışı ödemeyi kontrol edip gerçekten aldıysanız onaylayın. Devam edilsin mi?',id:'Konfirmasi hanya jika Anda telah memeriksa dan benar-benar menerima pembayaran di luar platform. Lanjutkan?'}]
];
for (const [source, translations] of DIALOG_COPY_EXTRA) if (DIALOG_COPY[source]) Object.assign(DIALOG_COPY[source], translations);

// Additional browser-dialog translations for the newly completed Polish and Ukrainian locales.
const DIALOG_COPY_PL_UK = [
  ['Đặt tên cho bộ tìm kiếm này:', 'Nazwij tę zapisaną wyszukiwarkę:', 'Назвіть цей збережений пошук:'],
  ['Bạn chưa có thông báo nào.', 'Nie masz żadnych powiadomień.', 'У вас немає сповіщень.'],
  ['Bạn chưa có cuộc trò chuyện nào.', 'Nie masz jeszcze żadnych rozmów.', 'У вас ще немає розмов.'],
  ['Đã gửi tin nhắn.', 'Wiadomość została wysłana.', 'Повідомлення надіслано.'],
  ['Thông báo này không gắn với cuộc trò chuyện.', 'To powiadomienie nie jest powiązane z rozmową.', 'Це сповіщення не пов’язане з розмовою.'],
  ['Chặn người này? Cuộc trò chuyện sẽ đóng và không thể tiếp tục nhắn tin.', 'Zablokować tę osobę? Rozmowa zostanie zamknięta i nie będzie można dalej wysyłać wiadomości.', 'Заблокувати цю людину? Розмову буде закрито, і ви більше не зможете надсилати повідомлення.'],
  ['Chấm điểm từ 1 đến 5 sao:', 'Oceń w skali od 1 do 5 gwiazdek:', 'Оцініть від 1 до 5 зірок:'],
  ['Nhận xét (để trống nếu không muốn viết):', 'Opinia (pozostaw puste, jeśli nie chcesz jej pisać):', 'Відгук (залиште порожнім, якщо не бажаєте писати):'],
  ['Bạn muốn yêu cầu xóa tài khoản? Tài khoản chưa bị xóa ngay; bạn có 30 ngày để hủy.', 'Czy chcesz poprosić o usunięcie konta? Konto nie zostanie usunięte od razu; masz 30 dni na anulowanie.', 'Бажаєте подати запит на видалення облікового запису? Його не буде видалено негайно; у вас є 30 днів, щоб скасувати запит.'],
  ['Hủy yêu cầu xóa tài khoản và giữ nguyên dữ liệu?', 'Anulować prośbę o usunięcie konta i zachować dane?', 'Скасувати запит на видалення облікового запису та зберегти дані?'],
  ['Chưa hết thời gian chờ 30 ngày.', 'Nie upłynął jeszcze 30-dniowy okres oczekiwania.', '30-денний період очікування ще не завершився.'],
  ['Bạn chưa có tin thật đã được duyệt. Chỉ tin đã duyệt mới được quảng bá.', 'Nie masz zatwierdzonych prawdziwych ofert. Promować można wyłącznie zatwierdzone oferty.', 'У вас немає схвалених реальних оголошень. Рекламувати можна лише схвалені оголошення.'],
  ['Bạn chưa có yêu cầu quảng bá nào.', 'Nie masz żadnych próśb o promocję.', 'У вас немає запитів на просування.'],
  ['Chỉ xác nhận nếu bạn đã kiểm tra và thực sự nhận được khoản thanh toán ngoài hệ thống. Tiếp tục?', 'Potwierdź tylko wtedy, gdy sprawdziłeś i rzeczywiście otrzymałeś płatność poza platformą. Kontynuować?', 'Підтверджуйте лише якщо ви перевірили та справді отримали оплату поза платформою. Продовжити?']
];
for (const [source, pl, uk] of DIALOG_COPY_PL_UK) if (DIALOG_COPY[source]) Object.assign(DIALOG_COPY[source], {pl: pl, uk: uk});

// Bengali browser-dialog translations complete the existing 21-language Web interface; Batch 1 adds five more locales.
const DIALOG_COPY_BN = [
  ['Đặt tên cho bộ tìm kiếm này:', 'এই সংরক্ষিত অনুসন্ধানের একটি নাম দিন:'],
  ['Chọn số để áp dụng:', 'প্রয়োগ করার জন্য একটি নম্বর লিখুন:'],
  ['Bạn chưa có thông báo nào.', 'আপনার কোনো বিজ্ঞপ্তি নেই।'],
  ['Bạn chưa có cuộc trò chuyện nào.', 'আপনার এখনো কোনো কথোপকথন নেই।'],
  ['Đã gửi tin nhắn.', 'বার্তা পাঠানো হয়েছে।'],
  ['Thông báo này không gắn với cuộc trò chuyện.', 'এই বিজ্ঞপ্তিটি কোনো কথোপকথনের সঙ্গে যুক্ত নয়।'],
  ['Chặn người này? Cuộc trò chuyện sẽ đóng và không thể tiếp tục nhắn tin.', 'এই ব্যক্তিকে ব্লক করবেন? কথোপকথন বন্ধ হবে এবং আর বার্তা পাঠানো যাবে না।'],
  ['Chấm điểm từ 1 đến 5 sao:', '১ থেকে ৫ তারকার মধ্যে রেটিং দিন:'],
  ['Nhận xét (để trống nếu không muốn viết):', 'মন্তব্য (লিখতে না চাইলে ফাঁকা রাখুন):'],
  ['Bạn muốn yêu cầu xóa tài khoản? Tài khoản chưa bị xóa ngay; bạn có 30 ngày để hủy.', 'আপনি কি অ্যাকাউন্ট মুছে ফেলার অনুরোধ করতে চান? অ্যাকাউন্টটি সঙ্গে সঙ্গে মুছে ফেলা হবে না; বাতিল করার জন্য আপনি ৩০ দিন সময় পাবেন।'],
  ['Hủy yêu cầu xóa tài khoản và giữ nguyên dữ liệu?', 'অ্যাকাউন্ট মুছে ফেলার অনুরোধ বাতিল করে আপনার তথ্য সংরক্ষণ করবেন?'],
  ['Chưa hết thời gian chờ 30 ngày.', '৩০ দিনের অপেক্ষার সময় এখনো শেষ হয়নি।'],
  ['Bạn chưa có tin thật đã được duyệt. Chỉ tin đã duyệt mới được quảng bá.', 'আপনার কোনো অনুমোদিত প্রকৃত বিজ্ঞাপন নেই। শুধু অনুমোদিত বিজ্ঞাপনই প্রচার করা যাবে।'],
  ['Bạn chưa có yêu cầu quảng bá nào.', 'আপনার কোনো প্রচারের অনুরোধ নেই।'],
  ['Chỉ xác nhận nếu bạn đã kiểm tra và thực sự nhận được khoản thanh toán ngoài hệ thống. Tiếp tục?', 'শুধু তখনই নিশ্চিত করুন, যখন আপনি যাচাই করে প্ল্যাটফর্মের বাইরে অর্থপ্রদান সত্যিই পেয়েছেন। চালিয়ে যাবেন?']
];
for (const [source, bn] of DIALOG_COPY_BN) if (DIALOG_COPY[source]) DIALOG_COPY[source].bn = bn;
const UI_MESSAGE_KEYS = {
  'Gợi ý được xếp hạng theo từ khóa và tiêu chí bạn chọn; chưa phải mô hình AI ngữ nghĩa.':'recommendationNotice',
  'Vui lòng đăng nhập để lưu tìm kiếm.':'loginToSaveSearch',
  'Đã lưu bộ tìm kiếm.':'searchSaved',
  'Vui lòng đăng nhập để xem tìm kiếm đã lưu.':'loginToViewSearches',
  'Bạn chưa lưu bộ tìm kiếm nào.':'noSavedSearches',
  'Đăng nhập để dịch nội dung.':'loginRequired',
  'Nội dung gốc':'originalContent',
  'Bản dịch':'translatedContent',
  'Đang tự dịch…':'translating',
  'Đã tự dịch':'autoTranslated',
  'Dịch tự động tạm thời lỗi':'translationTemporarilyFailed',
  'Xóa ảnh này khỏi tin đăng?':'deleteImageConfirm',
  'Vị trí trên bản đồ':'mapLocation',
  'Bản đồ vị trí bất động sản':'mapLocationTitle',
  'Mở bản đồ và chỉ đường':'openMapDirections',
  'Ngày nhận phòng (YYYY-MM-DD):':'bookingCheckInPlaceholder',
  'Ngày trả phòng (YYYY-MM-DD):':'bookingCheckOutPlaceholder',
  'Số khách:':'guestCountPlaceholder',
  'Khoảng ngày bạn chọn có thể đã kín. Vui lòng chọn khoảng khác.':'bookingUnavailable',
  'Không tìm thấy địa chỉ. Hãy chọn ghim thủ công.':'addressNotFound',
  'Đã tìm thấy vị trí. Hãy kiểm tra ghim trên bản đồ.':'addressFoundCheckMap',
  'Đã lấy vị trí hiện tại. Kiểm tra vị trí trước khi đăng tin.':'locationSuccessPin',
  'Đã lưu hồ sơ quốc gia.':'searchSaved'
};
function localizeDialog(message) {
  if (typeof message !== 'string' || state.language === 'vi') return message;
  const uiKey = UI_MESSAGE_KEYS[message];
  if (uiKey) return t(uiKey);
  const exact = DIALOG_COPY[message];
  if (exact) return exact[state.language] || exact.en || message;
  for (const [source, translations] of Object.entries(DIALOG_COPY)) {
    if (message.startsWith(source) && source.length > 18) return (translations[state.language] || translations.en || source) + message.slice(source.length);
  }
  return message;
}
const prompt = (message, defaultValue) => window.prompt(localizeDialog(message), defaultValue);
const alert = message => window.alert(localizeDialog(message));
const confirm = message => window.confirm(localizeDialog(message));

function setNotice(message, isError = false) { const box = $('#notice'); box.textContent = localizeDialog(message); box.hidden = !message; box.style.background = isError ? '#fff1ee' : ''; box.style.color = isError ? '#9a3e2e' : ''; }
async function api(url, options = {}) {
  const response = await fetch(url, { credentials:'same-origin', ...options, headers:{ ...(options.body ? {'Content-Type':'application/json'} : {}), ...(options.headers || {}) } });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(localizedApiError(response.status, state.language));
  return data;
}
async function translateAutomatically(text, sourceLanguage='auto', context='private') {
  if(!state.user||!state.autoTranslate)return null;
  const result=await api('/api/translate/automatic',{method:'POST',body:JSON.stringify({text,sourceLanguage,context})});
  return result.translatedText;
}
async function toggleAutomaticTranslation(button) {
  if(!state.user)return;
  const enabling=!state.autoTranslate;
  if(enabling&&!confirm(t('autoTranslateConsent')))return;
  try{const result=await api('/api/my/preferences',{method:'PUT',body:JSON.stringify({preferredLanguage:state.language,autoTranslate:enabling,translationExternalConsent:enabling})});state.autoTranslate=enabling&&result.automaticTranslationAvailable;button.textContent=state.autoTranslate?t('disableAutoTranslate'):t('enableAutoTranslate');if(enabling&&!result.providerConfigured)alert(t('autoTranslateUnavailable'));else if(enabling&&!result.automaticTranslationAvailable)alert(t('translationProviderRequired'));}catch(error){alert(error.message);}
}
async function loadMyPreferences(){try{const result=await api('/api/my/preferences');state.autoTranslate=Boolean(result.preferences.autoTranslate&&result.preferences.translationExternalConsent);}catch{state.autoTranslate=false;}}
async function loadRecommendations(){try{const params=new URLSearchParams();const q=$('#searchInput').value.trim(),country=$('#countryFilter').value.trim().toUpperCase(),type=$('#typeFilter').value,deal=$('#dealFilter').value,max=$('#maxPriceFilter').value,currency=$('#currencyFilter').value.trim().toUpperCase();if(q)params.set('q',q);if(country)params.set('country',country);if(type)params.set('type',type);if(deal)params.set('deal',deal);if(max)params.set('maxPrice',max);if(currency)params.set('currency',currency);const result=await api(`/api/recommendations?${params}`);state.listings=result.recommendations;renderListings(sortedListings(result.recommendations));setNotice(t('recommendationNotice'));}catch(error){setNotice(error.message,true);}}
async function translateContent(text, sourceLanguage='auto') {
  if(!state.user) throw new Error(t('loginRequired'));
  if(!confirm(t('translationConsent'))) return null;
  const result=await api('/api/translate',{method:'POST',body:JSON.stringify({text,sourceLanguage,targetLanguage:state.language,consentToExternalProcessing:true})});
  return result.translatedText;
}
function escapeText(value) { return String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch])); }
function typeLabel(type) { return categoryLabel(type, activeTranslations(), state.language); }
function renderCategoryGrid() {
  const root = $('#categoryGrid');
  if (!root) return;
  root.replaceChildren(...CATEGORIES.map(category => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'category-tile';
    button.dataset.category = category.value;
    button.setAttribute('aria-label', categoryLabel(category.value, activeTranslations(), state.language));
    const image = document.createElement('img');
    image.src = category.image;
    image.alt = '';
    image.loading = 'lazy';
    image.decoding = 'async';
    const label = document.createElement('span');
    label.textContent = categoryLabel(category.value, activeTranslations(), state.language);
    button.append(image, label);
    button.addEventListener('click', () => {
      $('#typeFilter').value = category.value;
      loadListings();
      $('#resultsSection').scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    return button;
  }));
}

function populateCategorySelects() {
  const search = $('#typeFilter');
  if (search) { const selected = search.value; const all = document.createElement('option'); all.value = ''; all.textContent = t('allTypes'); search.replaceChildren(all, ...CATEGORIES.map(category => { const option = document.createElement('option'); option.value = category.value; option.textContent = categoryLabel(category.value, activeTranslations(), state.language); return option; })); search.value = CATEGORIES.some(category => category.value === selected) ? selected : ''; }
  const post = $('#listingForm [name="type"]');
  if (post) { const selected = post.value || 'room'; post.replaceChildren(...CATEGORIES.map(category => { const option = document.createElement('option'); option.value = category.value; option.textContent = categoryLabel(category.value, activeTranslations(), state.language); return option; })); post.value = CATEGORIES.some(category => category.value === selected) ? selected : 'room'; }
}
function dealLabel(deal) { const key=({sale:'dealSale',long_rent:'dealLong',short_rent:'dealShort',weekly:'dealWeekly',monthly:'dealMonthly'})[deal]; return key ? t(key) : deal; }
function money(price,currency) { try { return new Intl.NumberFormat(state.language,{maximumFractionDigits:0}).format(price) + ' ' + currency; } catch { return `${price} ${currency}`; } }
function card(listing) {
  const article = document.createElement('article'); article.className = 'listing-card';
  const art = document.createElement('div'); art.className = `listing-art type-${listing.type}`;
  const symbol = document.createElement('span'); symbol.className = 'art-symbol'; symbol.textContent = ({land:'⌂',room:'▤',apartment:'▥',villa:'⌂',house:'⌂',hotel:'▦'})[listing.type] || '⌂'; art.append(symbol);
  if (Array.isArray(listing.images) && listing.images[0]) { const photo=document.createElement('img'); photo.src=listing.images[0]; photo.alt=listing.title; photo.loading='lazy'; photo.className='listing-photo'; art.replaceChildren(photo); }
  if (listing.isDemo) { const badge = document.createElement('span'); badge.className='demo-badge'; badge.textContent=t('demo'); art.append(badge); } else if (listing.featured) { const badge=document.createElement('span'); badge.className='demo-badge featured-badge'; badge.textContent=t('featured'); art.append(badge); }
  const body = document.createElement('div'); body.className='listing-body';
  const meta = document.createElement('div'); meta.className='listing-meta'; meta.innerHTML=`<span>${escapeText(typeLabel(listing.type))}</span><span>${escapeText(dealLabel(listing.deal))}</span>`;
  const title = document.createElement('h3'); title.textContent=listing.title;
  if(listing.ownershipVerificationStatus==='verified'||listing.agentAuthorizationStatus==='verified'){const verified=document.createElement('p');verified.className='listing-verification';verified.textContent=[listing.ownershipVerificationStatus==='verified'?`✓ ${t('ownershipVerified')}`:'',listing.agentAuthorizationStatus==='verified'?`✓ ${t('agentVerified')}`:''].filter(Boolean).join(' · ');body.append(verified);}
  const location = document.createElement('p'); location.className='listing-location'; location.textContent=[listing.city,listing.area,listing.countryName,Number.isFinite(listing.distanceKm)?`${listing.distanceKm} km`:null].filter(Boolean).join(' · ');
  const desc = document.createElement('p'); desc.className='listing-description'; desc.textContent=listing.description;
  const bottom = document.createElement('div'); bottom.className='listing-bottom';
  const price = document.createElement('span'); price.className='price'; price.textContent=money(listing.price,listing.currency);
  const actions = document.createElement('div'); actions.className='card-actions';
  const view = document.createElement('button'); view.className='view-link'; view.type='button'; view.textContent=`${t('view')} →`; view.addEventListener('click',()=>showDetail(listing));
  actions.append(view);
  if (state.user && !listing.isDemo) { const fav=document.createElement('button'); fav.className='favorite-button'; fav.type='button'; fav.textContent='♡'; fav.setAttribute('aria-label',t('favoriteAria')); fav.addEventListener('click',async()=>{try{const removing=fav.classList.contains('is-favorite');await api(`/api/listings/${listing.id}/favorite`,{method:removing?'DELETE':'POST'});fav.textContent=removing?'♡':'♥';fav.classList.toggle('is-favorite',!removing);fav.setAttribute('aria-label',removing?t('favorite'):t('unfavorite'));}catch(e){setNotice(e.message,true);}}); actions.append(fav); }
  bottom.append(price,actions); body.append(meta,title,location,desc,bottom); article.append(art,body); return article;
}
function renderListings(items) {
  const grid=$('#listingGrid'); grid.replaceChildren(); items.forEach(item=>grid.append(card(item)));
  $('#emptyState').hidden=items.length>0;
  $('#resultSummary').textContent=items.length ? t('searchCount')(items.length) : t('noListings');
}
function sortedListings(items) { const mode=$('#sortFilter')?.value||'newest'; const copy=[...items]; copy.sort((a,b)=>Number(Boolean(b.featured))-Number(Boolean(a.featured)) || (mode==='priceAsc'?(String(a.currency).localeCompare(String(b.currency))||a.price-b.price):mode==='priceDesc'?(String(a.currency).localeCompare(String(b.currency))||b.price-a.price):String(b.createdAt||'').localeCompare(String(a.createdAt||'')))); return copy; }
async function saveCurrentSearch() { if(!state.user){setNotice(t('loginToSaveSearch'),true);$('#accountSection').scrollIntoView({behavior:'smooth'});return;} const query={q:$('#searchInput').value.trim(),country:$('#countryFilter').value.trim().toUpperCase(),type:$('#typeFilter').value,deal:$('#dealFilter').value,minPrice:$('#minPriceFilter').value,maxPrice:$('#maxPriceFilter').value,currency:$('#currencyFilter').value.trim().toUpperCase()}; const name=prompt('Đặt tên cho bộ tìm kiếm này:'); if(!name)return; try{await api('/api/my/saved-searches',{method:'POST',body:JSON.stringify({name,query})});setNotice(t('searchSaved'));}catch(e){setNotice(e.message,true);} }
async function showSavedSearches() { if(!state.user){setNotice(t('loginToViewSearches'),true);$('#accountSection').scrollIntoView({behavior:'smooth'});return;} try{const data=await api('/api/my/saved-searches');if(!data.searches.length){setNotice(t('noSavedSearches'));return;}const choice=prompt(t('chooseSearchNumber')+'\n'+data.searches.map((x,i)=>`${i+1}. ${x.name}`).join('\n'));const item=data.searches[Number(choice)-1];if(!item)return;const q=item.query||{};$('#searchInput').value=q.q||'';$('#countryFilter').value=q.country||'';$('#typeFilter').value=canonicalCategoryForType(q.type)||'';$('#dealFilter').value=q.deal||'';$('#minPriceFilter').value=q.minPrice||'';$('#maxPriceFilter').value=q.maxPrice||'';$('#currencyFilter').value=q.currency||'';await loadListings();}catch(e){setNotice(e.message,true);} }
async function loadListings() {
  setNotice('');
  const params=new URLSearchParams();
  if(state.nearby){params.set('latitude',String(state.nearby.latitude));params.set('longitude',String(state.nearby.longitude));params.set('radiusKm',String(state.nearby.radiusKm||25));}
  const q=$('#searchInput').value.trim(), country=$('#countryFilter').value.trim().toUpperCase(), type=$('#typeFilter').value, deal=$('#dealFilter').value, min=$('#minPriceFilter').value, max=$('#maxPriceFilter').value, currency=$('#currencyFilter').value.trim().toUpperCase();
  if(q)params.set('q',q); if(country)params.set('country',country); if(type)params.set('type',type); if(deal)params.set('deal',deal); if(min)params.set('minPrice',min); if(max)params.set('maxPrice',max); if(currency)params.set('currency',currency);
  try { const data=await api(`/api/listings?${params}`); state.listings=data.listings; renderListings(sortedListings(data.listings)); }
  catch(error){renderListings([]);setNotice(error.message,true);}
}
async function showDetail(listing) {
  const content=$('#detailContent'); content.replaceChildren();
  const wrap=document.createElement('div'); wrap.className='detail-inner';
  const badge=document.createElement('p'); badge.className='eyebrow'; badge.textContent=listing.isDemo?t('demo'):typeLabel(listing.type).toUpperCase();
  const title=document.createElement('h2'); title.textContent=listing.title;
  const loc=document.createElement('p'); loc.textContent=[listing.city,listing.area,listing.countryName].filter(Boolean).join(' · ');
  const price=document.createElement('div'); price.className='detail-price'; price.textContent=money(listing.price,listing.currency);
  const originalLabel=document.createElement('strong'); originalLabel.textContent=t('originalContent');
  const description=document.createElement('p'); description.textContent=listing.description;
  const originalBlock=document.createElement('section'); originalBlock.className='listing-original-content'; originalBlock.append(title,originalLabel,description);
  const translatedBlock=document.createElement('section'); translatedBlock.className='listing-translated-content'; translatedBlock.hidden=true; translatedBlock.setAttribute('aria-live','polite');
  const translatedLabel=document.createElement('strong'); translatedLabel.textContent=t('translatedContent');
  const translatedTitle=document.createElement('h3');
  const translatedDescription=document.createElement('p');
  translatedBlock.append(translatedLabel,translatedTitle,translatedDescription);
  const info=document.createElement('p'); info.textContent=`${typeLabel(listing.type)} · ${dealLabel(listing.deal)} · ${listing.bedrooms||0} ${t('bedrooms').toLowerCase()} · ${listing.areaSqm||0} m² · ${t('originalLanguage')}: ${listing.originalLanguage}`;
  const translateButton=document.createElement('button'); translateButton.type='button'; translateButton.className='button button-outline'; translateButton.textContent=t('translateContent'); translateButton.addEventListener('click',async()=>{try{translateButton.disabled=true;const translated=await translateContent(`${listing.title}\n\n${listing.description}`,listing.originalLanguage||'auto');if(translated!==null){const parts=translated.split(/\n\n/);translatedTitle.textContent=parts[0]||listing.title;translatedDescription.textContent=parts.slice(1).join('\n\n')||translated;translatedBlock.hidden=false;translateButton.textContent='✓ '+t('translateContent');}}catch(error){alert(error.message);}finally{translateButton.disabled=false;}});
  wrap.append(badge,loc,price,originalBlock,translatedBlock); if(state.user) wrap.append(translateButton); wrap.append(info);
  if(state.user&&state.autoTranslate&&listing.originalLanguage!==state.language){translateButton.disabled=true;translateButton.textContent=t('translating');translateAutomatically(`${listing.title}\n\n${listing.description}`,listing.originalLanguage||'auto','listing').then(translated=>{if(!translated)return;const parts=translated.split(/\n\n/);translatedTitle.textContent=parts[0]||listing.title;translatedDescription.textContent=parts.slice(1).join('\n\n')||translated;translatedBlock.hidden=false;translateButton.textContent='✓ '+t('autoTranslated');}).catch(()=>{translateButton.textContent=t('translationTemporarilyFailed');}).finally(()=>{translateButton.disabled=false;});}
  if(Array.isArray(listing.images)&&listing.images.length){const gallery=document.createElement('div');gallery.className='detail-gallery';listing.images.forEach((src,index)=>{const item=document.createElement('div');item.className='detail-image-item';const image=document.createElement('img');image.src=src;image.alt=listing.title;image.loading='lazy';item.append(image);if(state.user?.id===listing.ownerUserId){const remove=document.createElement('button');remove.type='button';remove.className='button button-quiet';remove.textContent=t('deleteImage');remove.addEventListener('click',async()=>{if(!confirm(t('deleteImageConfirm')))return;try{const result=await api(`/api/my/listings/${listing.id}/images/${index}`,{method:'DELETE'});listing.images=result.images;showDetail(listing);}catch(error){alert(error.message);}});const replace=document.createElement('button');replace.type='button';replace.className='button button-quiet';replace.textContent=t('replaceImage');replace.addEventListener('click',()=>{const picker=document.createElement('input');picker.type='file';picker.accept='image/jpeg,image/png,image/webp';picker.onchange=async()=>{const file=picker.files?.[0];if(!file)return;if(file.size>5*1024*1024)return alert(t('imageTooLarge'));try{const response=await fetch(`/api/my/listings/${listing.id}/images/${index}`,{method:'PUT',credentials:'same-origin',headers:{'Content-Type':file.type},body:file});const result=await response.json();if(!response.ok)throw new Error(result.error||'Không thay được ảnh.');listing.images=result.images;showDetail(listing);}catch(error){alert(error.message);}};picker.click();});item.append(remove,replace);}gallery.append(item);});wrap.append(gallery);}
  if(Number.isFinite(Number(listing.latitude))&&Number.isFinite(Number(listing.longitude))&&listing.latitude!==null&&listing.longitude!==null){const map=document.createElement('section');map.className='listing-map';const heading=document.createElement('strong');heading.textContent=t('mapLocation');const iframe=document.createElement('iframe');const lat=Number(listing.latitude),lon=Number(listing.longitude);const delta=0.012;iframe.src=`https://www.openstreetmap.org/export/embed.html?bbox=${lon-delta}%2C${lat-delta}%2C${lon+delta}%2C${lat+delta}&layer=mapnik&marker=${lat}%2C${lon}`;iframe.title=t('mapLocationTitle');iframe.loading='lazy';iframe.referrerPolicy='no-referrer';iframe.className='listing-map-frame';const link=document.createElement('a');link.href=`https://www.openstreetmap.org/?mlat=${encodeURIComponent(lat)}&mlon=${encodeURIComponent(lon)}#map=17/${encodeURIComponent(lat)}/${encodeURIComponent(lon)}`;link.target='_blank';link.rel='noopener noreferrer';link.textContent=t('openMapDirections');map.append(heading,iframe,link);wrap.append(map);}
  if(!listing.isDemo && listing.ownerUserId){
    try{const reputation=await api(`/api/users/${listing.ownerUserId}/reviews`);const section=document.createElement('section');section.className='admin-item';const heading=document.createElement('strong');heading.textContent=`${t('sellerReputation')}: ${reputation.averageRating===null?t('noReviews'):`${reputation.averageRating}/5`} · ${formatPluralMessage(state.language, BATCH_1_PLURAL_FORMS[state.language]?.web?.approvedReviewsCount || t('approvedReviewsCount'), reputation.reviewCount)}`;section.append(heading);for(const review of reputation.reviews.slice(0,5)){const item=document.createElement('p');item.textContent=`${review.reviewerName} · ${review.rating}/5 · ${review.comment||t('noReviewComment')} · ${review.createdAt}`;section.append(item);if(state.user?.id===listing.ownerUserId){const reportButton=document.createElement('button');reportButton.type='button';reportButton.className='button button-quiet';reportButton.textContent=t('report');reportButton.addEventListener('click',async()=>{const reason=prompt(t('reportReason'));if(!reason)return;const details=prompt(t('reportDetails'))||'';try{const result=await api(`/api/my/reviews/${review.id}/report`,{method:'POST',body:JSON.stringify({reason,details})});alert(result.message);}catch(error){alert(error.message);}});section.append(reportButton);}}wrap.append(section);}catch{}
  }
  if(!listing.isDemo){ const actions=document.createElement('div'); actions.className='detail-actions'; const report=document.createElement('button'); report.className='button button-outline'; report.textContent=t('report'); report.addEventListener('click',()=>reportListing(listing.id)); actions.append(report); if(state.user&&['short_rent','weekly','monthly'].includes(listing.deal)){const book=document.createElement('button');book.className='button button-primary';book.textContent=t('bookingRequestButton');book.addEventListener('click',async()=>{const startDate=prompt(t('bookingCheckInPlaceholder'));if(!startDate)return;const endDate=prompt(t('bookingCheckOutPlaceholder'));if(!endDate)return;const guestCount=Number(prompt(t('guestCountPlaceholder'), '1')||1);const idempotencyKey=crypto.randomUUID().replaceAll('-','');try{const result=await api('/api/my/bookings',{method:'POST',body:JSON.stringify({listingId:listing.id,startDate,endDate,guestCount,idempotencyKey})});if(!confirm(t('bookingCreatedNotice').replace('{id}',result.bookingId).replace('{minutes}',result.holdMinutes||30)+'\n'+t('payOnline')+'?'))return;const payment=await api('/api/my/payment-intents',{method:'POST',body:JSON.stringify({bookingId:result.bookingId})});location.href=payment.checkoutUrl;}catch(error){alert(error.message);}});actions.append(book);}wrap.append(actions); }
  else { const warning=document.createElement('p'); warning.textContent=t('demoNotice'); wrap.append(warning); }
  content.append(wrap); if(!$('#detailDialog').open) $('#detailDialog').showModal();
}
async function startConversation(listingId){if(!state.user){setNotice(t('loginRequired'),true);$('#detailDialog').close();$('#accountSection').scrollIntoView({behavior:'smooth'});return;}const message=prompt(t('firstMessage'));if(message===null)return;try{const result=await api(`/api/listings/${listingId}/conversations`,{method:'POST',body:JSON.stringify({message})});alert(result.message+'\n'+t('inbox')+': '+result.conversationId);$('#detailDialog').close();}catch(e){alert(e.message);}}
async function loadMyFavorites(){try{const data=await api('/api/my/favorites');if(!data.listings.length){alert(t('emptyFavorites'));return;}const chosen=prompt(`${t('favorites')}\n\n`+data.listings.map((item,i)=>`${i+1}. ${item.title} · ${item.city||''} · ${money(item.price,item.currency)}`).join('\n')+'\n\n'+t('back')+' / '+t('view'));const item=data.listings[Number(chosen)-1];if(item)showDetail(item);}catch(e){alert(e.message);}}
async function loadMyNotifications(){try{const data=await api('/api/my/notifications');if(!data.notifications.length){alert(t('emptyNotifications'));return;}const chosen=prompt(`${t('notifications')} · ${t('unread')}: ${data.unreadCount}\n\n`+data.notifications.map((n,i)=>`${i+1}. ${n.readAt?'':'● '}${n.title}\n   ${n.actorName||'StayTrip'} · ${n.listingTitle||''}\n   ${n.body}`).join('\n\n')+'\n\n'+t('chooseSearchNumber'));const item=data.notifications[Number(chosen)-1];if(!item)return;if(item.conversationId){await api(`/api/my/notifications/${item.id}/read`,{method:'POST',body:'{}'});await openConversation(item.conversationId);}else alert('Thông báo này không gắn với cuộc trò chuyện.');}catch(e){alert(e.message);}}
async function loadMyConversations(){try{const data=await api('/api/my/conversations');if(!data.conversations.length){alert(t('emptyInbox'));return;}const selected=prompt(`${t('inbox')} (${t('chooseSearchNumber')})\n`+data.conversations.map((c,i)=>`${i+1}. ${c.listingTitle} · ${c.otherParticipant} · ${c.status}`).join('\n'));const item=data.conversations[Number(selected)-1];if(!item)return;await openConversation(item.id); }catch(e){alert(e.message);}}
async function openConversation(id){try{let data=await api(`/api/my/conversations/${id}/messages`);const transcript=data.messages.map(m=>`${m.isMine?t('youLabel'):m.senderName}: ${m.body}`).join('\n\n');if(transcript&&confirm(t('translationConsent'))){const translated=await translateContent(transcript,'auto');if(translated)alert(t('originalContent')+'\n\n'+transcript+'\n\n'+t('translatedContent')+'\n\n'+translated);}const action=prompt(transcript+'\n\n'+t('messagePlaceholder'));if(action===null)return;if(action.trim()){await api(`/api/my/conversations/${id}`,{method:'POST',body:JSON.stringify({message:action})});alert(t('messageSent'));return;}const choice=prompt(`${t('reportConversation')}\n1. ${t('reportConversation')}\n2. ${t('blockUser')}\n3. ${t('confirmCompletion')}\n4. ${t('submitReview')}`);if(choice==='1'){const reason=prompt(t('reportReasonPrompt'));if(!reason)return;const details=prompt(t('reportDetails'))||'';const result=await api(`/api/my/conversations/${id}/report`,{method:'POST',body:JSON.stringify({reason,details})});alert(result.message);}else if(choice==='2'){if(!confirm(t('blockConfirmMessage')))return;const result=await api(`/api/my/conversations/${id}/block`,{method:'POST',body:'{}'});alert(result.message);}else if(choice==='3'){const result=await api(`/api/my/conversations/${id}/complete`,{method:'POST',body:'{}'});alert(result.message);}else if(choice==='4'){const rating=Number(prompt(t('ratingPrompt')));if(!Number.isInteger(rating)||rating<1||rating>5)return;const comment=prompt(t('reviewCommentPrompt'))||'';const result=await api(`/api/my/conversations/${id}/reviews`,{method:'POST',body:JSON.stringify({rating,comment})});alert(result.message);}}catch(e){alert(e.message);}}

async function reportListing(id) {
  const reason=prompt(t('reportReason'));
  if(!reason)return;
  const details=prompt(t('reportDetails'))||'';
  try{await api(`/api/listings/${id}/report`,{method:'POST',body:JSON.stringify({reason,details})});$('#detailDialog').close();setNotice(t('reportSent'));}
  catch(e){alert(e.message);}
}
function applyLanguage() {
  document.documentElement.lang=state.language; document.documentElement.dir=isRightToLeft(state.language)?'rtl':'ltr'; document.documentElement.dataset.locale=state.language; document.title='StayTrip — '+t('brandTagline'); $('#language').value=state.language;
  $$('[data-i18n]').forEach(el=>{const value=t(el.dataset.i18n); if(value.includes('<br>')||value.includes('<em>')) el.innerHTML=value; else el.textContent=value;});
  $$('[data-i18n-placeholder]').forEach(el=>el.placeholder=t(el.dataset.i18nPlaceholder));
  $$('[data-i18n-aria]').forEach(el=>el.setAttribute('aria-label',t(el.dataset.i18nAria)));
  $$('[data-i18n-title]').forEach(el=>el.setAttribute('title',t(el.dataset.i18nTitle)));
  $$('[data-i18n-alt]').forEach(el=>el.setAttribute('alt',t(el.dataset.i18nAlt)));
  populateCategorySelects();
  renderCategoryGrid();
  document.querySelector('meta[name="description"]')?.setAttribute('content',t('heroSub'));
  $('#year').textContent=new Date().getFullYear();
  if(state.listings.length)renderListings(state.listings);
  updateAccountUI();
}
function setTab(tab) { state.tab=tab; $$('.tab').forEach(b=>b.classList.toggle('active',b.dataset.tab===tab)); $('#nameField').hidden=tab!=='register'; $('#authSubmit').textContent=t(tab); $('#authForm [name="password"]').autocomplete=tab==='register'?'new-password':'current-password'; }
function updateAccountUI() {
  $('#accountButton').textContent=state.user ? state.user.displayName : t('login');
  $('#authCard').hidden=Boolean(state.user);
  $('#signedInPanel').hidden=!state.user;
  if(state.user){ $('#myVerificationPanel').hidden=false; loadMyVerifications(); loadPrivacyCenter(); const panel=$('#signedInPanel'); panel.replaceChildren(); const line=document.createElement('p'); line.textContent=`${state.user.displayName} · ${state.user.email}`; const logout=document.createElement('button'); logout.className='button button-outline'; logout.textContent=t('logout'); logout.addEventListener('click',logoutUser); const mine=document.createElement('button'); mine.className='button button-quiet'; mine.textContent=t('myListings'); mine.addEventListener('click',loadMyListings); const boost=document.createElement('button'); boost.className='button button-primary'; boost.textContent=t('promoteListing'); boost.addEventListener('click',startPromotion); const history=document.createElement('button'); history.className='button button-quiet'; history.textContent=t('promotionHistory'); history.addEventListener('click',loadMyPromotions); const saved=document.createElement('button');saved.className='button button-quiet';saved.textContent=t('favorites');saved.addEventListener('click',loadMyFavorites); const inbox=document.createElement('button');inbox.className='button button-quiet';inbox.textContent=t('inbox');inbox.addEventListener('click',loadMyConversations); const notifications=document.createElement('button');notifications.className='button button-quiet';notifications.textContent=t('notifications');notifications.addEventListener('click',loadMyNotifications); const translatePref=document.createElement('button');translatePref.className='button button-quiet';translatePref.textContent=state.autoTranslate?t('disableAutoTranslate'):t('enableAutoTranslate');translatePref.addEventListener('click',()=>toggleAutomaticTranslation(translatePref));const recommend=document.createElement('button');recommend.className='button button-quiet';recommend.textContent=t('recommendProperties');recommend.addEventListener('click',loadRecommendations);panel.append(line,logout,mine,saved,inbox,notifications,translatePref,recommend,boost,history);loadMyPreferences().then(()=>{translatePref.textContent=state.autoTranslate?t('disableAutoTranslate'):t('enableAutoTranslate');}); }
  if(!state.user)$('#myVerificationPanel').hidden=true;
  $('#adminSection').hidden=state.user?.role!=='admin';
  if(state.user?.role==='admin')loadAdmin();
}
async function loadMe(){try{const d=await api('/api/auth/me');state.user=d.user;}catch{state.user=null;}updateAccountUI();}
async function logoutUser(){await api('/api/auth/logout',{method:'POST'});state.user=null;updateAccountUI();setNotice(t('logout'));}
async function loadMyListings(){try{const d=await api('/api/my/listings');const msg=d.listings.map(x=>`#${x.id} · ${x.title} · ${x.status}`).join('\n')||t('noListings');alert(msg);}catch(e){alert(e.message);}}
async function loadPrivacyCenter(){try{const [policy,status]=await Promise.all([api('/api/my/privacy/retention'),api('/api/my/privacy/deletion-request')]);const request=status.request;$('#privacyStatus').textContent=request?.status==='pending'?`${t('deletionPending')} ${new Date(request.scheduledFor).toLocaleString(state.language)}. ${t('deletionCoolingOff')}`:request?.status==='completed'?t('deletionCompleted'):t('privacyPolicySummary').replace('{version}',policy.policyVersion).replace('{coolingOff}',String(policy.accountDeletionCoolingOffDays)).replace('{tokenRetention}','30').replace('{auditRetention}','24');$('#requestAccountDeletion').hidden=request?.status==='pending'||request?.status==='completed';$('#cancelAccountDeletion').hidden=request?.status!=='pending';}catch(e){$('#privacyStatus').textContent=e.message;}}
async function exportMyData(){try{const data=await api('/api/my/privacy/export');const blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'});const url=URL.createObjectURL(blob);const link=document.createElement('a');link.href=url;link.download=`global-home-personal-data-${new Date().toISOString().slice(0,10)}.json`;document.body.append(link);link.click();link.remove();URL.revokeObjectURL(url);$('#privacyStatus').textContent=t('exportReady');}catch(e){$('#privacyStatus').textContent=e.message;}}
async function requestAccountDeletion(){if(!confirm(t('accountDeletionConfirm')))return;const password=prompt(t('currentPasswordConfirm'));if(!password)return;try{const result=await api('/api/my/privacy/deletion-request',{method:'POST',body:JSON.stringify({password})});$('#privacyStatus').textContent=t('deletionSent');await loadPrivacyCenter();}catch(e){$('#privacyStatus').textContent=e.message;}}
async function cancelAccountDeletion(){if(!confirm(t('accountDeletionCancelConfirm')))return;try{const result=await api('/api/my/privacy/deletion-request',{method:'DELETE'});$('#privacyStatus').textContent=t('deletionCancelled');await loadPrivacyCenter();}catch(e){$('#privacyStatus').textContent=e.message;}}
$('#exportMyData')?.addEventListener('click',exportMyData);$('#requestAccountDeletion')?.addEventListener('click',requestAccountDeletion);$('#cancelAccountDeletion')?.addEventListener('click',cancelAccountDeletion);
async function loadMyVerifications(){try{const [data,access]=await Promise.all([api('/api/my/verifications'),api('/api/my/verifications/access-log')]);const form=$('#verificationForm');const listingSelect=form.elements.listingId;listingSelect.replaceChildren();for(const item of data.listings){const option=document.createElement('option');option.value=item.id;option.textContent=`#${item.id} · ${item.title}`;listingSelect.append(option);}const history=$('#myVerificationHistory');history.replaceChildren();const summary=document.createElement('p');summary.textContent=`${t('emailVerified')}: ${data.emailVerified?t('statusVerified'):t('statusNotVerified')} · ${t('identityStatus')}: ${data.identityStatus==='verified'?t('statusVerified'):data.identityStatus==='pending'?t('pending'):t('statusNotVerified')}`;history.append(summary);for(const item of data.requests){const row=document.createElement('div');row.className='verification-history-row';const label=document.createElement('p');const typeLabel=({identity:t('verificationIdentity'),ownership:t('verificationOwnership'),agent_authorization:t('verificationAgent')})[item.verificationType]||item.verificationType;const statusLabel=({pending:t('pending'),approved:t('approved'),rejected:t('rejected'),more_info:t('verificationNote')})[item.status]||item.status;label.textContent=`#${item.id} · ${typeLabel} · ${item.listingTitle||t('verificationTitle')} · ${statusLabel}${item.adminNote?' · '+t('verificationNote')+': '+item.adminNote:''}`;row.append(label);if(item.status==='pending'){const withdraw=document.createElement('button');withdraw.type='button';withdraw.className='button button-secondary';withdraw.textContent=t('withdrawPendingVerification');withdraw.addEventListener('click',async()=>{if(!confirm(t('withdrawVerificationConfirm')))return;try{const result=await api(`/api/my/verifications/${item.id}`,{method:'DELETE'});$('#verificationMessage').textContent=t('verificationWithdrawn');await loadMyVerifications();}catch(e){$('#verificationMessage').textContent=e.message;}});row.append(withdraw);}history.append(row);}const accessTitle=document.createElement('h4');accessTitle.textContent=t('verificationAccessHistory');history.append(accessTitle);if(!access.logs.length){const empty=document.createElement('p');empty.textContent=t('noAccessLogs');history.append(empty);}for(const entry of access.logs){const row=document.createElement('p');row.textContent=`#${entry.verificationRequestId} · ${entry.actorEmail} · ${entry.action==='admin_viewed'?'Đã xem hồ sơ':'Thao tác khác'} · ${entry.createdAt}`;history.append(row);}updateVerificationForm();}catch(e){$('#verificationMessage').textContent=e.message;}}
function updateVerificationForm(){const form=$('#verificationForm');if(!form)return;const type=form.elements.verificationType.value;const listingField=$('#verificationListingField');listingField.hidden=type==='identity';const doc=form.elements.documentType;doc.replaceChildren();const options=type==='identity'?[['national_id',t('nationalId')],['passport',t('passport')]]:type==='ownership'?[['land_certificate',t('landCertificate')],['property_title',t('propertyTitleDoc')],['lease_agreement',t('leaseAgreement')]]:[['authorization_letter',t('authorizationLetter')],['broker_license',t('brokerLicense')]];for(const [value,label] of options){const option=document.createElement('option');option.value=value;option.textContent=label;doc.append(option);}}
$('#verificationForm')?.elements.verificationType.addEventListener('change',updateVerificationForm);
$('#verificationForm')?.addEventListener('submit',async event=>{event.preventDefault();const form=event.currentTarget;const payload={verificationType:form.elements.verificationType.value,documentType:form.elements.documentType.value,note:form.elements.note.value};if(form.elements.verificationType.value!=='identity')payload.listingId=Number(form.elements.listingId.value);try{const result=await api('/api/my/verifications',{method:'POST',body:JSON.stringify(payload)});$('#verificationMessage').textContent=result.message;form.elements.note.value='';try{const session=await api('/api/my/verifications/provider-session',{method:'POST',body:JSON.stringify({verificationRequestId:result.id})});window.open(session.redirectUrl,'_blank','noopener,noreferrer');$('#verificationMessage').textContent='Đã mở phiên xác minh của nhà cung cấp. Chỉ cập nhật đã xác minh sau webhook hợp lệ.';}catch{ $('#verificationMessage').textContent=(result.message||'Đã nhận yêu cầu.')+' Nhà cung cấp chưa cấu hình; yêu cầu tiếp tục ở hàng chờ duyệt thủ công.';}await loadMyVerifications();}catch(e){$('#verificationMessage').textContent=e.message;}});
async function loadAdmin(){try{const twofa=await api('/api/admin/2fa/status');$('#admin2faStatus').textContent=twofa.enabled?'Đã bật xác thực hai lớp cho quản trị viên.':(twofa.required?'Bắt buộc bật xác thực hai lớp trước khi sử dụng các chức năng quản trị.':'Chưa bật xác thực hai lớp. Nên thiết lập ngay.');$('#admin2faSetup').hidden=twofa.enabled;const adminCards=Array.from($$('#adminSection .admin-card'));for(let i=1;i<adminCards.length;i++)adminCards[i].hidden=Boolean(twofa.required&&!twofa.enabled);if(twofa.required&&!twofa.enabled)return;const [l,r,c,p,f,v,d,cr,rr,rrp]=await Promise.all([api('/api/admin/listings?status=pending'),api('/api/admin/reports'),api('/api/admin/countries'),api('/api/admin/promotions'),api('/api/admin/moderation-flags'),api('/api/admin/verifications'),api('/api/admin/privacy/deletions'),api('/api/admin/conversation-reports'),api('/api/admin/reviews?status=pending'),api('/api/admin/review-reports')]);renderAdminListings(l.listings);renderAdminReports(r.reports);renderCountries(c.countries);renderPromotions(p.promotions);renderModerationFlags(f.flags);renderAdminVerifications(v.requests);renderPrivacyDeletions(d.requests);renderConversationReports(cr.reports);renderReputationReviews(rr.reviews);renderReputationReviewReports(rrp.reports);}catch(e){setNotice(e.message,true);}}
function renderConversationReports(items){const root=$('#adminConversationReports');if(!root)return;root.replaceChildren();if(!items.length){root.textContent='Không có báo cáo hội thoại đang chờ.';return;}for(const item of items){const row=document.createElement('div');row.className='admin-item';const title=document.createElement('strong');title.textContent=`#${item.id} · ${item.reason} · ${item.listingTitle}`;const detail=document.createElement('p');detail.textContent=`Người báo cáo: ${item.reporterEmail} · Tài khoản bị báo cáo: ${item.reportedEmail} · ${item.createdAt}`;const body=document.createElement('p');body.textContent=`Tin nhắn: ${item.messageBody||'(không chọn tin nhắn cụ thể)'} · ${item.details||'Không có ghi chú thêm'}`;row.append(title,detail,body,adminButton('Đánh dấu đã xem xét',async()=>{try{await api(`/api/admin/conversation-reports/${item.id}`,{method:'PATCH',body:JSON.stringify({status:'reviewed'})});await loadAdmin();}catch(e){alert(e.message);}}),adminButton('Bỏ qua báo cáo',async()=>{try{await api(`/api/admin/conversation-reports/${item.id}`,{method:'PATCH',body:JSON.stringify({status:'dismissed'})});await loadAdmin();}catch(e){alert(e.message);}}));root.append(row);}}
function renderReputationReviews(items){const root=$('#adminReputationReviews');if(!root)return;root.replaceChildren();if(!items.length){root.textContent='Không có đánh giá chờ duyệt.';return;}for(const item of items){const row=document.createElement('div');row.className='admin-item';const title=document.createElement('strong');title.textContent=`#${item.id} · ${item.rating}/5 sao`;const detail=document.createElement('p');detail.textContent=`Người đánh giá: ${item.reviewerEmail} · Người được đánh giá: ${item.revieweeEmail} · ${item.createdAt}`;const body=document.createElement('p');body.textContent=item.comment||'Không có nhận xét';row.append(title,detail,body,adminButton('Duyệt đánh giá',async()=>{try{await api(`/api/admin/reviews/${item.id}`,{method:'PATCH',body:JSON.stringify({status:'approved'})});await loadAdmin();}catch(e){alert(e.message);}}),adminButton('Ẩn đánh giá',async()=>{try{await api(`/api/admin/reviews/${item.id}`,{method:'PATCH',body:JSON.stringify({status:'hidden'})});await loadAdmin();}catch(e){alert(e.message);}}));root.append(row);}}
function renderReputationReviewReports(items){const root=$('#adminReputationReviewReports');if(!root)return;root.replaceChildren();if(!items.length){root.textContent='Không có báo cáo đánh giá đang mở.';return;}for(const item of items){const row=document.createElement('div');row.className='admin-item';const title=document.createElement('strong');title.textContent=`Đánh giá #${item.reviewId} · ${item.rating}/5`;const detail=document.createElement('p');detail.textContent=`Người báo cáo: ${item.reporterEmail} · Người được đánh giá: ${item.revieweeEmail} · ${item.reason} · ${item.details}`;row.append(title,detail,adminButton('Đã xem xét',async()=>{try{await api(`/api/admin/review-reports/${item.id}`,{method:'PATCH',body:JSON.stringify({status:'reviewed'})});await loadAdmin();}catch(e){alert(e.message);}}),adminButton('Bỏ qua',async()=>{try{await api(`/api/admin/review-reports/${item.id}`,{method:'PATCH',body:JSON.stringify({status:'dismissed'})});await loadAdmin();}catch(e){alert(e.message);}}));root.append(row);}}
function renderPrivacyDeletions(items){const root=$('#adminPrivacyDeletions');if(!root)return;root.replaceChildren();if(!items.length){root.textContent=t('adminNoPendingDeletionRequests');return;}for(const item of items){const row=document.createElement('div');row.className='admin-item';const title=document.createElement('strong');title.textContent=`#${item.id} · ${item.userEmail}`;const p=document.createElement('p');p.textContent=`Yêu cầu: ${item.requestedAt} · Có thể xử lý sau: ${new Date(item.scheduledFor).toLocaleString(state.language)}`;row.append(title,p);const button=adminButton(t('adminFinishDeletion'),async()=>{if(new Date(item.scheduledFor)>new Date()){alert(t('coolingOffNotFinished'));return;}const totpCode=prompt(t('adminTotpCodePrompt'));if(!totpCode)return;try{const result=await api(`/api/admin/privacy/deletions/${item.id}/process`,{method:'POST',body:JSON.stringify({totpCode})});alert(result.message);await loadAdmin();}catch(e){alert(e.message);}});row.append(button);root.append(row);}}

async function setupAdmin2fa(){const password=prompt(t('adminReenterPasswordPrompt'));if(!password)return;try{const setup=await api('/api/admin/2fa/setup',{method:'POST',body:JSON.stringify({password})});alert(`Mở ứng dụng xác thực và thêm tài khoản StayTrip bằng cách nhập khóa bí mật sau:\n\n${setup.secret}\n\nKhông chia sẻ khóa này. Sau đó nhập mã 6 chữ số tiếp theo.`);const code=prompt(t('adminTotpCodePrompt'));if(!code)return;await api('/api/admin/2fa/verify',{method:'POST',body:JSON.stringify({code})});state.user=null;updateAccountUI();setNotice('Đã bật xác thực hai lớp. Hãy đăng nhập lại bằng mật khẩu và mã 6 chữ số.');}catch(e){alert(e.message);}}
$('#admin2faSetup')?.addEventListener('click',setupAdmin2fa);
async function startPromotion(){
  try{
    const [mine,plans]=await Promise.all([api('/api/my/listings'),api('/api/monetization/plans')]);
    const eligible=mine.listings.filter(x=>x.status==='approved'&&!x.isDemo);
    if(!eligible.length){alert(t('promotionNoApprovedListings'));return;}
    const listingChoice=prompt(`${t('promotionListingIdPrompt')}\n`+eligible.map(x=>`#${x.id} · ${x.title}`).join('\n'));
    if(!listingChoice)return;
    const planChoice=prompt(`${t('promotionPlanPrompt')}\n`+plans.plans.map((x,i)=>`${i+1}. ${x.name} — ${x.amount} ${plans.currency}`).join('\n'));
    const plan=plans.plans[Number(planChoice)-1]; if(!plan)return;
    const result=await api('/api/my/promotions',{method:'POST',body:JSON.stringify({listingId:Number(listingChoice.replace('#','').trim()),planCode:plan.code})});
    alert(result.message+'\nMã yêu cầu: '+result.id); 
  }catch(e){alert(e.message);}
}
async function loadMyPromotions(){try{const data=await api('/api/my/promotions');if(!data.promotions.length){alert(t('noPromotionRequests'));return;}alert(data.promotions.map(x=>`#${x.id} · ${x.listingTitle} · ${x.planCode} · ${x.amount} ${x.currency} · ${x.status}${x.expiresAt?' · hết hạn '+x.expiresAt:''}`).join('\n'));}catch(e){alert(e.message);}}
function renderPromotions(items){const root=$('#adminPromotions');if(!root)return;root.replaceChildren();if(!items.length){root.textContent=t('adminPromotionsTitle');return;}for(const item of items){const row=document.createElement('div');row.className='admin-item';const title=document.createElement('strong');title.textContent=`#${item.id} · ${item.listingTitle}`;const p=document.createElement('p');p.textContent=`${item.userEmail} · ${item.planCode} · ${item.amount} ${item.currency} · ${item.status}`;row.append(title,p);if(item.status==='pending_payment'){row.append(adminButton(t('approve'),()=>reviewPromotion(item.id,'paid')),adminButton(t('reject'),()=>reviewPromotion(item.id,'cancelled')));}root.append(row);}}
async function reviewPromotion(id,status){if(status==='paid'&&!confirm(t('offPlatformPaymentConfirm')))return;try{await api(`/api/admin/promotions/${id}`,{method:'PATCH',body:JSON.stringify({status})});await loadAdmin();}catch(e){alert(e.message);}}
function adminButton(label,callback){const b=document.createElement('button');b.className='button button-outline';b.textContent=label;b.addEventListener('click',callback);return b;}
function renderAdminListings(items){const root=$('#adminListings');root.replaceChildren();if(!items.length){root.textContent=t('pendingListings');return;}for(const item of items){const row=document.createElement('div');row.className='admin-item';const strong=document.createElement('strong');strong.textContent=item.title;const p=document.createElement('p');p.textContent=`${item.city}, ${item.countryName} · ${money(item.price,item.currency)}`;row.append(strong,p,adminButton(t('approve'),()=>moderate(item.id,'approved')),adminButton(t('reject'),()=>moderate(item.id,'rejected')));root.append(row);}}
function renderAdminReports(items){const root=$('#adminReports');root.replaceChildren();if(!items.length){root.textContent=t('openReports');return;}for(const item of items){const row=document.createElement('div');row.className='admin-item';const strong=document.createElement('strong');strong.textContent=item.listingTitle;const p=document.createElement('p');p.textContent=`${item.reason} · ${item.details}`;row.append(strong,p,adminButton(t('dismiss'),()=>resolveReport(item.id)));root.append(row);}}
function renderModerationFlags(items){const root=$('#adminModerationFlags');if(!root)return;root.replaceChildren();if(!items.length){root.textContent=t('adminModerationFlagsTitle');return;}for(const item of items){const row=document.createElement('div');row.className='admin-item';const strong=document.createElement('strong');strong.textContent=`#${item.listingId} · ${item.listingTitle}`;const p=document.createElement('p');p.textContent=`${item.flagType} · ${item.details}`;row.append(strong,p,adminButton(t('reviewed'),()=>resolveModerationFlag(item.id,'reviewed')),adminButton(t('dismiss'),()=>resolveModerationFlag(item.id,'dismissed')));root.append(row);}}
function renderAdminVerifications(items){const root=$('#adminVerifications');if(!root)return;root.replaceChildren();if(!items.length){root.textContent=t('adminVerificationTitle');return;}for(const item of items){const row=document.createElement('div');row.className='admin-item';const title=document.createElement('strong');title.textContent=`#${item.id} · ${item.userEmail} · ${item.verificationType}`;const p=document.createElement('p');p.textContent=`${item.listingTitle||'Hồ sơ tài khoản'} · ${item.documentType} · ${item.applicantNote||'Không có ghi chú'}`;row.append(title,p,adminButton(t('approve'),()=>reviewVerification(item.id,'approved')),adminButton('Yêu cầu bổ sung',()=>reviewVerification(item.id,'more_info')),adminButton(t('reject'),()=>reviewVerification(item.id,'rejected')));root.append(row);}}
async function reviewVerification(id,status){const promptText=status==='approved'?t('verificationApprovedNotePrompt'):t('verificationMoreInfoPrompt');const adminNote=prompt(promptText);if(adminNote===null)return;const totpCode=prompt(t('adminTotpConfirmPrompt'));if(!totpCode)return;try{await api(`/api/admin/verifications/${id}`,{method:'PATCH',body:JSON.stringify({status,adminNote,totpCode})});await loadAdmin();}catch(e){alert(e.message);}}
function renderCountries(items){const root=$('#countryList');root.replaceChildren();for(const item of items){const row=document.createElement('div');row.className='country-row';row.textContent=`${item.countryCode} · ${item.countryName} · ${item.enabled?t('enabled'):t('disabled')} · ${item.expiresAt||'—'}`;root.append(row);}}
async function moderate(id,status){try{await api(`/api/admin/listings/${id}`,{method:'PATCH',body:JSON.stringify({status})});await loadAdmin();}catch(e){alert(e.message);}}
async function resolveReport(id){try{await api(`/api/admin/reports/${id}`,{method:'PATCH',body:JSON.stringify({status:'reviewed'})});await loadAdmin();}catch(e){alert(e.message);}}
async function resolveModerationFlag(id,status){try{await api(`/api/admin/moderation-flags/${id}`,{method:'PATCH',body:JSON.stringify({status})});await loadAdmin();}catch(e){alert(e.message);}}
$('#authForm').addEventListener('submit',async event=>{event.preventDefault();const form=new FormData(event.currentTarget);const payload={email:form.get('email'),password:form.get('password'),displayName:form.get('displayName')};const endpoint=state.tab==='register'?'/api/auth/register':'/api/auth/login';$('#authMessage').textContent='';try{let data;try{data=await api(endpoint,{method:'POST',body:JSON.stringify(payload)});}catch(first){if(endpoint==='/api/auth/login'&&first.message.includes('Mã xác thực hai lớp')){const totpCode=prompt(t('adminTotpCodePrompt'));if(!totpCode)throw first;data=await api(endpoint,{method:'POST',body:JSON.stringify({...payload,totpCode})});}else throw first;}if(endpoint==='/api/auth/register'){event.currentTarget.reset();$('#authMessage').textContent=data.message||t('registrationVerifyEmailNotice');return;}state.user=data.user;event.currentTarget.reset();updateAccountUI();$('#authMessage').textContent=t('authSuccessNotice');}catch(e){$('#authMessage').textContent=e.message;}});
$('#verifyEmail').addEventListener('click',async()=>{const token=prompt(t('emailVerificationCodePrompt'));if(!token)return;try{const data=await api('/api/auth/verify-email',{method:'POST',body:JSON.stringify({token})});$('#authMessage').textContent=data.message;}catch(e){$('#authMessage').textContent=e.message;}});
$('#resendVerification').addEventListener('click',async()=>{const email=prompt(t('resendVerificationEmailPrompt'));if(!email)return;try{const data=await api('/api/auth/resend-verification',{method:'POST',body:JSON.stringify({email})});$('#authMessage').textContent=data.message;}catch(e){$('#authMessage').textContent=e.message;}});
$('#forgotPassword').addEventListener('click',async()=>{const email=prompt(t('verifiedEmailPrompt'));if(!email)return;try{await api('/api/auth/forgot-password',{method:'POST',body:JSON.stringify({email})});const token=prompt(t('passwordResetCodePrompt'));if(!token)return;const newPassword=prompt(t('newPasswordPrompt'));if(!newPassword)return;const data=await api('/api/auth/reset-password',{method:'POST',body:JSON.stringify({token,newPassword})});$('#authMessage').textContent=data.message;}catch(e){$('#authMessage').textContent=e.message;}});
$$('.tab').forEach(button=>button.addEventListener('click',()=>setTab(button.dataset.tab)));
$('#accountButton').addEventListener('click',()=>$('#accountSection').scrollIntoView({behavior:'smooth'}));
$('#searchButton').addEventListener('click',loadListings);$('#searchInput').addEventListener('keydown',e=>{if(e.key==='Enter')loadListings();});
$('#searchNearbyButton')?.addEventListener('click',()=>{if(!navigator.geolocation){setNotice('Thiết bị không hỗ trợ định vị.',true);return;}setNotice('Đang lấy vị trí hiện tại…');navigator.geolocation.getCurrentPosition(async position=>{state.nearby={latitude:position.coords.latitude,longitude:position.coords.longitude,radiusKm:25};try{await loadListings();setNotice(`Đang tìm tin trong bán kính 25 km.`);}catch(e){setNotice(e.message,true);}},error=>setNotice(error.code===1?'Bạn chưa cấp quyền vị trí. Hãy bật quyền trong Cài đặt trình duyệt.':'Không lấy được vị trí GPS. Hãy thử lại.',true),{enableHighAccuracy:true,timeout:12000,maximumAge:60000});});['countryFilter','typeFilter','dealFilter','minPriceFilter','maxPriceFilter','currencyFilter'].forEach(id=>$('#'+id).addEventListener('change',loadListings));
$('#sortFilter').addEventListener('change',()=>renderListings(sortedListings(state.listings)));
$('#saveSearchButton').addEventListener('click',saveCurrentSearch);$('#showSavedSearches').addEventListener('click',showSavedSearches);
$('#resetFilters').addEventListener('click',()=>{state.nearby=null;$('#searchInput').value='';$('#countryFilter').value='';$('#typeFilter').value='';$('#dealFilter').value='';$('#minPriceFilter').value='';$('#maxPriceFilter').value='';$('#currencyFilter').value='';loadListings();});
$('#language').addEventListener('change',e=>{state.language=e.target.value;localStorage.setItem('gh_language',state.language);applyLanguage();if(state.user&&state.autoTranslate)api('/api/my/preferences',{method:'PUT',body:JSON.stringify({preferredLanguage:state.language,autoTranslate:true,translationExternalConsent:true})}).catch(()=>{state.autoTranslate=false;});});
// Interactive OpenStreetMap picker. Coordinates are written to the existing hidden form fields.
let listingPickerMap = null;
let listingPickerMarker = null;
let listingPickerModule = null;
let listingPickerLeaflet = null;
const listingMapSelection = $('#listingMapSelection');
function updateListingMapSelection(lat, lon) {
  const latitude = $('#listingForm [name="latitude"]');
  const longitude = $('#listingForm [name="longitude"]');
  latitude.value = Number(lat).toFixed(7);
  longitude.value = Number(lon).toFixed(7);
  listingMapSelection.textContent = `${t('mapPickerSelected')}: ${latitude.value}, ${longitude.value}`;
}
async function initListingMapPicker() {
  const element = $('#listingMapPicker');
  if (!element) return;
  try {
    if (!listingPickerModule) listingPickerModule = await import('https://esm.sh/leaflet@1.9.4');
    const L = listingPickerModule.default || listingPickerModule; listingPickerLeaflet=L;
    if (!listingPickerMap) {
      const lat = Number($('#listingForm [name="latitude"]').value);
      const lon = Number($('#listingForm [name="longitude"]').value);
      const hasPoint = Number.isFinite(lat) && Number.isFinite(lon) && $('#listingForm [name="latitude"]').value !== '' && $('#listingForm [name="longitude"]').value !== '';
      listingPickerMap = L.map(element, {scrollWheelZoom:true}).setView(hasPoint ? [lat,lon] : [20,0], hasPoint ? 14 : 2);
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {maxZoom:19, attribution:'&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>'}).addTo(listingPickerMap);
      listingPickerMap.on('click', event => {
        const {lat,lng} = event.latlng;
        updateListingMapSelection(lat,lng);
        if (listingPickerMarker) listingPickerMarker.setLatLng(event.latlng);
        else listingPickerMarker = L.marker(event.latlng).addTo(listingPickerMap);
      });
      if (hasPoint) listingPickerMarker = L.marker([lat,lon]).addTo(listingPickerMap);
      setTimeout(() => listingPickerMap?.invalidateSize(), 100);
    }
  } catch (error) {
    listingMapSelection.textContent = t('mapPickerLoadError');
  }
}
initListingMapPicker();
function applyGeocodedAddress(item){
  if(!item)return; const lat=Number(item.latitude),lon=Number(item.longitude); if(!Number.isFinite(lat)||lat < -90||lat>90||!Number.isFinite(lon)||lon < -180||lon>180)return;
  updateListingMapSelection(lat,lon); if(listingPickerMap){listingPickerMap.setView([lat,lon],15);if(listingPickerMarker)listingPickerMarker.setLatLng([lat,lon]);else listingPickerMarker=listingPickerLeaflet.marker([lat,lon]).addTo(listingPickerMap);}
  const a=item.address||{}; const city=a.city||a.town||a.village||a.municipality||a.county||''; const area=a.suburb||a.neighbourhood||a.state_district||''; const country=a.country||'';
  if(city)$('#listingForm [name="city"]').value=city; if(area)$('#listingForm [name="area"]').value=area; if(country)$('#listingForm [name="countryName"]').value=country; if(a.country_code)$('#listingForm [name="countryCode"]').value=String(a.country_code).toUpperCase();
}
$('#searchListingAddress')?.addEventListener('click',async()=>{const query=$('#listingAddressSearch')?.value.trim();if(!query)return setNotice(t('searchAddress')+' — '+t('addressMinLength'),true);try{const data=await api(`/api/geocode/search?q=${encodeURIComponent(query)}`);if(!data.results?.length)return setNotice(t('addressNotFound'),true);applyGeocodedAddress(data.results[0]);setNotice(t('addressFoundCheckMap'));}catch(e){setNotice(e.message,true);}});
$('#useListingGps')?.addEventListener('click',()=>{if(!navigator.geolocation)return setNotice(t('locationPermissionRequired'),true);setNotice(t('useMyLocation')+'…');navigator.geolocation.getCurrentPosition(async position=>{try{const {latitude,longitude}=position.coords;const data=await api(`/api/geocode/reverse?lat=${latitude}&lon=${longitude}`);applyGeocodedAddress(data.result||{latitude,longitude});setNotice(t('locationSuccessPin'));}catch(e){applyGeocodedAddress({latitude:position.coords.latitude,longitude:position.coords.longitude});setNotice('Đã lấy tọa độ GPS; chưa tìm được địa chỉ. '+e.message,true);}},{enableHighAccuracy:true,timeout:12000,maximumAge:60000});});

let pendingListingUpload=null;
$('#listingForm').addEventListener('submit',async event=>{event.preventDefault();if(!state.user){$('#listingMessage').textContent='Vui lòng đăng nhập trước.';$('#accountSection').scrollIntoView({behavior:'smooth'});return;}const form=event.currentTarget;const f=new FormData(form);const files=[...(form.elements.images.files||[])];if(files.length>8){$('#listingMessage').textContent=t('chooseImages')+' (8)';return;}const payload=Object.fromEntries(f.entries());delete payload.images;for(const key of ['price','bedrooms','areaSqm'])payload[key]=Number(payload[key]);payload.latitude=payload.latitude===''?null:Number(payload.latitude);payload.longitude=payload.longitude===''?null:Number(payload.longitude);for(const file of files){if(file.size>5*1024*1024){$('#listingMessage').textContent=t('imageTooLarge');return;}if(!['image/jpeg','image/png','image/webp'].includes(file.type)){ $('#listingMessage').textContent=t('imageTypeUnsupported');return; }}$('#listingMessage').textContent=t('submitListing')+'…';try{let data;if(pendingListingUpload){const sameFiles=files.length===pendingListingUpload.files.length&&files.every((file,index)=>file.name===pendingListingUpload.files[index].name&&file.size===pendingListingUpload.files[index].size&&file.lastModified===pendingListingUpload.files[index].lastModified);if(!sameFiles||JSON.stringify(payload)!==pendingListingUpload.payload)throw new Error('Có tin đang chờ tải ảnh. Giữ nguyên nội dung và chọn đúng các ảnh cũ để tiếp tục.');data=pendingListingUpload.data;}else{data=await api('/api/listings',{method:'POST',body:JSON.stringify(payload)});pendingListingUpload={listingId:data.listing.id,data,files,payload:JSON.stringify(payload),nextIndex:0};}for(let i=pendingListingUpload.nextIndex;i<files.length;i++){const file=files[i];const response=await fetch(`/api/my/listings/${data.listing.id}/images`,{method:'POST',credentials:'same-origin',headers:{'Content-Type':file.type},body:file});const result=await response.json().catch(()=>({}));if(!response.ok)throw new Error(result.error||`Không tải được ảnh ${file.name}.`);pendingListingUpload.nextIndex=i+1;}$('#listingMessage').textContent=`${data.message} Đã tải lên ${files.length}/${files.length} ảnh.`;pendingListingUpload=null;form.reset();if(listingPickerMarker){listingPickerMap.removeLayer(listingPickerMarker);listingPickerMarker=null;}if(listingPickerMap)listingPickerMap.setView([20,0],2);listingMapSelection.textContent=t('mapPickerNoSelection');}catch(e){$('#listingMessage').textContent=pendingListingUpload?`${e.message} ${t('imageUploadResume')}`:e.message;}});
$('#countryForm').addEventListener('submit',async event=>{event.preventDefault();const f=new FormData(event.currentTarget);const payload=Object.fromEntries(f.entries());payload.enabled=f.get('enabled')==='on';try{await api('/api/admin/countries',{method:'POST',body:JSON.stringify(payload)});event.currentTarget.reset();await loadAdmin();setNotice(t('savePolicy'));}catch(e){alert(e.message);}});
$('#closeDialog').addEventListener('click',()=>$('#detailDialog').close());$('#detailDialog').addEventListener('click',e=>{if(e.target===$('#detailDialog'))$('#detailDialog').close();});
const languageSelect = $('#language');
if (languageSelect) {
  languageSelect.replaceChildren(...LANGUAGE_OPTIONS.map(({code,label}) => {
    const option = document.createElement('option'); option.value = code; option.textContent = hasFullWebTranslation(code) ? label : `${label} — English fallback`; return option;
  }));
}
applyLanguage();setTab('login');loadListings();loadMe();

// Browser-dialog translations for Arabic, Hindi, Thai and Malay.
const DIALOG_COPY_NEW = [
 ['Đặt tên cho bộ tìm kiếm này:', ['سمِّ عملية البحث المحفوظة هذه:', 'इस सहेजी गई खोज का नाम दें:', 'ตั้งชื่อการค้นหาที่บันทึกไว้นี้:', 'Namakan carian tersimpan ini:']],
 ['Chọn số để áp dụng:', ['أدخل رقماً للتطبيق:', 'लागू करने के लिए संख्या दर्ज करें:', 'ป้อนตัวเลขเพื่อใช้:', 'Masukkan nombor untuk digunakan:']],
 ['Bạn chưa có thông báo nào.', ['ليس لديك أي إشعارات.', 'आपके पास कोई सूचना नहीं है।', 'คุณยังไม่มีการแจ้งเตือน', 'Anda belum mempunyai pemberitahuan.']],
 ['Bạn chưa có cuộc trò chuyện nào.', ['ليس لديك أي محادثات بعد.', 'आपकी अभी कोई बातचीत नहीं है।', 'คุณยังไม่มีบทสนทนา', 'Anda belum mempunyai perbualan.']],
 ['Đã gửi tin nhắn.', ['تم إرسال الرسالة.', 'संदेश भेज दिया गया।', 'ส่งข้อความแล้ว', 'Mesej telah dihantar.']],
 ['Thông báo này không gắn với cuộc trò chuyện.', ['هذا الإشعار غير مرتبط بمحادثة.', 'यह सूचना किसी बातचीत से जुड़ी नहीं है।', 'การแจ้งเตือนนี้ไม่ได้เชื่อมโยงกับบทสนทนา', 'Pemberitahuan ini tidak dikaitkan dengan perbualan.']],
 ['Chặn người này? Cuộc trò chuyện sẽ đóng và không thể tiếp tục nhắn tin.', ['هل تريد حظر هذا الشخص؟ ستُغلق المحادثة ولن تتمكن من إرسال رسائل أخرى.', 'इस व्यक्ति को ब्लॉक करें? बातचीत बंद हो जाएगी और संदेश भेजना संभव नहीं होगा।', 'บล็อกบุคคลนี้หรือไม่? บทสนทนาจะปิดและจะส่งข้อความต่อไม่ได้', 'Sekat orang ini? Perbualan akan ditutup dan anda tidak boleh menghantar mesej lagi.']],
 ['Chấm điểm từ 1 đến 5 sao:', ['قيّم من نجمة إلى خمس نجوم:', '1 से 5 सितारों तक रेटिंग दें:', 'ให้คะแนนตั้งแต่ 1 ถึง 5 ดาว:', 'Beri penilaian daripada 1 hingga 5 bintang:']],
 ['Nhận xét (để trống nếu không muốn viết):', ['اكتب تقييماً (اتركه فارغاً إذا لم ترغب):', 'समीक्षा लिखें (न लिखना चाहें तो खाली छोड़ें):', 'เขียนรีวิว (เว้นว่างหากไม่ต้องการเขียน):', 'Ulasan (biarkan kosong jika tidak mahu menulis):']],
 ['Bạn muốn yêu cầu xóa tài khoản? Tài khoản chưa bị xóa ngay; bạn có 30 ngày để hủy.', ['هل تريد طلب حذف الحساب؟ لن يُحذف فوراً؛ لديك 30 يوماً للإلغاء.', 'क्या आप खाता हटाने का अनुरोध करना चाहते हैं? खाता तुरंत नहीं हटेगा; रद्द करने के लिए 30 दिन हैं।', 'ต้องการส่งคำขอลบบัญชีหรือไม่? บัญชีจะไม่ถูกลบทันที และคุณมีเวลา 30 วันในการยกเลิก', 'Minta pemadaman akaun? Akaun tidak akan dipadam serta-merta; anda mempunyai 30 hari untuk membatalkannya.']],
 ['Hủy yêu cầu xóa tài khoản và giữ nguyên dữ liệu?', ['هل تريد إلغاء طلب حذف الحساب والاحتفاظ ببياناتك؟', 'खाता हटाने का अनुरोध रद्द करके डेटा रखना चाहते हैं?', 'ยกเลิกคำขอลบบัญชีและเก็บข้อมูลไว้หรือไม่?', 'Batalkan permintaan pemadaman akaun dan kekalkan data anda?']],
 ['Chưa hết thời gian chờ 30 ngày.', ['لم تنتهِ فترة الانتظار البالغة 30 يوماً بعد.', '30 दिनों की प्रतीक्षा अवधि अभी समाप्त नहीं हुई है।', 'ยังไม่ครบระยะเวลารอ 30 วัน', 'Tempoh menunggu 30 hari belum tamat.']],
 ['Bạn chưa có tin thật đã được duyệt. Chỉ tin đã duyệt mới được quảng bá.', ['ليس لديك إعلانات حقيقية معتمدة. يمكن الترويج للإعلانات المعتمدة فقط.', 'आपकी कोई वास्तविक लिस्टिंग स्वीकृत नहीं है। केवल स्वीकृत लिस्टिंग का प्रचार किया जा सकता है।', 'คุณยังไม่มีประกาศจริงที่ได้รับอนุมัติ โปรโมตได้เฉพาะประกาศที่อนุมัติแล้ว', 'Tiada iklan sebenar anda yang diluluskan. Hanya iklan yang diluluskan boleh dipromosikan.']],
 ['Bạn chưa có yêu cầu quảng bá nào.', ['ليس لديك طلبات ترويج.', 'आपके पास प्रचार के कोई अनुरोध नहीं हैं।', 'คุณยังไม่มีคำขอโปรโมต', 'Anda belum mempunyai permintaan promosi.']],
 ['Chỉ xác nhận nếu bạn đã kiểm tra và thực sự nhận được khoản thanh toán ngoài hệ thống. Tiếp tục?', ['أكّد فقط إذا تحققت واستلمت فعلاً الدفعة خارج المنصة. هل تريد المتابعة؟', 'तभी पुष्टि करें जब आपने जाँचकर प्लेटफ़ॉर्म के बाहर भुगतान वास्तव में प्राप्त किया हो। जारी रखें?', 'ยืนยันเฉพาะเมื่อคุณตรวจสอบและได้รับเงินจริงนอกระบบแล้ว ดำเนินการต่อหรือไม่?', 'Sahkan hanya jika anda telah menyemak dan benar-benar menerima bayaran di luar platform. Teruskan?']]
];
for (const [source, values] of DIALOG_COPY_NEW) {
  const target = DIALOG_COPY[source];
  if (target) Object.assign(target, { ar: values[0], hi: values[1], th: values[2], ms: values[3] });
}