// 开发者接口 —— 管理员在「系统设置」里的那一节:API 密钥、Webhook 订阅与投递日志、REST 用法。
//
// 三件事各自是一块面板,因为它们的失败方式不一样:密钥的明文**只在签发那一次的答复里**出现
// (服务端存的是 sha256),Webhook 的密钥同理;投递日志是一张会长的表,要翻页;REST 用法不是
// 表单,是一句可以直接粘进终端的命令。
//
// 明文那一次:`createApiKey` 返回 `{ key, secret }`,`saveWebhook` 新建时返回 `{ webhook, secret }`
// —— 刷新之后这两样都拿不回来,所以它们各占一块醒目的面板,而不是塞进表格的一格。
import { useState, type FormEvent, type JSX } from 'react';
import { KeyRound, Plus, RefreshCw, Send, Trash2, Webhook } from 'lucide-react';
import { trpc } from '@/lib/trpc';
import { useActor } from '@/business';
import { cn } from '@/lib/utils';
import { pick } from './copy';
import { CONTRACT } from './contract-i18n';
import { requestConfirm } from './confirm';
import {
  BODY_MUTED, FOCUS_RING, PRIMARY_ACTION, QUIET_ACTION, QUIET_DESTRUCTIVE, SECONDARY_ACTION,
  STATUS_CHIP, SURFACE, SURFACE_RADIUS, TABLE_HEAD_ROW, TITLE_CARD, TITLE_SECTION,
} from './design-system';

const FIELD = 'min-h-11 w-full rounded-md border bg-background px-3 text-sm ' + FOCUS_RING;

const COPY = {
  title: pick({ zh: '开发者接口', en: 'Developer access', 'zh-TW': '開發者介面', ja: '開発者向けアクセス', ko: '개발자 접근', pt: 'Acesso para desenvolvedores', es: 'Acceso para desarrolladores', fr: 'Accès développeur', de: 'Entwicklerzugang', it: 'Accesso sviluppatori', ru: 'Доступ для разработчиков', pl: 'Dostęp dla programistów', ar: 'وصول المطوّرين', tr: 'Geliştirici erişimi', in: 'Akses pengembang' }),
  intro: pick({ zh: '签发 API 密钥、订阅事件推送、查看投递结果。密钥明文只在签发的那一次出现。', en: 'Issue API keys, subscribe to event pushes and inspect deliveries. A key is shown in clear text only when it is issued.', 'zh-TW': '簽發 API 金鑰、訂閱事件推送、檢視投遞結果。金鑰明文只在簽發的那一次出現。', ja: 'API キーの発行、イベント配信の購読、配信結果の確認。キーの平文は発行時の一度だけ表示されます。', ko: 'API 키 발급, 이벤트 푸시 구독, 전송 결과 확인. 키 원문은 발급 시 한 번만 표시됩니다.', pt: 'Emita chaves de API, assine envios de eventos e inspecione entregas. A chave aparece em texto claro apenas ao ser emitida.', es: 'Emite claves de API, suscríbete a envíos de eventos e inspecciona las entregas. La clave se muestra en claro solo al emitirse.', fr: 'Émettez des clés d’API, abonnez-vous aux envois d’événements et inspectez les livraisons. La clé n’apparaît en clair qu’à son émission.', de: 'API-Schlüssel ausstellen, Ereignis-Pushes abonnieren und Zustellungen prüfen. Der Schlüssel erscheint nur bei der Ausstellung im Klartext.', it: 'Emetti chiavi API, iscriviti agli invii di eventi e controlla le consegne. La chiave appare in chiaro solo alla creazione.', ru: 'Выпускайте ключи API, подписывайтесь на рассылку событий и смотрите доставки. Ключ показывается открыто только при выпуске.', pl: 'Wydawaj klucze API, subskrybuj wysyłkę zdarzeń i sprawdzaj dostarczenia. Klucz w postaci jawnej pojawia się tylko przy wydaniu.', ar: 'أصدر مفاتيح API واشترك في دفع الأحداث وافحص عمليات التسليم. يظهر المفتاح نصًا صريحًا عند الإصدار فقط.', tr: 'API anahtarı üretin, olay gönderimlerine abone olun ve teslimatları inceleyin. Anahtar yalnızca üretildiği anda açık metin olarak görünür.', in: 'Terbitkan kunci API, langgani dorongan peristiwa, dan periksa pengiriman. Kunci tampil apa adanya hanya saat diterbitkan.' }),
  apiKeys: pick({ zh: 'API 密钥', en: 'API keys', 'zh-TW': 'API 金鑰', ja: 'API キー', ko: 'API 키', pt: 'Chaves de API', es: 'Claves de API', fr: 'Clés d’API', de: 'API-Schlüssel', it: 'Chiavi API', ru: 'Ключи API', pl: 'Klucze API', ar: 'مفاتيح API', tr: 'API anahtarları', in: 'Kunci API' }),
  name: pick({ zh: '名称', en: 'Name', 'zh-TW': '名稱', ja: '名前', ko: '이름', pt: 'Nome', es: 'Nombre', fr: 'Nom', de: 'Name', it: 'Nome', ru: 'Название', pl: 'Nazwa', ar: 'الاسم', tr: 'Ad', in: 'Nama' }),
  prefix: pick({ zh: '前缀', en: 'Prefix', 'zh-TW': '前綴', ja: '接頭辞', ko: '접두사', pt: 'Prefixo', es: 'Prefijo', fr: 'Préfixe', de: 'Präfix', it: 'Prefisso', ru: 'Префикс', pl: 'Prefiks', ar: 'البادئة', tr: 'Ön ek', in: 'Awalan' }),
  role: pick({ zh: '角色', en: 'Role', 'zh-TW': '角色', ja: 'ロール', ko: '역할', pt: 'Papel', es: 'Rol', fr: 'Rôle', de: 'Rolle', it: 'Ruolo', ru: 'Роль', pl: 'Rola', ar: 'الدور', tr: 'Rol', in: 'Peran' }),
  rateLimit: pick({ zh: '限流(次/分钟)', en: 'Rate limit (per minute)', 'zh-TW': '限流(次/分鐘)', ja: 'レート制限(毎分)', ko: '속도 제한(분당)', pt: 'Limite (por minuto)', es: 'Límite (por minuto)', fr: 'Débit (par minute)', de: 'Ratenlimit (pro Minute)', it: 'Limite (al minuto)', ru: 'Лимит (в минуту)', pl: 'Limit (na minutę)', ar: 'حد المعدل (بالدقيقة)', tr: 'Hız sınırı (dakikada)', in: 'Batas laju (per menit)' }),
  expires: pick({ zh: '到期', en: 'Expires', 'zh-TW': '到期', ja: '有効期限', ko: '만료', pt: 'Expira', es: 'Caduca', fr: 'Expire', de: 'Läuft ab', it: 'Scade', ru: 'Истекает', pl: 'Wygasa', ar: 'ينتهي', tr: 'Bitiş', in: 'Kedaluwarsa' }),
  noExpiry: pick({ zh: '不过期', en: 'No expiry', 'zh-TW': '不過期', ja: '無期限', ko: '만료 없음', pt: 'Sem expiração', es: 'Sin caducidad', fr: 'Sans expiration', de: 'Kein Ablauf', it: 'Senza scadenza', ru: 'Без срока', pl: 'Bez wygaśnięcia', ar: 'بلا انتهاء', tr: 'Süresiz', in: 'Tanpa kedaluwarsa' }),
  lastUsed: pick({ zh: '最近使用', en: 'Last used', 'zh-TW': '最近使用', ja: '最終利用', ko: '최근 사용', pt: 'Último uso', es: 'Último uso', fr: 'Dernière utilisation', de: 'Zuletzt genutzt', it: 'Ultimo uso', ru: 'Последнее использование', pl: 'Ostatnie użycie', ar: 'آخر استخدام', tr: 'Son kullanım', in: 'Terakhir dipakai' }),
  never: pick({ zh: '从未', en: 'Never', 'zh-TW': '從未', ja: 'なし', ko: '없음', pt: 'Nunca', es: 'Nunca', fr: 'Jamais', de: 'Nie', it: 'Mai', ru: 'Никогда', pl: 'Nigdy', ar: 'أبدًا', tr: 'Hiç', in: 'Belum pernah' }),
  status: pick({ zh: '状态', en: 'Status', 'zh-TW': '狀態', ja: '状態', ko: '상태', pt: 'Status', es: 'Estado', fr: 'Statut', de: 'Status', it: 'Stato', ru: 'Статус', pl: 'Status', ar: 'الحالة', tr: 'Durum', in: 'Status' }),
  actions: pick({ zh: '操作', en: 'Actions', 'zh-TW': '操作', ja: '操作', ko: '작업', pt: 'Ações', es: 'Acciones', fr: 'Actions', de: 'Aktionen', it: 'Azioni', ru: 'Действия', pl: 'Działania', ar: 'الإجراءات', tr: 'İşlemler', in: 'Tindakan' }),
  active: pick({ zh: '启用中', en: 'Active', 'zh-TW': '啟用中', ja: '有効', ko: '활성', pt: 'Ativa', es: 'Activa', fr: 'Active', de: 'Aktiv', it: 'Attiva', ru: 'Активен', pl: 'Aktywny', ar: 'نشط', tr: 'Etkin', in: 'Aktif' }),
  inactive: pick({ zh: '已停用', en: 'Disabled', 'zh-TW': '已停用', ja: '停止中', ko: '비활성', pt: 'Desativada', es: 'Desactivada', fr: 'Désactivée', de: 'Deaktiviert', it: 'Disattivata', ru: 'Отключён', pl: 'Wyłączony', ar: 'معطّل', tr: 'Devre dışı', in: 'Nonaktif' }),
  issue: pick({ zh: '签发密钥', en: 'Issue a key', 'zh-TW': '簽發金鑰', ja: 'キーを発行', ko: '키 발급', pt: 'Emitir chave', es: 'Emitir clave', fr: 'Émettre une clé', de: 'Schlüssel ausstellen', it: 'Emetti chiave', ru: 'Выпустить ключ', pl: 'Wydaj klucz', ar: 'إصدار مفتاح', tr: 'Anahtar üret', in: 'Terbitkan kunci' }),
  secretOnce: pick({ zh: '密钥明文(只显示这一次,离开这一页就取不回来):', en: 'Secret in clear text (shown once; leaving this page loses it):', 'zh-TW': '金鑰明文(只顯示這一次,離開這一頁就取不回來):', ja: '平文のシークレット(表示は今回のみ。ページを離れると取り戻せません):', ko: '평문 시크릿(한 번만 표시되며 페이지를 떠나면 되찾을 수 없습니다):', pt: 'Segredo em texto claro (exibido uma vez; sair da página o perde):', es: 'Secreto en claro (se muestra una vez; al salir de la página se pierde):', fr: 'Secret en clair (affiché une seule fois ; quitter la page le perd) :', de: 'Geheimnis im Klartext (wird einmal angezeigt; beim Verlassen der Seite verloren):', it: 'Segreto in chiaro (mostrato una sola volta; lasciando la pagina si perde):', ru: 'Секрет открытым текстом (показывается один раз; уход со страницы теряет его):', pl: 'Sekret jawnym tekstem (pokazany raz; opuszczenie strony go traci):', ar: 'السر بنص صريح (يُعرض مرة واحدة؛ مغادرة الصفحة تفقده):', tr: 'Açık metin gizli anahtar (bir kez gösterilir; sayfadan ayrılınca kaybolur):', in: 'Rahasia dalam teks biasa (ditampilkan sekali; meninggalkan halaman menghilangkannya):' }),
  copy: pick({ zh: '复制', en: 'Copy', 'zh-TW': '複製', ja: 'コピー', ko: '복사', pt: 'Copiar', es: 'Copiar', fr: 'Copier', de: 'Kopieren', it: 'Copia', ru: 'Копировать', pl: 'Kopiuj', ar: 'نسخ', tr: 'Kopyala', in: 'Salin' }),
  copied: pick({ zh: '已复制', en: 'Copied', 'zh-TW': '已複製', ja: 'コピーしました', ko: '복사됨', pt: 'Copiado', es: 'Copiado', fr: 'Copié', de: 'Kopiert', it: 'Copiato', ru: 'Скопировано', pl: 'Skopiowano', ar: 'تم النسخ', tr: 'Kopyalandı', in: 'Tersalin' }),
  disable: pick({ zh: '停用', en: 'Disable', 'zh-TW': '停用', ja: '停止', ko: '비활성화', pt: 'Desativar', es: 'Desactivar', fr: 'Désactiver', de: 'Deaktivieren', it: 'Disattiva', ru: 'Отключить', pl: 'Wyłącz', ar: 'تعطيل', tr: 'Devre dışı bırak', in: 'Nonaktifkan' }),
  enable: pick({ zh: '启用', en: 'Enable', 'zh-TW': '啟用', ja: '有効化', ko: '활성화', pt: 'Ativar', es: 'Activar', fr: 'Activer', de: 'Aktivieren', it: 'Attiva', ru: 'Включить', pl: 'Włącz', ar: 'تفعيل', tr: 'Etkinleştir', in: 'Aktifkan' }),
  remove: pick({ zh: '删除', en: 'Delete', 'zh-TW': '刪除', ja: '削除', ko: '삭제', pt: 'Excluir', es: 'Eliminar', fr: 'Supprimer', de: 'Löschen', it: 'Elimina', ru: 'Удалить', pl: 'Usuń', ar: 'حذف', tr: 'Sil', in: 'Hapus' }),
  confirmRemoveKey: pick({ zh: '删除这把密钥?用它调用的集成会立刻收到 401。', en: 'Delete this key? Integrations using it start getting 401 at once.', 'zh-TW': '刪除這把金鑰?用它呼叫的整合會立刻收到 401。', ja: 'このキーを削除しますか? これを使う連携は直ちに 401 を受け取ります。', ko: '이 키를 삭제할까요? 이 키를 쓰는 연동은 즉시 401을 받습니다.', pt: 'Excluir esta chave? Integrações que a usam passam a receber 401 imediatamente.', es: '¿Eliminar esta clave? Las integraciones que la usan recibirán 401 de inmediato.', fr: 'Supprimer cette clé ? Les intégrations qui l’utilisent recevront aussitôt un 401.', de: 'Diesen Schlüssel löschen? Integrationen damit erhalten sofort 401.', it: 'Eliminare questa chiave? Le integrazioni che la usano riceveranno subito 401.', ru: 'Удалить этот ключ? Интеграции с ним сразу начнут получать 401.', pl: 'Usunąć ten klucz? Integracje z niego korzystające od razu dostaną 401.', ar: 'حذف هذا المفتاح؟ ستتلقى التكاملات التي تستخدمه رمز 401 فورًا.', tr: 'Bu anahtar silinsin mi? Onu kullanan entegrasyonlar hemen 401 alır.', in: 'Hapus kunci ini? Integrasi yang memakainya langsung menerima 401.' }),
  emptyKeys: pick({ zh: '还没有 API 密钥。', en: 'No API keys yet.', 'zh-TW': '還沒有 API 金鑰。', ja: 'API キーはまだありません。', ko: '아직 API 키가 없습니다.', pt: 'Ainda não há chaves de API.', es: 'Aún no hay claves de API.', fr: 'Aucune clé d’API pour l’instant.', de: 'Noch keine API-Schlüssel.', it: 'Nessuna chiave API ancora.', ru: 'Ключей API пока нет.', pl: 'Brak kluczy API.', ar: 'لا توجد مفاتيح API بعد.', tr: 'Henüz API anahtarı yok.', in: 'Belum ada kunci API.' }),
  webhooks: pick({ zh: 'Webhook 订阅', en: 'Webhooks', 'zh-TW': 'Webhook 訂閱', ja: 'Webhook', ko: '웹훅', pt: 'Webhooks', es: 'Webhooks', fr: 'Webhooks', de: 'Webhooks', it: 'Webhook', ru: 'Вебхуки', pl: 'Webhooki', ar: 'خطافات الويب', tr: 'Webhook’lar', in: 'Webhook' }),
  url: pick({ zh: '接收地址', en: 'Endpoint URL', 'zh-TW': '接收位址', ja: '受信 URL', ko: '수신 URL', pt: 'URL de destino', es: 'URL de destino', fr: 'URL de réception', de: 'Empfangs-URL', it: 'URL di destinazione', ru: 'Адрес приёмника', pl: 'Adres odbiorczy', ar: 'عنوان الاستقبال', tr: 'Alıcı adresi', in: 'URL penerima' }),
  events: pick({ zh: '事件过滤(逗号分隔,* 为全部)', en: 'Event filter (comma separated, * for all)', 'zh-TW': '事件過濾(逗號分隔,* 為全部)', ja: 'イベント絞り込み(カンマ区切り、* ですべて)', ko: '이벤트 필터(쉼표 구분, * 는 전체)', pt: 'Filtro de eventos (separado por vírgulas, * para todos)', es: 'Filtro de eventos (separado por comas, * para todos)', fr: 'Filtre d’événements (séparés par des virgules, * pour tous)', de: 'Ereignisfilter (kommagetrennt, * für alle)', it: 'Filtro eventi (separati da virgole, * per tutti)', ru: 'Фильтр событий (через запятую, * — все)', pl: 'Filtr zdarzeń (po przecinku, * to wszystkie)', ar: 'مرشّح الأحداث (مفصول بفواصل، * للكل)', tr: 'Olay filtresi (virgülle ayrılmış, tümü için *)', in: 'Filter peristiwa (dipisah koma, * untuk semua)' }),
  secret: pick({ zh: '签名密钥(留空则沿用或自动生成)', en: 'Signing secret (blank keeps or generates one)', 'zh-TW': '簽章金鑰(留空則沿用或自動產生)', ja: '署名シークレット(空欄なら維持または自動生成)', ko: '서명 시크릿(비우면 유지하거나 자동 생성)', pt: 'Segredo de assinatura (em branco mantém ou gera um)', es: 'Secreto de firma (en blanco conserva o genera uno)', fr: 'Secret de signature (vide : conservé ou généré)', de: 'Signaturgeheimnis (leer behält oder erzeugt eines)', it: 'Segreto di firma (vuoto mantiene o ne genera uno)', ru: 'Секрет подписи (пусто — сохранить или создать)', pl: 'Sekret podpisu (puste zachowuje lub generuje)', ar: 'سر التوقيع (اتركه فارغًا للإبقاء أو التوليد)', tr: 'İmza gizli anahtarı (boş bırakılırsa korunur veya üretilir)', in: 'Rahasia tanda tangan (kosong berarti dipertahankan atau dibuat)' }),
  save: pick({ zh: '保存订阅', en: 'Save webhook', 'zh-TW': '儲存訂閱', ja: '購読を保存', ko: '구독 저장', pt: 'Salvar webhook', es: 'Guardar webhook', fr: 'Enregistrer le webhook', de: 'Webhook speichern', it: 'Salva webhook', ru: 'Сохранить вебхук', pl: 'Zapisz webhook', ar: 'حفظ الاشتراك', tr: 'Webhook’u kaydet', in: 'Simpan webhook' }),
  test: pick({ zh: '测试投递', en: 'Send a test', 'zh-TW': '測試投遞', ja: 'テスト送信', ko: '테스트 전송', pt: 'Enviar teste', es: 'Enviar prueba', fr: 'Envoyer un test', de: 'Test senden', it: 'Invia test', ru: 'Отправить тест', pl: 'Wyślij test', ar: 'إرسال اختبار', tr: 'Test gönder', in: 'Kirim uji' }),
  paused: pick({ zh: '连续失败已暂停', en: 'Paused after repeated failures', 'zh-TW': '連續失敗已暫停', ja: '連続失敗により一時停止', ko: '연속 실패로 일시 중지', pt: 'Pausado após falhas repetidas', es: 'Pausado tras fallos repetidos', fr: 'Suspendu après des échecs répétés', de: 'Nach wiederholten Fehlern pausiert', it: 'In pausa dopo errori ripetuti', ru: 'Приостановлен после серии ошибок', pl: 'Wstrzymany po serii błędów', ar: 'موقوف بعد إخفاقات متتالية', tr: 'Art arda hatalar sonrası duraklatıldı', in: 'Dijeda setelah gagal berulang' }),
  stale: pick({ zh: '密钥读不出来,请重新填写', en: 'The stored secret cannot be read; enter it again', 'zh-TW': '金鑰讀不出來,請重新填寫', ja: '保存されたシークレットを読めません。入力し直してください', ko: '저장된 시크릿을 읽을 수 없습니다. 다시 입력하세요', pt: 'O segredo salvo não pode ser lido; informe-o novamente', es: 'No se puede leer el secreto guardado; vuelve a introducirlo', fr: 'Le secret enregistré est illisible ; saisissez-le à nouveau', de: 'Das gespeicherte Geheimnis ist unlesbar; bitte erneut eingeben', it: 'Il segreto salvato non è leggibile; inseriscilo di nuovo', ru: 'Сохранённый секрет не читается — введите заново', pl: 'Zapisany sekret jest nieczytelny; wpisz go ponownie', ar: 'تعذّرت قراءة السر المخزّن؛ أعد إدخاله', tr: 'Kayıtlı gizli anahtar okunamıyor; yeniden girin', in: 'Rahasia tersimpan tidak terbaca; masukkan lagi' }),
  deliveries: pick({ zh: '投递日志', en: 'Delivery log', 'zh-TW': '投遞紀錄', ja: '配信ログ', ko: '전송 기록', pt: 'Registro de entregas', es: 'Registro de entregas', fr: 'Journal des livraisons', de: 'Zustellprotokoll', it: 'Registro consegne', ru: 'Журнал доставок', pl: 'Dziennik dostarczeń', ar: 'سجل التسليم', tr: 'Teslimat günlüğü', in: 'Log pengiriman' }),
  event: pick({ zh: '事件', en: 'Event', 'zh-TW': '事件', ja: 'イベント', ko: '이벤트', pt: 'Evento', es: 'Evento', fr: 'Événement', de: 'Ereignis', it: 'Evento', ru: 'Событие', pl: 'Zdarzenie', ar: 'الحدث', tr: 'Olay', in: 'Peristiwa' }),
  httpStatus: pick({ zh: '状态码', en: 'HTTP status', 'zh-TW': '狀態碼', ja: 'HTTP ステータス', ko: 'HTTP 상태', pt: 'Status HTTP', es: 'Estado HTTP', fr: 'Statut HTTP', de: 'HTTP-Status', it: 'Stato HTTP', ru: 'Код HTTP', pl: 'Status HTTP', ar: 'حالة HTTP', tr: 'HTTP durumu', in: 'Status HTTP' }),
  attempts: pick({ zh: '尝试次数', en: 'Attempts', 'zh-TW': '嘗試次數', ja: '試行回数', ko: '시도 횟수', pt: 'Tentativas', es: 'Intentos', fr: 'Tentatives', de: 'Versuche', it: 'Tentativi', ru: 'Попытки', pl: 'Próby', ar: 'المحاولات', tr: 'Denemeler', in: 'Percobaan' }),
  time: pick({ zh: '时间', en: 'Time', 'zh-TW': '時間', ja: '時刻', ko: '시각', pt: 'Hora', es: 'Hora', fr: 'Heure', de: 'Zeit', it: 'Ora', ru: 'Время', pl: 'Czas', ar: 'الوقت', tr: 'Zaman', in: 'Waktu' }),
  replay: pick({ zh: '重放', en: 'Replay', 'zh-TW': '重放', ja: '再送', ko: '재전송', pt: 'Reenviar', es: 'Reenviar', fr: 'Rejouer', de: 'Erneut senden', it: 'Riesegui', ru: 'Повторить', pl: 'Powtórz', ar: 'إعادة الإرسال', tr: 'Yeniden gönder', in: 'Putar ulang' }),
  sweep: pick({ zh: '立即扫描', en: 'Scan now', 'zh-TW': '立即掃描', ja: '今すぐスキャン', ko: '지금 스캔', pt: 'Varrer agora', es: 'Escanear ahora', fr: 'Analyser maintenant', de: 'Jetzt scannen', it: 'Scansiona ora', ru: 'Сканировать сейчас', pl: 'Skanuj teraz', ar: 'افحص الآن', tr: 'Şimdi tara', in: 'Pindai sekarang' }),
  older: pick({ zh: '更早', en: 'Older', 'zh-TW': '更早', ja: '古い', ko: '이전', pt: 'Mais antigas', es: 'Más antiguas', fr: 'Plus anciennes', de: 'Ältere', it: 'Più vecchie', ru: 'Раньше', pl: 'Starsze', ar: 'أقدم', tr: 'Daha eski', in: 'Lebih lama' }),
  newer: pick({ zh: '更新', en: 'Newer', 'zh-TW': '更新', ja: '新しい', ko: '이후', pt: 'Mais recentes', es: 'Más recientes', fr: 'Plus récentes', de: 'Neuere', it: 'Più recenti', ru: 'Позже', pl: 'Nowsze', ar: 'أحدث', tr: 'Daha yeni', in: 'Lebih baru' }),
  emptyDeliveries: pick({ zh: '还没有投递记录。', en: 'No deliveries yet.', 'zh-TW': '還沒有投遞紀錄。', ja: '配信記録はまだありません。', ko: '아직 전송 기록이 없습니다.', pt: 'Ainda não há entregas.', es: 'Aún no hay entregas.', fr: 'Aucune livraison pour l’instant.', de: 'Noch keine Zustellungen.', it: 'Nessuna consegna ancora.', ru: 'Доставок пока нет.', pl: 'Brak dostarczeń.', ar: 'لا توجد عمليات تسليم بعد.', tr: 'Henüz teslimat yok.', in: 'Belum ada pengiriman.' }),
  rest: pick({ zh: 'REST 用法', en: 'REST usage', 'zh-TW': 'REST 用法', ja: 'REST の使い方', ko: 'REST 사용법', pt: 'Uso da REST', es: 'Uso de REST', fr: 'Utilisation REST', de: 'REST-Nutzung', it: 'Uso REST', ru: 'Использование REST', pl: 'Użycie REST', ar: 'استخدام REST', tr: 'REST kullanımı', in: 'Pemakaian REST' }),
  restIntro: pick({ zh: '带上密钥的 Bearer 头即可读写实体;每把密钥按它绑定的角色授权,并各自限流。', en: 'Send the key as a Bearer header to read and write entities; each key is authorised by the role bound to it and rate limited on its own.', 'zh-TW': '帶上金鑰的 Bearer 標頭即可讀寫實體;每把金鑰按它綁定的角色授權,並各自限流。', ja: 'キーを Bearer ヘッダーで送るとエンティティを読み書きできます。各キーは紐づくロールで認可され、個別にレート制限されます。', ko: '키를 Bearer 헤더로 보내면 엔티티를 읽고 쓸 수 있습니다. 각 키는 연결된 역할로 인가되며 개별적으로 속도 제한됩니다.', pt: 'Envie a chave como cabeçalho Bearer para ler e gravar entidades; cada chave é autorizada pelo papel vinculado e limitada em separado.', es: 'Envía la clave como cabecera Bearer para leer y escribir entidades; cada clave se autoriza por el rol vinculado y tiene su propio límite.', fr: 'Envoyez la clé en en-tête Bearer pour lire et écrire des entités ; chaque clé est autorisée par le rôle qui lui est lié et limitée séparément.', de: 'Senden Sie den Schlüssel als Bearer-Header, um Entitäten zu lesen und zu schreiben; jeder Schlüssel wird über die gebundene Rolle autorisiert und einzeln begrenzt.', it: 'Invia la chiave come header Bearer per leggere e scrivere entità; ogni chiave è autorizzata dal ruolo collegato e limitata singolarmente.', ru: 'Передайте ключ в заголовке Bearer, чтобы читать и писать сущности; каждый ключ авторизуется своей ролью и лимитируется отдельно.', pl: 'Wyślij klucz w nagłówku Bearer, aby czytać i zapisywać encje; każdy klucz jest autoryzowany przypisaną rolą i limitowany osobno.', ar: 'أرسل المفتاح في ترويسة Bearer لقراءة الكيانات والكتابة إليها؛ كل مفتاح يُخوَّل بدوره المرتبط به ويُحدّ معدله على حدة.', tr: 'Varlıkları okumak ve yazmak için anahtarı Bearer başlığıyla gönderin; her anahtar bağlı olduğu rolle yetkilendirilir ve ayrı ayrı sınırlanır.', in: 'Kirim kunci sebagai header Bearer untuk membaca dan menulis entitas; setiap kunci diotorisasi oleh peran yang terikat dan dibatasi sendiri.' }),
};

type ApiKeyRow = {
  id: string; name: string; prefix: string; role: string; expiresAt: number | null;
  enabled: boolean; rateLimit: number; lastUsedAt: number | null; createdAt: number;
};
type WebhookRow = {
  id: string; name: string; url: string; events: string[]; enabled: boolean;
  failures: number; paused: boolean; stale?: boolean;
};
type DeliveryRow = {
  id: string; webhookId: string; event: string; status: 'pending' | 'delivered' | 'failed';
  attempts: number; responseStatus: number | null; responseSummary: string | null; createdAt: number;
};
type RoleOption = { id: string; label: string };

function stamp(value: number | null | undefined): string {
  if (!value) return COPY.never;
  return new Date(value).toLocaleString(CONTRACT.locale ?? undefined);
}

function OneTimeSecret({ label, value, copied, onCopy }: { label: string; value: string; copied: string | null; onCopy: (value: string) => void }) {
  return (
    <div role="status" data-one-time-secret className={cn(SURFACE_RADIUS, 'border border-primary/40 bg-primary/5 p-3 text-sm')}>
      <p className="font-medium">{label}</p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <code className="min-w-0 flex-1 break-all rounded-md bg-background px-2 py-1.5 text-xs">{value}</code>
        <button type="button" data-business-utility="copy-secret" className={SECONDARY_ACTION} onClick={() => onCopy(value)}>
          {copied === value ? COPY.copied : COPY.copy}
        </button>
      </div>
    </div>
  );
}

export function DeveloperAdminSection(): JSX.Element | null {
  const utils = trpc.useUtils();
  const { permissions } = useActor();
  const status = trpc.manusDomain.developerStatus.useQuery(undefined, { staleTime: 30_000, retry: false });
  const administrator = status.data?.admin === true;
  const keys = trpc.manusDomain.apiKeysList.useQuery(undefined, { enabled: administrator });
  const hooks = trpc.manusDomain.webhooksList.useQuery(undefined, { enabled: administrator });
  const [cursor, setCursor] = useState<string | null>(null);
  const [trail, setTrail] = useState<string[]>([]);
  const deliveries = trpc.manusDomain.webhooksDeliveries.useQuery(
    { limit: 20, ...(cursor ? { cursor } : {}) }, { enabled: administrator },
  );

  const refreshKeys = () => utils.manusDomain.apiKeysList.invalidate();
  const refreshHooks = () => Promise.all([
    utils.manusDomain.webhooksList.invalidate(), utils.manusDomain.webhooksDeliveries.invalidate(),
  ]);
  const [problem, setProblem] = useState<string | null>(null);
  const fail = (error: { message: string }) => setProblem(error.message);

  const createKey = trpc.manusDomain.apiKeysCreate.useMutation({ onSuccess: () => { void refreshKeys(); } });
  const updateKey = trpc.manusDomain.apiKeysUpdate.useMutation({ onSuccess: () => { void refreshKeys(); } });
  const deleteKey = trpc.manusDomain.apiKeysDelete.useMutation({ onSuccess: () => { void refreshKeys(); } });
  const saveHook = trpc.manusDomain.webhooksSave.useMutation({ onSuccess: () => { void refreshHooks(); } });
  const deleteHook = trpc.manusDomain.webhooksDelete.useMutation({ onSuccess: () => { void refreshHooks(); } });
  const testHook = trpc.manusDomain.webhooksTest.useMutation({ onSuccess: () => { void refreshHooks(); } });
  const replay = trpc.manusDomain.webhooksReplay.useMutation({ onSuccess: () => { void refreshHooks(); } });
  const sweep = trpc.manusDomain.webhooksSweep.useMutation({ onSuccess: () => { void refreshHooks(); } });

  const [keyName, setKeyName] = useState('');
  const [keyRole, setKeyRole] = useState('');
  const [keyExpiry, setKeyExpiry] = useState('');
  const [keyRate, setKeyRate] = useState('');
  const [keySecret, setKeySecret] = useState<{ name: string; secret: string } | null>(null);
  const [hookUrl, setHookUrl] = useState('');
  const [hookName, setHookName] = useState('');
  const [hookEvents, setHookEvents] = useState('*');
  const [hookSecret, setHookSecret] = useState('');
  const [hookReveal, setHookReveal] = useState<{ name: string; secret: string } | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  if (!administrator) return null;

  const copy = (value: string) => {
    const done = () => { setCopied(value); window.setTimeout(() => setCopied(current => (current === value ? null : current)), 2000); };
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(value).then(done, done);
    else done();
  };

  const roles = (keys.data?.roles ?? []) as RoleOption[];
  const chosenRole = keyRole || roles[0]?.id || '';
  const rows = (keys.data?.keys ?? []) as ApiKeyRow[];
  const subscriptions = (hooks.data?.webhooks ?? []) as WebhookRow[];
  const catalogue = (hooks.data?.events ?? []) as string[];
  const log = (deliveries.data?.deliveries ?? []) as DeliveryRow[];
  const nextCursor = (deliveries.data?.nextCursor ?? null) as string | null;

  const restBase = (status.data?.restBase as string | undefined) ?? '/api/v1';
  const readable = CONTRACT.entities.find(entity => permissions[entity.name]?.canRead) ?? CONTRACT.entities[0];
  const origin = typeof window === 'undefined' ? '' : window.location.origin;
  const curl = `curl -H "Authorization: Bearer mk_…" ${origin}${restBase}/${readable?.name ?? 'Entity'}`;

  function submitKey(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!keyName.trim() || !chosenRole) return;
    setProblem(null);
    const expiresAt = keyExpiry ? new Date(`${keyExpiry}T23:59:59`).getTime() : null;
    const rateLimit = Number(keyRate);
    createKey.mutate({
      name: keyName.trim(), role: chosenRole, expiresAt,
      ...(Number.isFinite(rateLimit) && rateLimit >= 1 ? { rateLimit: Math.floor(rateLimit) } : {}),
    }, {
      onSuccess: result => {
        setKeySecret({ name: result.key.name as string, secret: result.secret as string });
        setKeyName(''); setKeyExpiry(''); setKeyRate('');
      },
      onError: fail,
    });
  }

  function submitHook(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!hookUrl.trim()) return;
    setProblem(null);
    saveHook.mutate({
      name: hookName.trim(), url: hookUrl.trim(),
      events: hookEvents.split(',').map(part => part.trim()).filter(Boolean),
      ...(hookSecret.trim() ? { secret: hookSecret.trim() } : {}),
    }, {
      onSuccess: result => {
        if (result.secret) setHookReveal({ name: result.webhook.name as string, secret: result.secret as string });
        setHookUrl(''); setHookName(''); setHookSecret('');
      },
      onError: fail,
    });
  }

  return (
    <section data-developer-admin aria-labelledby="developer-admin-title" className="space-y-6">
      <div>
        <h2 id="developer-admin-title" className={TITLE_SECTION}>{COPY.title}</h2>
        <p className={cn(BODY_MUTED, 'mt-1')}>{COPY.intro}</p>
      </div>
      {problem && <p role="alert" className="text-sm text-destructive">{problem}</p>}

      <div className="space-y-3" data-api-keys>
        <h3 className={TITLE_CARD}>{COPY.apiKeys}</h3>
        <form onSubmit={submitKey} className={cn(SURFACE, 'grid gap-3 p-4 sm:grid-cols-[1fr_1fr_auto_auto_auto] sm:items-end')}>
          <label className="grid gap-1 text-sm">
            <span className="font-medium">{COPY.name}</span>
            <input name="apiKeyName" type="text" value={keyName} onChange={event => setKeyName(event.target.value)} className={FIELD} />
          </label>
          <label className="grid gap-1 text-sm">
            <span className="font-medium">{COPY.role}</span>
            <select name="apiKeyRole" value={chosenRole} onChange={event => setKeyRole(event.target.value)} className={FIELD}>
              {roles.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
            </select>
          </label>
          <label className="grid gap-1 text-sm">
            <span className="font-medium">{COPY.expires}</span>
            <input name="apiKeyExpiry" type="date" value={keyExpiry} onChange={event => setKeyExpiry(event.target.value)} className={cn(FIELD, 'w-auto')} />
          </label>
          <label className="grid gap-1 text-sm">
            <span className="font-medium">{COPY.rateLimit}</span>
            <input name="apiKeyRate" type="number" min="1" inputMode="numeric" placeholder={String(keys.data?.defaultRateLimit ?? 600)} value={keyRate} onChange={event => setKeyRate(event.target.value)} className={cn(FIELD, 'w-28')} />
          </label>
          <button type="submit" data-business-utility="issue-api-key" className={PRIMARY_ACTION}>
            <Plus className="size-4" aria-hidden="true" />{COPY.issue}
          </button>
        </form>

        {keySecret && (
          <OneTimeSecret label={`${keySecret.name} — ${COPY.secretOnce}`} value={keySecret.secret} copied={copied} onCopy={copy} />
        )}

        {rows.length === 0 ? (
          <p className={BODY_MUTED} data-empty-state>{COPY.emptyKeys}</p>
        ) : (
          <div className={cn(SURFACE, 'overflow-x-auto')}>
            <table className="w-full text-sm" data-api-keys-table>
              <thead>
                <tr className={cn(TABLE_HEAD_ROW, '[&_th]:px-3 [&_th]:text-start')}>
                  <th>{COPY.name}</th>
                  <th>{COPY.prefix}</th>
                  <th>{COPY.role}</th>
                  <th>{COPY.rateLimit}</th>
                  <th>{COPY.expires}</th>
                  <th>{COPY.lastUsed}</th>
                  <th>{COPY.status}</th>
                  <th>{COPY.actions}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(key => (
                  <tr key={key.id} data-api-key={key.id} className="border-t align-middle [&_td]:px-3 [&_td]:py-2">
                    <td>{key.name}</td>
                    <td><code className="text-xs">{key.prefix}</code></td>
                    <td>{roles.find(option => option.id === key.role)?.label ?? key.role}</td>
                    <td className="tabular-nums">{key.rateLimit}</td>
                    <td>{key.expiresAt ? stamp(key.expiresAt) : COPY.noExpiry}</td>
                    <td>{stamp(key.lastUsedAt)}</td>
                    <td>
                      <span className={cn(STATUS_CHIP, key.enabled ? 'border-primary/40 text-primary' : 'text-muted-foreground')}>
                        {key.enabled ? COPY.active : COPY.inactive}
                      </span>
                    </td>
                    <td>
                      <div className="flex flex-wrap gap-1">
                        <button
                          type="button"
                          data-business-utility="toggle-api-key"
                          className={QUIET_ACTION}
                          onClick={() => updateKey.mutate({ id: key.id, enabled: !key.enabled }, { onError: fail })}
                        >
                          <KeyRound className="size-4" aria-hidden="true" />{key.enabled ? COPY.disable : COPY.enable}
                        </button>
                        <button
                          type="button"
                          data-business-utility="delete-api-key"
                          className={QUIET_DESTRUCTIVE}
                          onClick={async () => {
                            if (!await requestConfirm(COPY.confirmRemoveKey, 'delete')) return;
                            deleteKey.mutate({ id: key.id }, { onError: fail });
                          }}
                        >
                          <Trash2 className="size-4" aria-hidden="true" />{COPY.remove}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="space-y-3" data-webhooks>
        <h3 className={TITLE_CARD}>{COPY.webhooks}</h3>
        <form onSubmit={submitHook} className={cn(SURFACE, 'grid gap-3 p-4 sm:grid-cols-2 sm:items-end')}>
          <label className="grid gap-1 text-sm">
            <span className="font-medium">{COPY.url}</span>
            <input name="webhookUrl" type="url" inputMode="url" value={hookUrl} onChange={event => setHookUrl(event.target.value)} className={FIELD} />
          </label>
          <label className="grid gap-1 text-sm">
            <span className="font-medium">{COPY.name}</span>
            <input name="webhookName" type="text" value={hookName} onChange={event => setHookName(event.target.value)} className={FIELD} />
          </label>
          <label className="grid gap-1 text-sm">
            <span className="font-medium">{COPY.events}</span>
            <input name="webhookEvents" type="text" list="webhook-event-catalogue" value={hookEvents} onChange={event => setHookEvents(event.target.value)} className={FIELD} />
            <datalist id="webhook-event-catalogue">
              {catalogue.map(option => <option key={option} value={option} />)}
            </datalist>
          </label>
          <label className="grid gap-1 text-sm">
            <span className="font-medium">{COPY.secret}</span>
            <input name="webhookSecret" type="password" autoComplete="off" value={hookSecret} onChange={event => setHookSecret(event.target.value)} className={FIELD} />
          </label>
          <button type="submit" data-business-utility="save-webhook" className={cn(PRIMARY_ACTION, 'sm:col-span-2 sm:justify-self-start')}>
            <Webhook className="size-4" aria-hidden="true" />{COPY.save}
          </button>
        </form>

        {hookReveal && (
          <OneTimeSecret label={`${hookReveal.name} — ${COPY.secretOnce}`} value={hookReveal.secret} copied={copied} onCopy={copy} />
        )}

        <div className="grid gap-2">
          {subscriptions.map(hook => (
            <article key={hook.id} data-webhook={hook.id} className={cn(SURFACE, 'flex flex-wrap items-center gap-2 p-3 text-sm')}>
              <div className="min-w-0 flex-1">
                <p className="font-medium">{hook.name}</p>
                <p className={cn(BODY_MUTED, 'break-all')}>{hook.url}</p>
                <p className={BODY_MUTED}>{hook.events.join(', ')}</p>
              </div>
              <span className={cn(STATUS_CHIP, hook.enabled ? 'border-primary/40 text-primary' : 'text-muted-foreground')}>
                {hook.enabled ? COPY.active : COPY.inactive}
              </span>
              {hook.paused && <span className={cn(STATUS_CHIP, 'text-destructive')}>{COPY.paused}</span>}
              {hook.stale && <span className={cn(STATUS_CHIP, 'text-destructive')}>{COPY.stale}</span>}
              <button
                type="button"
                data-business-utility="test-webhook"
                className={QUIET_ACTION}
                onClick={() => testHook.mutate({ id: hook.id }, { onError: fail })}
              >
                <Send className="size-4" aria-hidden="true" />{COPY.test}
              </button>
              <button
                type="button"
                data-business-utility="toggle-webhook"
                className={QUIET_ACTION}
                onClick={() => saveHook.mutate({ id: hook.id, name: hook.name, url: hook.url, events: hook.events, enabled: !hook.enabled }, { onError: fail })}
              >
                {hook.enabled ? COPY.disable : COPY.enable}
              </button>
              <button
                type="button"
                data-business-utility="delete-webhook"
                className={QUIET_DESTRUCTIVE}
                onClick={async () => {
                  if (!await requestConfirm(COPY.confirmRemoveKey, 'delete')) return;
                  deleteHook.mutate({ id: hook.id }, { onError: fail });
                }}
              >
                <Trash2 className="size-4" aria-hidden="true" />{COPY.remove}
              </button>
            </article>
          ))}
        </div>
      </div>

      <div className="space-y-3" data-webhook-deliveries>
        <div className="flex flex-wrap items-center gap-2">
          <h3 className={cn(TITLE_CARD, 'flex-1')}>{COPY.deliveries}</h3>
          <button type="button" data-business-utility="sweep-webhooks" className={QUIET_ACTION} onClick={() => sweep.mutate(undefined, { onError: fail })}>
            <RefreshCw className="size-4" aria-hidden="true" />{COPY.sweep}
          </button>
        </div>
        {log.length === 0 ? (
          <p className={BODY_MUTED} data-empty-state>{COPY.emptyDeliveries}</p>
        ) : (
          <div className={cn(SURFACE, 'overflow-x-auto')}>
            <table className="w-full text-sm" data-deliveries-table>
              <thead>
                <tr className={cn(TABLE_HEAD_ROW, '[&_th]:px-3 [&_th]:text-start')}>
                  <th>{COPY.event}</th>
                  <th>{COPY.status}</th>
                  <th>{COPY.httpStatus}</th>
                  <th>{COPY.attempts}</th>
                  <th>{COPY.time}</th>
                  <th>{COPY.actions}</th>
                </tr>
              </thead>
              <tbody>
                {log.map(delivery => (
                  <tr key={delivery.id} data-delivery={delivery.id} data-delivery-status={delivery.status} className="border-t align-middle [&_td]:px-3 [&_td]:py-2">
                    <td className="break-all">{delivery.event}</td>
                    <td>
                      <span className={cn(STATUS_CHIP, delivery.status === 'failed' ? 'text-destructive' : delivery.status === 'delivered' ? 'border-primary/40 text-primary' : 'text-muted-foreground')}>
                        {delivery.status}
                      </span>
                    </td>
                    <td className="tabular-nums">{delivery.responseStatus ?? '—'}</td>
                    <td className="tabular-nums">{delivery.attempts}</td>
                    <td>{stamp(delivery.createdAt)}</td>
                    <td>
                      <button
                        type="button"
                        data-business-utility="replay-delivery"
                        className={QUIET_ACTION}
                        onClick={() => replay.mutate({ deliveryId: delivery.id }, { onError: fail })}
                      >
                        <RefreshCw className="size-4" aria-hidden="true" />{COPY.replay}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          {trail.length > 0 && (
            <button
              type="button"
              data-business-utility="deliveries-newer"
              className={QUIET_ACTION}
              onClick={() => { const next = [...trail]; const back = next.pop() ?? null; setTrail(next); setCursor(back === '' ? null : back); }}
            >
              {COPY.newer}
            </button>
          )}
          {nextCursor && (
            <button
              type="button"
              data-business-utility="deliveries-older"
              className={QUIET_ACTION}
              onClick={() => { setTrail(current => [...current, cursor ?? '']); setCursor(nextCursor); }}
            >
              {COPY.older}
            </button>
          )}
        </div>
      </div>

      <div className="space-y-2" data-rest-usage>
        <h3 className={TITLE_CARD}>{COPY.rest}</h3>
        <p className={BODY_MUTED}>{COPY.restIntro}</p>
        <p className={BODY_MUTED}><code className="rounded-md bg-muted px-1.5 py-0.5 text-xs">{origin}{restBase}</code></p>
        <div className="flex flex-wrap items-center gap-2">
          <code data-rest-example className="min-w-0 flex-1 break-all rounded-md bg-muted px-2 py-1.5 text-xs">{curl}</code>
          <button type="button" data-business-utility="copy-curl" className={SECONDARY_ACTION} onClick={() => copy(curl)}>
            {copied === curl ? COPY.copied : COPY.copy}
          </button>
        </div>
      </div>
    </section>
  );
}
