// 数据助手 —— 有写权限的人才有的一个对话面板,用自然语言查、建、改、删、推进记录。
//
// 三条判据,和服务端 `assistant.ts` 的三条规矩一一对应:
//
// - **入口只画给能改数据的人。** `useActor().permissions` 里一个写动词都没有的角色(只读、
//   访客、未登录)连按钮都没有,不是灰掉 —— 灰掉的控件会让浏览器审计等到超时。服务端
//   `assistantStatus` 用同一条判据再答一次,前端的预筛只是省一次请求。
// - **每一次改动先给人看。** 服务端把写调用停在 `proposal` 上;这里画成一张确认卡,人点了
//   「执行」才走 `assistantExecute`,然后把结果作为工具消息追加、失效领域查询,再把对话交回
//   模型继续。拒绝也是一条工具消息,模型知道这件事没做成。
// - **key 是这个人自己的。** 设置页存到服务端(密文),读回来只有末四位;留空 key 保存等于
//   只改模型或地址。部署配了内置网关时不填也能用,面板上会写明用的是哪一份。
//
// 对话记录只在这个组件的 state 里,关掉面板就没了 —— 服务端不存对话,这是刻意的:记录正文
// 会进模型上下文,不该再多一份落在库里。
import { useEffect, useMemo, useRef, useState, type ClipboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { useActor, useInvalidateDomain, useRelationOptions, useWriteRecordBatch } from '@/business';
import type { FieldContract } from '@/business/types';
import { importableRows, parseDelimited, planImport, type ImportField } from './csv-import';
import { parseWorkbook } from './xlsx-import';
import { parseXlsxLite } from './xlsx-lite';
import { extractDocxText, extractPptxText } from './office-lite';
import { sha256OfDataUrl, withFileDigest, withFileName } from './upload-signature';
import { trpc } from '@/lib/trpc';
import { cn } from '@/lib/utils';
import { pick } from './copy';
import { CONTRACT } from './contract-i18n';
import { optionCopy } from './option-copy';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Streamdown } from 'streamdown';
import { DESTRUCTIVE_ACTION, FOCUS_RING, PRIMARY_ACTION, QUIET_ACTION, SECONDARY_ACTION } from './design-system';

type ToolCall = { id: string; name: string; arguments: Record<string, unknown> };
type Attachment =
  | { kind: 'image'; id: string; name: string; mime: string; dataUrl: string }
  | { kind: 'table'; id: string; name: string; header: string[]; sampleRows: string[][]; rowCount: number }
  | { kind: 'document'; id: string; name: string; text: string; truncated?: boolean }
  | { kind: 'file'; id: string; name: string; mime: 'application/pdf'; dataUrl: string };
/** 附件在气泡和待发区里的一行标签:表格带行数,文档带字数,其余只有名字。 */
function attachmentChip(item: Attachment): string {
  if (item.kind === 'table') return `${item.name} · ${COPY.rows.replace('{n}', String(item.rowCount))}`;
  if (item.kind === 'document') return `${item.name} · ${COPY.chars.replace('{n}', String(item.text.length))}${item.truncated ? ' …' : ''}`;
  return item.name;
}
/** 文档抽出的文字最多送这么多字给模型;再长就截断并说明。 */
const DOCUMENT_TEXT_LIMIT = 40_000;
type Skill = { id: string; name: string; description: string; body: string; enabled: boolean; allowedRoles: string[] };
type SkillsStatus =
  | { admin: true; skills: Skill[] }
  | { admin: false; skills: { id: string; name: string; description: string }[] };
type Message =
  | { role: 'user'; content: string; attachments?: Attachment[] }
  | { role: 'assistant'; content: string; toolCalls?: ToolCall[] }
  | { role: 'tool'; toolCallId: string; name: string; content: string };
type Proposal = {
  toolCallId: string;
  tool: 'create_record' | 'update_record' | 'delete_record' | 'transition_record' | 'run_action' | 'import_table' | 'mcp_call';
  entity: string;
  entityLabel: string;
  id?: string;
  data?: Record<string, unknown>;
  to?: string;
  actionId?: string;
  attachmentId?: string;
  mapping?: Record<string, string>;
  rowCount?: number;
  tableName?: string;
  mcpServer?: string;
  mcpTool?: string;
  mcpArgs?: Record<string, unknown>;
  recordName?: string;
  summary: string;
};
type McpServerView = { id: string; kind: 'http' | 'composio'; name: string; url: string; enabled: boolean; allowedRoles: string[]; headerNames: string[]; toolkits: string[]; scope: 'account' | 'product'; sessionCount: number; stale?: boolean };
type McpStatus =
  | { admin: true; servers: McpServerView[]; roles: { id: string; label: string }[] }
  | { admin: false; servers: { id: string; name: string }[] };

// 附件的正文留在浏览器里:整张表的行、图片可存的 data URL(带文件名与 SHA-256)。发给模型的只有
// 样本与 id;导入和「把图片存进字段」都在这里按 id 取回。刷新页面即失效,卡片会说明。
const TABLE_ROWS = new Map<string, { header: string[]; rows: string[][] }>();
const IMAGE_STORE = new Map<string, string>();
const ATTACHMENT_LIMIT = 4;
const FILE_LIMIT_BYTES = 5 * 1024 * 1024;
const PLACEHOLDER = /^\{\{attachment:([^}]+)\}\}$/u;
const newAttachmentId = () => `att-${Math.random().toString(36).slice(2, 8)}`;
// 下拉里「自定义」那一档的值。挑一个模型名不可能长成的样子,免得和真名字撞上。
// 设置弹窗的页签。
//
// 三节东西 —— 模型、技能、MCP 服务器 —— 此前叠在同一条竖直滚动里,模型那一节自己就有六个
// 字段两个按钮,于是在一台笔记本的高度上,下面两节整个在折下。用户的原话是「mcp plugin
// 等等配置呢」:功能在,而找不到就等于没有。
//
// 分页而不是把三节都收起来:`admin-settings.tsx` 上同一个问题已经是这么答的(六个页签,
// 同一个 `TAB_CONTROL` 形状),两处的答案该是同一个。页签本身把「这里还有另外两样东西」
// 写在了第一屏上,这正是折下那两节缺的。
//
// `FOCUS_RING` 直接写在 `className` 里,不经过本地常量:门读的是 `<button>` 开标签里的
// 字面量,看不进一个变量。
const SETTINGS_TAB = 'inline-flex min-h-11 items-center gap-2 rounded-md px-3 text-sm whitespace-nowrap '
  + 'transition-colors hover:bg-accent hover:text-accent-foreground';

const CUSTOM_MODEL = '\u0000custom';

type Preset = { id: string; label: string; protocol: 'openai' | 'anthropic'; baseUrl: string; model: string; models?: readonly string[]; customBaseUrl?: boolean };
type SettingsForm = { id?: string; name: string; provider: string; protocol: 'openai' | 'anthropic'; baseUrl: string; model: string; apiKey: string };
type Profile = { id: string; name: string; provider: string; protocol: 'openai' | 'anthropic'; baseUrl: string; model: string; keyHint: string; updatedAt: number; stale?: boolean };

const TOUCH_FLOOR = 'inline-flex items-center justify-center min-h-11 min-w-11 px-3 whitespace-nowrap';
// 消息下面那一排小动作(复制/编辑重发/删除):只有图标,鼠标悬浮或键盘聚焦到这条消息时才现身。
// 小而不细:仍有键盘焦点环;不占 44px 地板 —— 整个面板是 data-business-utility,浏览器 QA 不数它,
// 而对话里每条消息下面一排 44px 的按钮会把对话撑散。
const MESSAGE_ACTION = 'inline-flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-accent-foreground';
const MESSAGE_ACTIONS_ROW = 'flex h-7 gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100';
const ICON = { className: 'size-3.5', viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true as const };
const CopyIcon = () => <svg {...ICON}><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h10" /></svg>;
const CheckIcon = () => <svg {...ICON}><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>;
const EditIcon = () => <svg {...ICON}><path d="M4 20h4l10.5-10.5a2 2 0 0 0 0-2.8l-1.2-1.2a2 2 0 0 0-2.8 0L4 16v4z" /><path d="M13.5 6.5l4 4" /></svg>;
const ClipIcon = () => <svg {...ICON}><path d="M21 11.5l-8.5 8.5a5 5 0 0 1-7-7l9-9a3.3 3.3 0 0 1 4.7 4.7l-9 9a1.6 1.6 0 0 1-2.3-2.3l8-8" /></svg>;
const SendIcon = () => <svg {...ICON} className="size-4"><path d="M12 19V5" /><path d="M6 11l6-6 6 6" /></svg>;
const TrashIcon = () => <svg {...ICON}><path d="M4 7h16" /><path d="M10 11v6M14 11v6" /><path d="M6 7l1 13h10l1-13" /><path d="M9 7V4h6v3" /></svg>;
const FIELD = 'w-full min-w-0 rounded-md border bg-transparent px-2 py-1.5 text-sm ' + FOCUS_RING;

const COPY = {
  title: pick({ in: 'Asisten data', zh: '数据助手', 'zh-TW': '資料助手', ru: 'Помощник по данным', en: 'Data assistant', pl: 'Asystent danych', ja: 'データアシスタント', ko: '데이터 도우미', pt: 'Assistente de dados', es: 'Asistente de datos', fr: 'Assistant de données', de: 'Datenassistent', it: 'Assistente dati', ar: 'مساعد البيانات', tr: 'Veri asistanı' }),
  intro: pick({ in: 'Cari, buat, ubah, atau pindahkan data dengan bahasa biasa. Setiap perubahan dikonfirmasi dulu sebelum disimpan.', zh: '用一句话查找、新建、修改或推进记录。每一次改动都会先请你确认，再写入。', 'zh-TW': '用一句話查找、新建、修改或推進記錄。每一次改動都會先請你確認，再寫入。', ru: 'Ищите, создавайте, изменяйте и переводите записи обычным языком. Каждое изменение сначала показывается вам для подтверждения.', en: 'Find, create, change or move records in plain language. Every change is shown to you for confirmation before it is written.', pl: 'Wyszukuj, twórz, zmieniaj i przenoś rekordy zwykłym językiem. Każda zmiana jest najpierw pokazywana do potwierdzenia.', ja: '普通の言葉で記録を検索・作成・変更・移動できます。変更は保存前に必ず確認を求めます。', ko: '일상 언어로 기록을 찾고, 만들고, 바꾸고, 진행할 수 있습니다. 모든 변경은 저장 전에 확인을 요청합니다.', pt: 'Encontre, crie, altere ou mova registros em linguagem simples. Toda alteração é mostrada para confirmação antes de ser gravada.', es: 'Busca, crea, cambia o mueve registros en lenguaje natural. Cada cambio se muestra para confirmar antes de guardarse.', fr: 'Recherchez, créez, modifiez ou faites avancer des enregistrements en langage courant. Chaque modification vous est soumise avant d’être enregistrée.', de: 'Datensätze in normaler Sprache suchen, anlegen, ändern oder weiterschalten. Jede Änderung wird vor dem Speichern zur Bestätigung angezeigt.', it: 'Cerca, crea, modifica o sposta i record in linguaggio naturale. Ogni modifica viene mostrata per conferma prima di essere salvata.', ar: 'ابحث عن السجلات أو أنشئها أو عدّلها أو حرّكها بلغة عادية. يُعرض كل تغيير عليك للتأكيد قبل حفظه.', tr: 'Kayıtları günlük dille bulun, oluşturun, değiştirin veya ilerletin. Her değişiklik kaydedilmeden önce onayınıza sunulur.' }),
  chat: pick({ in: 'Percakapan', zh: '对话', 'zh-TW': '對話', ru: 'Диалог', en: 'Chat', pl: 'Rozmowa', ja: '会話', ko: '대화', pt: 'Conversa', es: 'Conversación', fr: 'Conversation', de: 'Unterhaltung', it: 'Conversazione', ar: 'المحادثة', tr: 'Sohbet' }),
  // 「助手设置」而不是「模型设置」:这扇门后面现在有三个页签 —— 模型、技能、MCP 服务器。
  // 叫它模型设置,是在门上写着里面只有一样东西,而用户找不到另外两样("mcp plugin 等等配置呢")。
  // 齿轮的 `aria-label`、弹窗标题、没配密钥时那句话里的按钮,四处读的都是这一个键。
  settings: pick({ in: 'Pengaturan asisten', zh: '助手设置', 'zh-TW': '助手設定', ru: 'Настройки помощника', en: 'Assistant settings', pl: 'Ustawienia asystenta', ja: 'アシスタント設定', ko: '어시스턴트 설정', pt: 'Configuracoes do assistente', es: 'Ajustes del asistente', fr: 'Parametres de l assistant', de: 'Assistent-Einstellungen', it: 'Impostazioni assistente', ar: 'إعدادات المساعد', tr: 'Asistan ayarlari' }),
  placeholder: pick({ in: 'Misalnya: cari pesanan minggu ini yang belum dibayar', zh: '例如：找出本周还没付款的订单', 'zh-TW': '例如：找出本週還沒付款的訂單', ru: 'Например: найди неоплаченные заказы за эту неделю', en: 'For example: find this week’s unpaid orders', pl: 'Na przykład: znajdź nieopłacone zamówienia z tego tygodnia', ja: '例：今週の未払いの注文を探して', ko: '예: 이번 주 미결제 주문을 찾아줘', pt: 'Por exemplo: encontre os pedidos não pagos desta semana', es: 'Por ejemplo: busca los pedidos sin pagar de esta semana', fr: 'Par exemple : trouve les commandes impayées de cette semaine', de: 'Zum Beispiel: finde die unbezahlten Bestellungen dieser Woche', it: 'Ad esempio: trova gli ordini non pagati di questa settimana', ar: 'مثال: اعثر على طلبات هذا الأسبوع غير المدفوعة', tr: 'Örneğin: bu haftanın ödenmemiş siparişlerini bul' }),
  enterHint: pick({ in: 'Enter kirim · Shift+Enter baris baru', zh: 'Enter 发送 · Shift+Enter 换行', 'zh-TW': 'Enter 送出 · Shift+Enter 換行', ru: 'Enter — отправить · Shift+Enter — новая строка', en: 'Enter to send · Shift+Enter for a new line', pl: 'Enter wysyła · Shift+Enter nowa linia', ja: 'Enter で送信 · Shift+Enter で改行', ko: 'Enter 보내기 · Shift+Enter 줄바꿈', pt: 'Enter envia · Shift+Enter quebra linha', es: 'Enter envía · Shift+Enter salto de línea', fr: 'Entrée envoie · Maj+Entrée saut de ligne', de: 'Enter sendet · Umschalt+Enter neue Zeile', it: 'Invio invia · Maiusc+Invio a capo', ar: 'Enter للإرسال · Shift+Enter لسطر جديد', tr: 'Enter gönderir · Shift+Enter yeni satır' }),
  send: pick({ in: 'Kirim', zh: '发送', 'zh-TW': '送出', ru: 'Отправить', en: 'Send', pl: 'Wyślij', ja: '送信', ko: '보내기', pt: 'Enviar', es: 'Enviar', fr: 'Envoyer', de: 'Senden', it: 'Invia', ar: 'إرسال', tr: 'Gönder' }),
  thinking: pick({ in: 'Sedang memproses…', zh: '正在处理…', 'zh-TW': '正在處理…', ru: 'Обработка…', en: 'Working…', pl: 'Przetwarzanie…', ja: '処理中…', ko: '처리 중…', pt: 'Processando…', es: 'Procesando…', fr: 'Traitement…', de: 'Wird bearbeitet…', it: 'Elaborazione…', ar: 'جارٍ المعالجة…', tr: 'İşleniyor…' }),
  clear: pick({ in: 'Percakapan baru', zh: '新对话', 'zh-TW': '新對話', ru: 'Новый диалог', en: 'New conversation', pl: 'Nowa rozmowa', ja: '新しい会話', ko: '새 대화', pt: 'Nova conversa', es: 'Nueva conversación', fr: 'Nouvelle conversation', de: 'Neue Unterhaltung', it: 'Nuova conversazione', ar: 'محادثة جديدة', tr: 'Yeni sohbet' }),
  confirmTitle: pick({ in: 'Perubahan yang diusulkan', zh: '拟执行的改动', 'zh-TW': '擬執行的變更', ru: 'Предлагаемое изменение', en: 'Proposed change', pl: 'Proponowana zmiana', ja: '提案された変更', ko: '제안된 변경', pt: 'Alteração proposta', es: 'Cambio propuesto', fr: 'Modification proposée', de: 'Vorgeschlagene Änderung', it: 'Modifica proposta', ar: 'التغيير المقترح', tr: 'Önerilen değişiklik' }),
  apply: pick({ in: 'Jalankan', zh: '执行', 'zh-TW': '執行', ru: 'Выполнить', en: 'Apply', pl: 'Wykonaj', ja: '実行', ko: '실행', pt: 'Aplicar', es: 'Aplicar', fr: 'Appliquer', de: 'Ausführen', it: 'Applica', ar: 'تنفيذ', tr: 'Uygula' }),
  decline: pick({ in: 'Jangan', zh: '不要', 'zh-TW': '不要', ru: 'Отклонить', en: 'Don’t', pl: 'Nie wykonuj', ja: 'やめる', ko: '취소', pt: 'Não aplicar', es: 'No aplicar', fr: 'Ne pas appliquer', de: 'Nicht ausführen', it: 'Non applicare', ar: 'لا تنفّذ', tr: 'Uygulama' }),
  verbCreate: pick({ in: 'Buat', zh: '新建', 'zh-TW': '新建', ru: 'Создать', en: 'Create', pl: 'Utwórz', ja: '作成', ko: '만들기', pt: 'Criar', es: 'Crear', fr: 'Créer', de: 'Anlegen', it: 'Crea', ar: 'إنشاء', tr: 'Oluştur' }),
  verbUpdate: pick({ in: 'Ubah', zh: '修改', 'zh-TW': '修改', ru: 'Изменить', en: 'Update', pl: 'Zmień', ja: '変更', ko: '수정', pt: 'Alterar', es: 'Modificar', fr: 'Modifier', de: 'Ändern', it: 'Modifica', ar: 'تعديل', tr: 'Değiştir' }),
  verbDelete: pick({ in: 'Hapus', zh: '删除', 'zh-TW': '刪除', ru: 'Удалить', en: 'Delete', pl: 'Usuń', ja: '削除', ko: '삭제', pt: 'Excluir', es: 'Eliminar', fr: 'Supprimer', de: 'Löschen', it: 'Elimina', ar: 'حذف', tr: 'Sil' }),
  verbTransition: pick({ in: 'Ubah status', zh: '推进状态', 'zh-TW': '推進狀態', ru: 'Сменить статус', en: 'Change state', pl: 'Zmień stan', ja: '状態を変更', ko: '상태 변경', pt: 'Mudar estado', es: 'Cambiar estado', fr: 'Changer d’état', de: 'Status ändern', it: 'Cambia stato', ar: 'تغيير الحالة', tr: 'Durumu değiştir' }),
  verbAction: pick({ in: 'Jalankan perintah', zh: '执行命令', 'zh-TW': '執行命令', ru: 'Выполнить команду', en: 'Run command', pl: 'Wykonaj polecenie', ja: 'コマンドを実行', ko: '명령 실행', pt: 'Executar comando', es: 'Ejecutar comando', fr: 'Exécuter la commande', de: 'Befehl ausführen', it: 'Esegui comando', ar: 'تنفيذ الأمر', tr: 'Komutu çalıştır' }),
  applied: pick({ in: 'Selesai.', zh: '已执行。', 'zh-TW': '已執行。', ru: 'Выполнено.', en: 'Done.', pl: 'Wykonano.', ja: '完了しました。', ko: '완료되었습니다.', pt: 'Concluído.', es: 'Hecho.', fr: 'Terminé.', de: 'Erledigt.', it: 'Fatto.', ar: 'تم.', tr: 'Tamamlandı.' }),
  declined: pick({ in: 'Dibatalkan.', zh: '已取消。', 'zh-TW': '已取消。', ru: 'Отклонено.', en: 'Declined.', pl: 'Odrzucono.', ja: '取り消しました。', ko: '취소되었습니다.', pt: 'Recusado.', es: 'Rechazado.', fr: 'Refusé.', de: 'Abgelehnt.', it: 'Rifiutato.', ar: 'تم الرفض.', tr: 'Reddedildi.' }),
  looked: pick({ in: 'Memeriksa data', zh: '查询了数据', 'zh-TW': '查詢了資料', ru: 'Проверены данные', en: 'Looked up data', pl: 'Sprawdzono dane', ja: 'データを確認', ko: '데이터 조회', pt: 'Dados consultados', es: 'Datos consultados', fr: 'Données consultées', de: 'Daten nachgeschlagen', it: 'Dati consultati', ar: 'تم فحص البيانات', tr: 'Veri sorgulandı' }),
  notConfigured: pick({ in: 'Belum ada kunci model. Isi di pengaturan model dulu.', zh: '还没有配置模型密钥，请先到「模型设置」填写。', 'zh-TW': '還沒有設定模型金鑰，請先到「模型設定」填寫。', ru: 'Ключ модели не задан. Сначала заполните настройки модели.', en: 'No model key yet. Fill in the model settings first.', pl: 'Brak klucza modelu. Najpierw uzupełnij ustawienia modelu.', ja: 'モデルのキーが未設定です。先にモデル設定を入力してください。', ko: '모델 키가 아직 없습니다. 먼저 모델 설정을 입력하세요.', pt: 'Ainda não há chave do modelo. Preencha as configurações do modelo primeiro.', es: 'Aún no hay clave del modelo. Rellena antes los ajustes del modelo.', fr: 'Aucune clé de modèle. Renseignez d’abord les paramètres du modèle.', de: 'Noch kein Modellschlüssel. Zuerst die Modelleinstellungen ausfüllen.', it: 'Nessuna chiave del modello. Compila prima le impostazioni del modello.', ar: 'لا يوجد مفتاح نموذج بعد. املأ إعدادات النموذج أولاً.', tr: 'Henüz model anahtarı yok. Önce model ayarlarını doldurun.' }),
  provider: pick({ in: 'Penyedia', zh: '模型提供方', 'zh-TW': '模型提供方', ru: 'Провайдер', en: 'Provider', pl: 'Dostawca', ja: 'プロバイダー', ko: '제공자', pt: 'Provedor', es: 'Proveedor', fr: 'Fournisseur', de: 'Anbieter', it: 'Fornitore', ar: 'المزوّد', tr: 'Sağlayıcı' }),
  baseUrl: pick({ in: 'Alamat API', zh: '接口地址', 'zh-TW': '介面位址', ru: 'Адрес API', en: 'API base URL', pl: 'Adres API', ja: 'APIのURL', ko: 'API 주소', pt: 'URL base da API', es: 'URL base de la API', fr: 'URL de base de l’API', de: 'API-Basisadresse', it: 'URL base dell’API', ar: 'عنوان واجهة البرمجة', tr: 'API adresi' }),
  model: pick({ in: 'Model', zh: '模型', 'zh-TW': '模型', ru: 'Модель', en: 'Model', pl: 'Model', ja: 'モデル', ko: '모델', pt: 'Modelo', es: 'Modelo', fr: 'Modèle', de: 'Modell', it: 'Modello', ar: 'النموذج', tr: 'Model' }),
  apiKey: pick({ in: 'Kunci API', zh: 'API 密钥', 'zh-TW': 'API 金鑰', ru: 'Ключ API', en: 'API key', pl: 'Klucz API', ja: 'APIキー', ko: 'API 키', pt: 'Chave da API', es: 'Clave de API', fr: 'Clé API', de: 'API-Schlüssel', it: 'Chiave API', ar: 'مفتاح واجهة البرمجة', tr: 'API anahtarı' }),
  keepKey: pick({ in: 'Kosongkan untuk tetap memakai kunci tersimpan', zh: '留空则沿用已保存的密钥', 'zh-TW': '留空則沿用已儲存的金鑰', ru: 'Оставьте пустым, чтобы сохранить текущий ключ', en: 'Leave empty to keep the saved key', pl: 'Zostaw puste, aby zachować zapisany klucz', ja: '空欄なら保存済みのキーを使います', ko: '비워 두면 저장된 키를 유지합니다', pt: 'Deixe em branco para manter a chave salva', es: 'Déjalo vacío para conservar la clave guardada', fr: 'Laissez vide pour conserver la clé enregistrée', de: 'Leer lassen, um den gespeicherten Schlüssel zu behalten', it: 'Lascia vuoto per mantenere la chiave salvata', ar: 'اتركه فارغاً للإبقاء على المفتاح المحفوظ', tr: 'Kayıtlı anahtarı korumak için boş bırakın' }),
  savedKey: pick({ in: 'Kunci tersimpan', zh: '已保存的密钥', 'zh-TW': '已儲存的金鑰', ru: 'Сохранённый ключ', en: 'Saved key', pl: 'Zapisany klucz', ja: '保存済みのキー', ko: '저장된 키', pt: 'Chave salva', es: 'Clave guardada', fr: 'Clé enregistrée', de: 'Gespeicherter Schlüssel', it: 'Chiave salvata', ar: 'المفتاح المحفوظ', tr: 'Kayıtlı anahtar' }),
  builtin: pick({ in: 'Memakai gateway bawaan penerapan ini. Simpan kunci sendiri untuk menggantinya.', zh: '正在使用部署内置的模型网关。保存自己的密钥即可覆盖。', 'zh-TW': '正在使用部署內建的模型閘道。儲存自己的金鑰即可覆蓋。', ru: 'Используется встроенный шлюз развёртывания. Сохраните свой ключ, чтобы заменить его.', en: 'Using this deployment’s built-in gateway. Save your own key to override it.', pl: 'Używany jest wbudowany gateway tego wdrożenia. Zapisz własny klucz, aby go zastąpić.', ja: 'この配備の内蔵ゲートウェイを使用中です。自分のキーを保存すると上書きされます。', ko: '이 배포의 내장 게이트웨이를 사용 중입니다. 자신의 키를 저장하면 대체됩니다.', pt: 'Usando o gateway integrado desta implantação. Salve sua própria chave para substituí-lo.', es: 'Se usa la pasarela integrada de esta implementación. Guarda tu propia clave para sustituirla.', fr: 'Passerelle intégrée de ce déploiement utilisée. Enregistrez votre propre clé pour la remplacer.', de: 'Das eingebaute Gateway dieser Installation wird verwendet. Eigenen Schlüssel speichern, um es zu ersetzen.', it: 'In uso il gateway integrato di questa installazione. Salva la tua chiave per sostituirlo.', ar: 'يُستخدم مدخل هذا النشر المدمج. احفظ مفتاحك الخاص لاستبداله.', tr: 'Bu kurulumun yerleşik ağ geçidi kullanılıyor. Kendi anahtarınızı kaydederek geçersiz kılın.' }),
  stale: pick({ in: 'Kunci tersimpan tidak bisa dibaca lagi (rahasia server berubah). Masukkan ulang.', zh: '已保存的密钥无法再读取（服务端密钥材料已更换），请重新填写。', 'zh-TW': '已儲存的金鑰無法再讀取（伺服端金鑰材料已更換），請重新填寫。', ru: 'Сохранённый ключ больше не читается (секрет сервера изменился). Введите его заново.', en: 'The saved key can no longer be read (the server secret changed). Enter it again.', pl: 'Zapisanego klucza nie można już odczytać (zmienił się sekret serwera). Wpisz go ponownie.', ja: '保存済みのキーを読めなくなりました（サーバーの秘密鍵が変更）。再入力してください。', ko: '저장된 키를 더 이상 읽을 수 없습니다(서버 비밀이 변경됨). 다시 입력하세요.', pt: 'A chave salva não pode mais ser lida (o segredo do servidor mudou). Informe-a novamente.', es: 'La clave guardada ya no se puede leer (cambió el secreto del servidor). Introdúcela de nuevo.', fr: 'La clé enregistrée n’est plus lisible (le secret du serveur a changé). Saisissez-la à nouveau.', de: 'Der gespeicherte Schlüssel ist nicht mehr lesbar (Server-Geheimnis geändert). Bitte neu eingeben.', it: 'La chiave salvata non è più leggibile (il segreto del server è cambiato). Inseriscila di nuovo.', ar: 'تعذّر قراءة المفتاح المحفوظ (تغيّر سرّ الخادم). أدخله مجدداً.', tr: 'Kayıtlı anahtar artık okunamıyor (sunucu gizli anahtarı değişti). Yeniden girin.' }),
  test: pick({ in: 'Uji koneksi', zh: '测试连接', 'zh-TW': '測試連線', ru: 'Проверить подключение', en: 'Test connection', pl: 'Testuj połączenie', ja: '接続をテスト', ko: '연결 테스트', pt: 'Testar conexão', es: 'Probar conexión', fr: 'Tester la connexion', de: 'Verbindung testen', it: 'Prova connessione', ar: 'اختبار الاتصال', tr: 'Bağlantıyı test et' }),
  testOk: pick({ in: 'Koneksi berhasil.', zh: '连接成功。', 'zh-TW': '連線成功。', ru: 'Подключение работает.', en: 'Connection works.', pl: 'Połączenie działa.', ja: '接続できました。', ko: '연결되었습니다.', pt: 'Conexão funcionando.', es: 'La conexión funciona.', fr: 'La connexion fonctionne.', de: 'Verbindung funktioniert.', it: 'La connessione funziona.', ar: 'الاتصال يعمل.', tr: 'Bağlantı çalışıyor.' }),
  save: pick({ in: 'Simpan', zh: '保存', 'zh-TW': '儲存', ru: 'Сохранить', en: 'Save', pl: 'Zapisz', ja: '保存', ko: '저장', pt: 'Salvar', es: 'Guardar', fr: 'Enregistrer', de: 'Speichern', it: 'Salva', ar: 'حفظ', tr: 'Kaydet' }),
  saved: pick({ in: 'Tersimpan.', zh: '已保存。', 'zh-TW': '已儲存。', ru: 'Сохранено.', en: 'Saved.', pl: 'Zapisano.', ja: '保存しました。', ko: '저장되었습니다.', pt: 'Salvo.', es: 'Guardado.', fr: 'Enregistré.', de: 'Gespeichert.', it: 'Salvato.', ar: 'تم الحفظ.', tr: 'Kaydedildi.' }),
  remove: pick({ in: 'Hapus kunci tersimpan', zh: '删除已保存的密钥', 'zh-TW': '刪除已儲存的金鑰', ru: 'Удалить сохранённый ключ', en: 'Remove saved key', pl: 'Usuń zapisany klucz', ja: '保存済みのキーを削除', ko: '저장된 키 삭제', pt: 'Remover chave salva', es: 'Eliminar clave guardada', fr: 'Supprimer la clé enregistrée', de: 'Gespeicherten Schlüssel entfernen', it: 'Rimuovi la chiave salvata', ar: 'إزالة المفتاح المحفوظ', tr: 'Kayıtlı anahtarı kaldır' }),
  keyRequired: pick({ in: 'Masukkan kunci API dulu.', zh: '请先填写 API 密钥。', 'zh-TW': '請先填寫 API 金鑰。', ru: 'Сначала введите ключ API.', en: 'Enter an API key first.', pl: 'Najpierw wpisz klucz API.', ja: '先にAPIキーを入力してください。', ko: '먼저 API 키를 입력하세요.', pt: 'Informe uma chave da API primeiro.', es: 'Introduce primero una clave de API.', fr: 'Saisissez d’abord une clé API.', de: 'Zuerst einen API-Schlüssel eingeben.', it: 'Inserisci prima una chiave API.', ar: 'أدخل مفتاح واجهة البرمجة أولاً.', tr: 'Önce bir API anahtarı girin.' }),
  modelCustom: pick({ zh: '自定义（手动填写）', en: 'Custom (type it in)', 'zh-TW': '自訂（手動填寫）', ja: 'カスタム（手入力）', ko: '직접 입력', pt: 'Personalizado (digitar)', es: 'Personalizado (escribirlo)', fr: 'Personnalisé (saisir)', de: 'Eigenes (eintippen)', it: 'Personalizzato (a mano)', ru: 'Другая (ввести вручную)', pl: 'Własny (wpisz)', ar: 'مخصّص (أدخله يدوياً)', tr: 'Özel (elle yazın)', in: 'Kustom (ketik sendiri)' }),
  modelHint: pick({ zh: '列表是常见的几个，会过期；这台服务器上有别的模型就选「自定义」自己填。', en: 'The list holds the common ones and it ages; pick Custom and type the name if this endpoint serves another model.', 'zh-TW': '清單是常見的幾個，會過期；這台伺服器上有別的模型就選「自訂」自己填。', ja: '一覧はよくあるものだけで古くなります。別のモデルがあるなら「カスタム」で入力してください。', ko: '목록은 흔한 것들이며 오래되기도 합니다. 다른 모델이 있으면 직접 입력을 고르세요.', pt: 'A lista traz os comuns e envelhece; escolha Personalizado e digite se este endpoint servir outro modelo.', es: 'La lista trae los comunes y envejece; elige Personalizado y escríbelo si este endpoint sirve otro modelo.', fr: 'La liste contient les plus courants et vieillit ; choisissez Personnalisé et saisissez le nom si ce point de terminaison en sert un autre.', de: 'Die Liste enthält die üblichen und veraltet; wählen Sie Eigenes und tippen Sie den Namen, wenn dieser Endpunkt ein anderes Modell bedient.', it: 'L’elenco contiene i più comuni e invecchia; scegli Personalizzato e scrivilo se questo endpoint serve un altro modello.', ru: 'В списке распространённые модели, и он устаревает; выберите «Другая» и введите имя, если тут другая модель.', pl: 'Lista zawiera popularne i się starzeje; wybierz Własny i wpisz nazwę, jeśli ten endpoint podaje inny model.', ar: 'القائمة تضم الشائعة وقد تتقادم؛ اختر «مخصّص» واكتب الاسم إن كان هذا الخادم يقدّم نموذجاً آخر.', tr: 'Liste yaygın olanları içerir ve eskir; bu uç başka bir model sunuyorsa Özel seçip adını yazın.', in: 'Daftar berisi yang umum dan bisa usang; pilih Kustom dan ketik namanya bila endpoint ini menyajikan model lain.' }),
  urlRequired: pick({ in: 'Masukkan alamat API yang valid (https://…).', zh: '请填写有效的接口地址（https://…）。', 'zh-TW': '請填寫有效的介面位址（https://…）。', ru: 'Введите корректный адрес API (https://…).', en: 'Enter a valid API base URL (https://…).', pl: 'Wpisz poprawny adres API (https://…).', ja: '有効なAPIのURL（https://…）を入力してください。', ko: '올바른 API 주소(https://…)를 입력하세요.', pt: 'Informe uma URL base da API válida (https://…).', es: 'Introduce una URL base de la API válida (https://…).', fr: 'Saisissez une URL de base d’API valide (https://…).', de: 'Eine gültige API-Basisadresse eingeben (https://…).', it: 'Inserisci un URL base dell’API valido (https://…).', ar: 'أدخل عنوان واجهة برمجة صالحاً (https://…).', tr: 'Geçerli bir API adresi girin (https://…).' }),
  copy: pick({ in: 'Salin', zh: '复制', 'zh-TW': '複製', ru: 'Копировать', en: 'Copy', pl: 'Kopiuj', ja: 'コピー', ko: '복사', pt: 'Copiar', es: 'Copiar', fr: 'Copier', de: 'Kopieren', it: 'Copia', ar: 'نسخ', tr: 'Kopyala' }),
  copied: pick({ in: 'Tersalin', zh: '已复制', 'zh-TW': '已複製', ru: 'Скопировано', en: 'Copied', pl: 'Skopiowano', ja: 'コピーしました', ko: '복사됨', pt: 'Copiado', es: 'Copiado', fr: 'Copié', de: 'Kopiert', it: 'Copiato', ar: 'تم النسخ', tr: 'Kopyalandı' }),
  edit: pick({ in: 'Ubah & kirim ulang', zh: '编辑重发', 'zh-TW': '編輯重送', ru: 'Изменить и отправить', en: 'Edit & resend', pl: 'Edytuj i wyślij', ja: '編集して再送', ko: '수정 후 재전송', pt: 'Editar e reenviar', es: 'Editar y reenviar', fr: 'Modifier et renvoyer', de: 'Bearbeiten und erneut senden', it: 'Modifica e reinvia', ar: 'تعديل وإعادة إرسال', tr: 'Düzenle ve yeniden gönder' }),
  deleteMessage: pick({ in: 'Hapus', zh: '删除', 'zh-TW': '刪除', ru: 'Удалить', en: 'Delete', pl: 'Usuń', ja: '削除', ko: '삭제', pt: 'Excluir', es: 'Eliminar', fr: 'Supprimer', de: 'Löschen', it: 'Elimina', ar: 'حذف', tr: 'Sil' }),
  stop: pick({ in: 'Berhenti', zh: '停止', 'zh-TW': '停止', ru: 'Остановить', en: 'Stop', pl: 'Zatrzymaj', ja: '停止', ko: '중지', pt: 'Parar', es: 'Detener', fr: 'Arrêter', de: 'Abbrechen', it: 'Interrompi', ar: 'إيقاف', tr: 'Durdur' }),
  stopped: pick({ in: 'Dihentikan.', zh: '已停止。', 'zh-TW': '已停止。', ru: 'Остановлено.', en: 'Stopped.', pl: 'Zatrzymano.', ja: '停止しました。', ko: '중지되었습니다.', pt: 'Interrompido.', es: 'Detenido.', fr: 'Arrêté.', de: 'Abgebrochen.', it: 'Interrotto.', ar: 'تم الإيقاف.', tr: 'Durduruldu.' }),
  signedOut: pick({ in: 'Sesi berakhir. Masuk lagi lalu coba ulang.', zh: '登录已失效，请重新登录后再试。', 'zh-TW': '登入已失效，請重新登入後再試。', ru: 'Сеанс истёк. Войдите снова и повторите.', en: 'Your session expired. Sign in again and retry.', pl: 'Sesja wygasła. Zaloguj się ponownie i spróbuj jeszcze raz.', ja: 'セッションが切れました。再ログインしてやり直してください。', ko: '세션이 만료되었습니다. 다시 로그인한 뒤 시도하세요.', pt: 'A sessão expirou. Entre novamente e tente de novo.', es: 'La sesión caducó. Vuelve a iniciar sesión e inténtalo de nuevo.', fr: 'Session expirée. Reconnectez-vous et réessayez.', de: 'Sitzung abgelaufen. Erneut anmelden und wiederholen.', it: 'Sessione scaduta. Accedi di nuovo e riprova.', ar: 'انتهت الجلسة. سجّل الدخول مجدداً وأعد المحاولة.', tr: 'Oturum süresi doldu. Yeniden giriş yapıp tekrar deneyin.' }),
  autoOffer: pick({ in: 'Perubahan seperti ini langsung dijalankan ke depannya, tanpa bertanya', zh: '以后这类改动直接执行，不再询问', 'zh-TW': '以後這類變更直接執行，不再詢問', ru: 'Впредь такие изменения применять без подтверждения', en: 'Apply changes like this one without asking from now on', pl: 'Od teraz wykonuj takie zmiany bez pytania', ja: '今後この種の変更は確認せずに実行する', ko: '앞으로 이런 변경은 묻지 않고 실행', pt: 'Aplicar alterações como esta sem perguntar daqui em diante', es: 'Aplicar cambios como este sin preguntar a partir de ahora', fr: 'Appliquer ce type de modification sans demander désormais', de: 'Solche Änderungen künftig ohne Rückfrage ausführen', it: 'D’ora in poi applica modifiche come questa senza chiedere', ar: 'تنفيذ التغييرات المشابهة دون سؤال من الآن فصاعداً', tr: 'Bundan sonra bu tür değişiklikleri sormadan uygula' }),
  autoApplied: pick({ in: 'Dijalankan otomatis.', zh: '已自动执行。', 'zh-TW': '已自動執行。', ru: 'Выполнено автоматически.', en: 'Applied automatically.', pl: 'Wykonano automatycznie.', ja: '自動で実行しました。', ko: '자동으로 실행되었습니다.', pt: 'Aplicado automaticamente.', es: 'Aplicado automáticamente.', fr: 'Appliqué automatiquement.', de: 'Automatisch ausgeführt.', it: 'Applicato automaticamente.', ar: 'تم التنفيذ تلقائياً.', tr: 'Otomatik uygulandı.' }),
  autoSection: pick({ in: 'Perubahan yang dijalankan tanpa bertanya', zh: '不再询问、直接执行的改动', 'zh-TW': '不再詢問、直接執行的變更', ru: 'Изменения без подтверждения', en: 'Changes applied without asking', pl: 'Zmiany wykonywane bez pytania', ja: '確認なしで実行する変更', ko: '묻지 않고 실행하는 변경', pt: 'Alterações aplicadas sem perguntar', es: 'Cambios aplicados sin preguntar', fr: 'Modifications appliquées sans demander', de: 'Ohne Rückfrage ausgeführte Änderungen', it: 'Modifiche applicate senza chiedere', ar: 'تغييرات تُنفَّذ دون سؤال', tr: 'Sormadan uygulanan değişiklikler' }),
  autoNone: pick({ in: 'Tidak ada. Setiap perubahan dikonfirmasi dulu. Deletion selalu ditanyakan.', zh: '没有。每一次改动都会先请你确认；删除永远会问。', 'zh-TW': '沒有。每一次變更都會先請你確認；刪除永遠會問。', ru: 'Нет. Каждое изменение подтверждается; удаление — всегда.', en: 'None. Every change is confirmed first; deletions always ask.', pl: 'Brak. Każda zmiana jest najpierw potwierdzana; usuwanie zawsze pyta.', ja: 'なし。変更は毎回確認します。削除は常に確認します。', ko: '없음. 모든 변경은 먼저 확인합니다. 삭제는 항상 묻습니다.', pt: 'Nenhuma. Toda alteração é confirmada antes; exclusões sempre perguntam.', es: 'Ninguno. Cada cambio se confirma antes; las eliminaciones siempre preguntan.', fr: 'Aucune. Chaque modification est confirmée ; les suppressions demandent toujours.', de: 'Keine. Jede Änderung wird bestätigt; Löschen fragt immer.', it: 'Nessuna. Ogni modifica viene confermata; le eliminazioni chiedono sempre.', ar: 'لا شيء. يُؤكَّد كل تغيير أولاً؛ الحذف يسأل دائماً.', tr: 'Yok. Her değişiklik önce onaylanır; silme her zaman sorar.' }),
  revoke: pick({ in: 'Cabut', zh: '撤销', 'zh-TW': '撤銷', ru: 'Отозвать', en: 'Revoke', pl: 'Cofnij', ja: '取り消す', ko: '취소', pt: 'Revogar', es: 'Revocar', fr: 'Révoquer', de: 'Widerrufen', it: 'Revoca', ar: 'إلغاء', tr: 'Geri al' }),
  revokeAll: pick({ in: 'Cabut semua', zh: '全部撤销', 'zh-TW': '全部撤銷', ru: 'Отозвать все', en: 'Revoke all', pl: 'Cofnij wszystkie', ja: 'すべて取り消す', ko: '모두 취소', pt: 'Revogar todas', es: 'Revocar todo', fr: 'Tout révoquer', de: 'Alle widerrufen', it: 'Revoca tutte', ar: 'إلغاء الكل', tr: 'Tümünü geri al' }),
  askList: pick({ in: 'Ada {label} apa saja?', zh: '有哪些{label}？', 'zh-TW': '有哪些{label}？', ru: 'Какие есть {label}?', en: 'Which {label} are there?', pl: 'Jakie są {label}?', ja: '{label}には何がありますか？', ko: '어떤 {label}이(가) 있나요?', pt: 'Quais {label} existem?', es: '¿Qué {label} hay?', fr: 'Quels {label} y a-t-il ?', de: 'Welche {label} gibt es?', it: 'Quali {label} ci sono?', ar: 'ما هي {label} الموجودة؟', tr: 'Hangi {label} var?' }),
  askCreate: pick({ in: 'Buat {label} baru', zh: '新建一条{label}', 'zh-TW': '新建一筆{label}', ru: 'Создать {label}', en: 'Create a new {label}', pl: 'Utwórz nowy {label}', ja: '{label}を新規作成', ko: '새 {label} 만들기', pt: 'Criar um novo {label}', es: 'Crear un nuevo {label}', fr: 'Créer un nouveau {label}', de: 'Neuen {label} anlegen', it: 'Crea un nuovo {label}', ar: 'إنشاء {label} جديد', tr: 'Yeni {label} oluştur' }),
  // 粘贴进来的截图自己的名字。剪贴板不给名字,而名字要印在待发区的卡片上、也要进
  // 可存 data URL 的那一半 —— 所以它必须是产品语言里的一个词,不是 `image`。
  pastedImage: pick({ in: 'Gambar tempel', zh: '粘贴图片', 'zh-TW': '貼上圖片', ru: 'Вставленное изображение', en: 'Pasted image', pl: 'Wklejony obraz', ja: '貼り付け画像', ko: '붙여넣은 이미지', pt: 'Imagem colada', es: 'Imagen pegada', fr: 'Image collee', de: 'Eingefuegtes Bild', it: 'Immagine incollata', ar: 'صورة ملصقة', tr: 'Yapistirilan gorsel' }),
  // 设置弹窗三个页签的名字。
  tabModel: pick({ in: 'Model', zh: '模型', 'zh-TW': '模型', ru: 'Модель', en: 'Model', pl: 'Model', ja: 'モデル', ko: '모델', pt: 'Modelo', es: 'Modelo', fr: 'Modele', de: 'Modell', it: 'Modello', ar: 'النموذج', tr: 'Model' }),
  tabSkills: pick({ in: 'Keterampilan', zh: '技能', 'zh-TW': '技能', ru: 'Навыки', en: 'Skills', pl: 'Umiejetnosci', ja: 'スキル', ko: '스킬', pt: 'Habilidades', es: 'Habilidades', fr: 'Competences', de: 'Faehigkeiten', it: 'Competenze', ar: 'المهارات', tr: 'Beceriler' }),
  tabServers: pick({ in: 'Server MCP', zh: 'MCP 服务器', 'zh-TW': 'MCP 伺服器', ru: 'Серверы MCP', en: 'MCP servers', pl: 'Serwery MCP', ja: 'MCP サーバー', ko: 'MCP 서버', pt: 'Servidores MCP', es: 'Servidores MCP', fr: 'Serveurs MCP', de: 'MCP-Server', it: 'Server MCP', ar: 'خوادم MCP', tr: 'MCP sunuculari' }),
  attach: pick({ in: 'Lampirkan berkas', zh: '添加附件', 'zh-TW': '新增附件', ru: 'Прикрепить файл', en: 'Attach a file', pl: 'Dodaj plik', ja: 'ファイルを添付', ko: '파일 첨부', pt: 'Anexar arquivo', es: 'Adjuntar archivo', fr: 'Joindre un fichier', de: 'Datei anhängen', it: 'Allega file', ar: 'إرفاق ملف', tr: 'Dosya ekle' }),
  rows: pick({ in: '{n} baris', zh: '{n} 行', 'zh-TW': '{n} 列', ru: '{n} строк', en: '{n} rows', pl: '{n} wierszy', ja: '{n} 行', ko: '{n}행', pt: '{n} linhas', es: '{n} filas', fr: '{n} lignes', de: '{n} Zeilen', it: '{n} righe', ar: '{n} صفوف', tr: '{n} satır' }),
  importTitle: pick({ in: 'Impor {n} baris ke {label}', zh: '导入 {n} 行到「{label}」', 'zh-TW': '匯入 {n} 列到「{label}」', ru: 'Импортировать {n} строк в «{label}»', en: 'Import {n} rows into {label}', pl: 'Importuj {n} wierszy do {label}', ja: '{n} 行を「{label}」に取り込む', ko: '{n}행을 {label}(으)로 가져오기', pt: 'Importar {n} linhas em {label}', es: 'Importar {n} filas en {label}', fr: 'Importer {n} lignes dans {label}', de: '{n} Zeilen in {label} importieren', it: 'Importa {n} righe in {label}', ar: 'استيراد {n} صفوف إلى {label}', tr: '{n} satırı {label} içine aktar' }),
  unmapped: pick({ in: 'Kolom yang tidak diimpor', zh: '不导入的列', 'zh-TW': '不匯入的欄', ru: 'Неимпортируемые столбцы', en: 'Columns left out', pl: 'Pominięte kolumny', ja: '取り込まない列', ko: '가져오지 않는 열', pt: 'Colunas ignoradas', es: 'Columnas omitidas', fr: 'Colonnes ignorées', de: 'Nicht importierte Spalten', it: 'Colonne escluse', ar: 'أعمدة لن تُستورد', tr: 'Aktarılmayan sütunlar' }),
  imported: pick({ in: '{n} baris diimpor', zh: '已导入 {n} 条', 'zh-TW': '已匯入 {n} 筆', ru: 'Импортировано: {n}', en: '{n} rows imported', pl: 'Zaimportowano {n}', ja: '{n} 件を取り込みました', ko: '{n}건 가져옴', pt: '{n} linhas importadas', es: '{n} filas importadas', fr: '{n} lignes importées', de: '{n} Zeilen importiert', it: '{n} righe importate', ar: 'تم استيراد {n}', tr: '{n} satır aktarıldı' }),
  refused: pick({ in: '{n} baris tidak lolos', zh: '{n} 行未通过校验', 'zh-TW': '{n} 列未通過檢查', ru: '{n} строк не прошли проверку', en: '{n} rows failed validation', pl: '{n} wierszy nie przeszło walidacji', ja: '{n} 行は検証に通りませんでした', ko: '{n}행 검증 실패', pt: '{n} linhas reprovadas', es: '{n} filas no pasaron la validación', fr: '{n} lignes rejetées', de: '{n} Zeilen nicht gültig', it: '{n} righe non valide', ar: '{n} صفوف لم تجتز التحقق', tr: '{n} satır doğrulamadan geçemedi' }),
  attachmentMissing: pick({ in: 'Lampiran sudah tidak ada (halaman dimuat ulang). Unggah lagi.', zh: '附件已失效（页面刷新过），请重新上传。', 'zh-TW': '附件已失效（頁面重新載入過），請重新上傳。', ru: 'Вложение утеряно (страница перезагружена). Загрузите снова.', en: 'The attachment is gone (the page was reloaded). Upload it again.', pl: 'Załącznik zniknął (strona została odświeżona). Prześlij ponownie.', ja: '添付は失われました（ページが再読み込みされました）。もう一度アップロードしてください。', ko: '첨부가 사라졌습니다(페이지가 새로고침됨). 다시 업로드하세요.', pt: 'O anexo se perdeu (a página foi recarregada). Envie de novo.', es: 'El adjunto se perdió (la página se recargó). Súbelo de nuevo.', fr: 'La pièce jointe a disparu (page rechargée). Envoyez-la à nouveau.', de: 'Der Anhang ist weg (Seite neu geladen). Bitte erneut hochladen.', it: 'L’allegato non c’è più (pagina ricaricata). Caricalo di nuovo.', ar: 'المرفق لم يعد موجوداً (أُعيد تحميل الصفحة). ارفعه مجدداً.', tr: 'Ek kayboldu (sayfa yenilendi). Yeniden yükleyin.' }),
  xlsxMissing: pick({ in: 'Produk ini tidak punya pembaca Excel. Simpan sebagai CSV lalu unggah.', zh: '此产品没有安装 Excel 解析，请另存为 CSV 再上传。', 'zh-TW': '此產品沒有安裝 Excel 解析，請另存為 CSV 再上傳。', ru: 'В этом продукте нет чтения Excel. Сохраните как CSV и загрузите.', en: 'This product has no Excel reader. Save as CSV and upload that.', pl: 'Ten produkt nie czyta plików Excel. Zapisz jako CSV.', ja: 'この製品には Excel 読み取りがありません。CSV で保存してアップロードしてください。', ko: '이 제품에는 Excel 읽기 기능이 없습니다. CSV로 저장해 업로드하세요.', pt: 'Este produto não lê Excel. Salve como CSV e envie.', es: 'Este producto no lee Excel. Guarda como CSV y súbelo.', fr: 'Ce produit ne lit pas Excel. Enregistrez en CSV.', de: 'Dieses Produkt liest kein Excel. Als CSV speichern und hochladen.', it: 'Questo prodotto non legge Excel. Salva come CSV e carica.', ar: 'هذا المنتج لا يقرأ Excel. احفظه كـ CSV ثم ارفعه.', tr: 'Bu ürün Excel okuyamıyor. CSV olarak kaydedip yükleyin.' }),
  fileTooLarge: pick({ in: 'Berkas melebihi 5 MB.', zh: '文件超过 5 MB。', 'zh-TW': '檔案超過 5 MB。', ru: 'Файл больше 5 МБ.', en: 'The file is over 5 MB.', pl: 'Plik przekracza 5 MB.', ja: 'ファイルが 5 MB を超えています。', ko: '파일이 5 MB를 넘습니다.', pt: 'O arquivo passa de 5 MB.', es: 'El archivo supera 5 MB.', fr: 'Le fichier dépasse 5 Mo.', de: 'Die Datei ist größer als 5 MB.', it: 'Il file supera 5 MB.', ar: 'حجم الملف يتجاوز 5 ميغابايت.', tr: 'Dosya 5 MB’ı aşıyor.' }),
  unsupportedFile: pick({ in: 'Hanya gambar, CSV, TXT, Excel, Word, PowerPoint, PDF, Markdown, dan JSON.', zh: '只支持图片、CSV、TXT、Excel、Word、PowerPoint、PDF、Markdown 和 JSON。', 'zh-TW': '只支援圖片、CSV、TXT、Excel、Word、PowerPoint、PDF、Markdown 和 JSON。', ru: 'Только изображения, CSV, TXT, Excel, Word, PowerPoint, PDF, Markdown и JSON.', en: 'Images, CSV, TXT, Excel, Word, PowerPoint, PDF, Markdown and JSON only.', pl: 'Tylko obrazy, CSV, TXT, Excel, Word, PowerPoint, PDF, Markdown i JSON.', ja: '画像、CSV、TXT、Excel、Word、PowerPoint、PDF、Markdown、JSON のみ。', ko: '이미지, CSV, TXT, Excel, Word, PowerPoint, PDF, Markdown, JSON만 지원합니다.', pt: 'Apenas imagens, CSV, TXT, Excel, Word, PowerPoint, PDF, Markdown e JSON.', es: 'Solo imágenes, CSV, TXT, Excel, Word, PowerPoint, PDF, Markdown y JSON.', fr: 'Images, CSV, TXT, Excel, Word, PowerPoint, PDF, Markdown et JSON uniquement.', de: 'Nur Bilder, CSV, TXT, Excel, Word, PowerPoint, PDF, Markdown und JSON.', it: 'Solo immagini, CSV, TXT, Excel, Word, PowerPoint, PDF, Markdown e JSON.', ar: 'الصور وCSV وTXT وExcel وWord وPowerPoint وPDF وMarkdown وJSON فقط.', tr: 'Yalnızca görseller, CSV, TXT, Excel, Word, PowerPoint, PDF, Markdown ve JSON.' }),
  emptyDocument: pick({ in: 'Tidak ada teks yang bisa dibaca di berkas ini.', zh: '这个文件里读不到文字。', 'zh-TW': '這個檔案裡讀不到文字。', ru: 'В этом файле нет читаемого текста.', en: 'No readable text in this file.', pl: 'Brak czytelnego tekstu w tym pliku.', ja: 'このファイルに読める文字がありません。', ko: '이 파일에서 읽을 수 있는 글이 없습니다.', pt: 'Nenhum texto legível neste arquivo.', es: 'No hay texto legible en este archivo.', fr: 'Aucun texte lisible dans ce fichier.', de: 'Kein lesbarer Text in dieser Datei.', it: 'Nessun testo leggibile in questo file.', ar: 'لا يوجد نص مقروء في هذا الملف.', tr: 'Bu dosyada okunabilir metin yok.' }),
  chars: pick({ in: '{n} karakter', zh: '{n} 字', 'zh-TW': '{n} 字', ru: '{n} симв.', en: '{n} chars', pl: '{n} zn.', ja: '{n} 文字', ko: '{n}자', pt: '{n} caracteres', es: '{n} caracteres', fr: '{n} caractères', de: '{n} Zeichen', it: '{n} caratteri', ar: '{n} حرفاً', tr: '{n} karakter' }),
  sheetsNote: pick({ in: '{file}: buku kerja punya {n} lembar; yang dibaca lembar pertama「{first}」. Lainnya: {others}.', zh: '{file}：工作簿有 {n} 张表，读的是第一张「{first}」。其余：{others}。', 'zh-TW': '{file}：活頁簿有 {n} 張表，讀的是第一張「{first}」。其餘：{others}。', ru: '{file}: в книге {n} листов; прочитан первый «{first}». Остальные: {others}.', en: '{file}: the workbook has {n} sheets; the first one, “{first}”, was read. Others: {others}.', pl: '{file}: skoroszyt ma {n} arkuszy; odczytano pierwszy „{first}”. Pozostałe: {others}.', ja: '{file}: ブックに {n} 枚のシートがあり、最初の「{first}」を読みました。他: {others}。', ko: '{file}: 통합 문서에 시트가 {n}개 있어 첫 번째 “{first}”만 읽었습니다. 나머지: {others}.', pt: '{file}: a pasta tem {n} planilhas; a primeira, “{first}”, foi lida. Outras: {others}.', es: '{file}: el libro tiene {n} hojas; se leyó la primera, “{first}”. Otras: {others}.', fr: '{file} : le classeur a {n} feuilles ; la première, « {first} », a été lue. Autres : {others}.', de: '{file}: Die Arbeitsmappe hat {n} Blätter; das erste, „{first}“, wurde gelesen. Weitere: {others}.', it: '{file}: la cartella ha {n} fogli; è stato letto il primo, “{first}”. Altri: {others}.', ar: '{file}: يحتوي المصنف على {n} أوراق؛ قُرئت الأولى «{first}». البقية: {others}.', tr: '{file}: çalışma kitabında {n} sayfa var; ilki “{first}” okundu. Diğerleri: {others}.' }),
  skillsSection: pick({ in: 'Prosedur asisten (skill)', zh: '助手技能（操作规程）', 'zh-TW': '助手技能（操作規程）', ru: 'Навыки ассистента (регламенты)', en: 'Assistant skills (procedures)', pl: 'Umiejętności asystenta (procedury)', ja: 'アシスタントのスキル(手順書)', ko: '도우미 스킬(업무 절차)', pt: 'Habilidades do assistente (procedimentos)', es: 'Habilidades del asistente (procedimientos)', fr: 'Compétences de l’assistant (procédures)', de: 'Assistenten-Skills (Abläufe)', it: 'Competenze dell’assistente (procedure)', ar: 'مهارات المساعد (إجراءات)', tr: 'Asistan becerileri (prosedürler)' }),
  skillsHint: pick({ in: 'Tulis aturan tempat ini sebagai langkah-langkah. Asisten hanya melihat nama dan deskripsi; ia membaca langkah lengkap saat tugasnya cocok. Skill menjelaskan cara, bukan memberi izin.', zh: '把店里的规矩写成步骤。助手平时只看到名字和一句描述，做对应的事时才读全文照做。技能只说明怎么做，不会放开任何授权。', 'zh-TW': '把店裡的規矩寫成步驟。助手平時只看到名字和一句描述，做對應的事時才讀全文照做。技能只說明怎麼做，不會放開任何授權。', ru: 'Опишите правила как шаги. Ассистент видит только имя и описание, а полный текст читает, когда задача подходит. Навык объясняет как, но не расширяет права.', en: 'Write the house rules as steps. The assistant sees only the name and description; it reads the full steps when a task matches. A skill explains how, it grants nothing.', pl: 'Zapisz zasady jako kroki. Asystent widzi tylko nazwę i opis; pełne kroki czyta, gdy zadanie pasuje. Umiejętność wyjaśnia jak, nie nadaje uprawnień.', ja: '店のルールを手順として書きます。アシスタントは普段は名前と説明だけを見て、該当する作業のときに全文を読んで従います。スキルはやり方を示すだけで権限は広げません。', ko: '규칙을 단계로 적으세요. 도우미는 평소 이름과 설명만 보고, 해당 작업을 할 때 전체 단계를 읽고 따릅니다. 스킬은 방법을 설명할 뿐 권한을 주지 않습니다.', pt: 'Escreva as regras da casa como passos. O assistente vê só o nome e a descrição; lê os passos completos quando a tarefa corresponde. Uma habilidade explica como, não concede nada.', es: 'Escribe las reglas como pasos. El asistente solo ve el nombre y la descripción; lee los pasos completos cuando la tarea coincide. Una habilidad explica cómo, no concede permisos.', fr: 'Écrivez les règles maison sous forme d’étapes. L’assistant ne voit que le nom et la description ; il lit les étapes complètes quand une tâche correspond. Une compétence explique comment, elle n’accorde rien.', de: 'Hausregeln als Schritte aufschreiben. Der Assistent sieht nur Name und Beschreibung; die vollen Schritte liest er, wenn eine Aufgabe passt. Ein Skill erklärt wie, er gewährt nichts.', it: 'Scrivi le regole della casa come passi. L’assistente vede solo nome e descrizione; legge i passi completi quando un compito corrisponde. Una competenza spiega come, non concede nulla.', ar: 'اكتب قواعد العمل كخطوات. يرى المساعد الاسم والوصف فقط، ويقرأ الخطوات كاملة عندما تطابق المهمة. المهارة تشرح الطريقة ولا تمنح صلاحيات.', tr: 'Kuralları adım adım yazın. Asistan yalnızca adı ve açıklamayı görür; görev eşleşince tam adımları okur. Beceri nasıl yapılacağını anlatır, yetki vermez.' }),
  skillAdd: pick({ in: 'Tambah skill', zh: '添加技能', 'zh-TW': '新增技能', ru: 'Добавить навык', en: 'Add a skill', pl: 'Dodaj umiejętność', ja: 'スキルを追加', ko: '스킬 추가', pt: 'Adicionar habilidade', es: 'Añadir habilidad', fr: 'Ajouter une compétence', de: 'Skill hinzufügen', it: 'Aggiungi competenza', ar: 'إضافة مهارة', tr: 'Beceri ekle' }),
  skillDescription: pick({ in: 'Kapan dipakai (satu kalimat)', zh: '什么时候用（一句话）', 'zh-TW': '什麼時候用（一句話）', ru: 'Когда применять (одно предложение)', en: 'When to use it (one sentence)', pl: 'Kiedy używać (jedno zdanie)', ja: 'いつ使うか(一文)', ko: '언제 쓰는지(한 문장)', pt: 'Quando usar (uma frase)', es: 'Cuándo usarla (una frase)', fr: 'Quand l’utiliser (une phrase)', de: 'Wann anwenden (ein Satz)', it: 'Quando usarla (una frase)', ar: 'متى تُستخدم (جملة واحدة)', tr: 'Ne zaman kullanılır (tek cümle)' }),
  skillBody: pick({ in: 'Langkah-langkah', zh: '步骤', 'zh-TW': '步驟', ru: 'Шаги', en: 'Steps', pl: 'Kroki', ja: '手順', ko: '단계', pt: 'Passos', es: 'Pasos', fr: 'Étapes', de: 'Schritte', it: 'Passi', ar: 'الخطوات', tr: 'Adımlar' }),
  required: pick({ in: 'Isi nama dan langkah-langkahnya.', zh: '请填写名称和步骤。', 'zh-TW': '請填寫名稱和步驟。', ru: 'Укажите имя и шаги.', en: 'Enter a name and the steps.', pl: 'Podaj nazwę i kroki.', ja: '名前と手順を入力してください。', ko: '이름과 단계를 입력하세요.', pt: 'Informe o nome e os passos.', es: 'Introduce el nombre y los pasos.', fr: 'Saisissez le nom et les étapes.', de: 'Name und Schritte eingeben.', it: 'Inserisci nome e passi.', ar: 'أدخل الاسم والخطوات.', tr: 'Ad ve adımları girin.' }),
  skillsNone: pick({ in: 'Belum ada.', zh: '还没有。', 'zh-TW': '還沒有。', ru: 'Пока нет.', en: 'None yet.', pl: 'Jeszcze brak.', ja: 'まだありません。', ko: '아직 없습니다.', pt: 'Nenhuma ainda.', es: 'Ninguna todavía.', fr: 'Aucune pour l’instant.', de: 'Noch keiner.', it: 'Nessuna ancora.', ar: 'لا يوجد بعد.', tr: 'Henüz yok.' }),
  imageValue: pick({ in: 'Gambar', zh: '图片', 'zh-TW': '圖片', ru: 'Изображение', en: 'Image', pl: 'Obraz', ja: '画像', ko: '이미지', pt: 'Imagem', es: 'Imagen', fr: 'Image', de: 'Bild', it: 'Immagine', ar: 'صورة', tr: 'Görsel' }),
  profiles: pick({ in: 'Model tersimpan', zh: '已保存的模型', 'zh-TW': '已儲存的模型', ru: 'Сохранённые модели', en: 'Saved models', pl: 'Zapisane modele', ja: '保存済みのモデル', ko: '저장된 모델', pt: 'Modelos salvos', es: 'Modelos guardados', fr: 'Modèles enregistrés', de: 'Gespeicherte Modelle', it: 'Modelli salvati', ar: 'النماذج المحفوظة', tr: 'Kayıtlı modeller' }),
  inUse: pick({ in: 'Dipakai', zh: '使用中', 'zh-TW': '使用中', ru: 'Используется', en: 'In use', pl: 'W użyciu', ja: '使用中', ko: '사용 중', pt: 'Em uso', es: 'En uso', fr: 'Utilisé', de: 'In Verwendung', it: 'In uso', ar: 'قيد الاستخدام', tr: 'Kullanımda' }),
  use: pick({ in: 'Pakai', zh: '使用', 'zh-TW': '使用', ru: 'Использовать', en: 'Use', pl: 'Użyj', ja: '使う', ko: '사용', pt: 'Usar', es: 'Usar', fr: 'Utiliser', de: 'Verwenden', it: 'Usa', ar: 'استخدام', tr: 'Kullan' }),
  editProfile: pick({ in: 'Ubah', zh: '编辑', 'zh-TW': '編輯', ru: 'Изменить', en: 'Edit', pl: 'Edytuj', ja: '編集', ko: '편집', pt: 'Editar', es: 'Editar', fr: 'Modifier', de: 'Bearbeiten', it: 'Modifica', ar: 'تعديل', tr: 'Düzenle' }),
  addProfile: pick({ in: 'Tambah model', zh: '添加模型', 'zh-TW': '新增模型', ru: 'Добавить модель', en: 'Add a model', pl: 'Dodaj model', ja: 'モデルを追加', ko: '모델 추가', pt: 'Adicionar modelo', es: 'Añadir modelo', fr: 'Ajouter un modèle', de: 'Modell hinzufügen', it: 'Aggiungi modello', ar: 'إضافة نموذج', tr: 'Model ekle' }),
  profileName: pick({ in: 'Nama', zh: '名称', 'zh-TW': '名稱', ru: 'Название', en: 'Name', pl: 'Nazwa', ja: '名前', ko: '이름', pt: 'Nome', es: 'Nombre', fr: 'Nom', de: 'Name', it: 'Nome', ar: 'الاسم', tr: 'Ad' }),
  cancel: pick({ in: 'Batal', zh: '取消', 'zh-TW': '取消', ru: 'Отмена', en: 'Cancel', pl: 'Anuluj', ja: 'キャンセル', ko: '취소', pt: 'Cancelar', es: 'Cancelar', fr: 'Annuler', de: 'Abbrechen', it: 'Annulla', ar: 'إلغاء', tr: 'İptal' }),
  mcpSection: pick({ in: 'Server MCP (layanan eksternal)', zh: 'MCP 服务器（外部服务）', 'zh-TW': 'MCP 伺服器（外部服務）', ru: 'Серверы MCP (внешние сервисы)', en: 'MCP servers (external services)', pl: 'Serwery MCP (usługi zewnętrzne)', ja: 'MCP サーバー（外部サービス）', ko: 'MCP 서버(외부 서비스)', pt: 'Servidores MCP (serviços externos)', es: 'Servidores MCP (servicios externos)', fr: 'Serveurs MCP (services externes)', de: 'MCP-Server (externe Dienste)', it: 'Server MCP (servizi esterni)', ar: 'خوادم MCP (خدمات خارجية)', tr: 'MCP sunucuları (dış servisler)' }),
  mcpHint: pick({ in: 'Alat dari server ini ikut masuk ke asisten. Hanya Streamable HTTP; header disimpan terenkripsi; alat yang mengubah sesuatu selalu dikonfirmasi dulu.', zh: '这些服务器的工具会并进助手。只支持 Streamable HTTP；请求头加密保存；会改东西的工具一律先确认。', 'zh-TW': '這些伺服器的工具會併進助手。只支援 Streamable HTTP；請求標頭加密儲存；會改東西的工具一律先確認。', ru: 'Инструменты этих серверов добавляются в ассистент. Только Streamable HTTP; заголовки хранятся зашифрованно; изменяющие инструменты всегда подтверждаются.', en: 'Tools from these servers join the assistant. Streamable HTTP only; headers are stored encrypted; tools that change something are always confirmed first.', pl: 'Narzędzia z tych serwerów trafiają do asystenta. Tylko Streamable HTTP; nagłówki są szyfrowane; narzędzia zmieniające dane zawsze wymagają potwierdzenia.', ja: 'これらのサーバーのツールがアシスタントに加わります。Streamable HTTP のみ。ヘッダーは暗号化保存。変更を伴うツールは必ず確認します。', ko: '이 서버들의 도구가 도우미에 추가됩니다. Streamable HTTP만 지원. 헤더는 암호화 저장. 변경하는 도구는 항상 먼저 확인합니다.', pt: 'As ferramentas desses servidores entram no assistente. Só Streamable HTTP; cabeçalhos são armazenados criptografados; ferramentas que alteram algo são sempre confirmadas.', es: 'Las herramientas de estos servidores se suman al asistente. Solo Streamable HTTP; las cabeceras se guardan cifradas; las herramientas que cambian algo siempre se confirman.', fr: 'Les outils de ces serveurs rejoignent l’assistant. Streamable HTTP uniquement ; en-têtes chiffrés ; les outils qui modifient quelque chose sont toujours confirmés.', de: 'Die Werkzeuge dieser Server kommen in den Assistenten. Nur Streamable HTTP; Header werden verschlüsselt gespeichert; ändernde Werkzeuge werden immer bestätigt.', it: 'Gli strumenti di questi server entrano nell’assistente. Solo Streamable HTTP; le intestazioni sono cifrate; gli strumenti che modificano qualcosa vengono sempre confermati.', ar: 'تنضم أدوات هذه الخوادم إلى المساعد. Streamable HTTP فقط؛ تُحفظ الترويسات مشفّرة؛ الأدوات التي تغيّر شيئاً تُؤكَّد دائماً.', tr: 'Bu sunucuların araçları asistana eklenir. Yalnızca Streamable HTTP; başlıklar şifreli saklanır; değişiklik yapan araçlar her zaman önce onaylanır.' }),
  mcpAdd: pick({ in: 'Tambah server', zh: '添加服务器', 'zh-TW': '新增伺服器', ru: 'Добавить сервер', en: 'Add a server', pl: 'Dodaj serwer', ja: 'サーバーを追加', ko: '서버 추가', pt: 'Adicionar servidor', es: 'Añadir servidor', fr: 'Ajouter un serveur', de: 'Server hinzufügen', it: 'Aggiungi server', ar: 'إضافة خادم', tr: 'Sunucu ekle' }),
  mcpUrl: pick({ in: 'Alamat (Streamable HTTP)', zh: '地址（Streamable HTTP）', 'zh-TW': '位址（Streamable HTTP）', ru: 'Адрес (Streamable HTTP)', en: 'URL (Streamable HTTP)', pl: 'Adres (Streamable HTTP)', ja: 'URL（Streamable HTTP）', ko: 'URL(Streamable HTTP)', pt: 'URL (Streamable HTTP)', es: 'URL (Streamable HTTP)', fr: 'URL (Streamable HTTP)', de: 'URL (Streamable HTTP)', it: 'URL (Streamable HTTP)', ar: 'العنوان (Streamable HTTP)', tr: 'Adres (Streamable HTTP)' }),
  mcpHeaders: pick({ in: 'Header permintaan (satu per baris, Nama: nilai)', zh: '请求头（每行一个，名称: 值）', 'zh-TW': '請求標頭（每行一個，名稱: 值）', ru: 'Заголовки (по одному в строке, Имя: значение)', en: 'Request headers (one per line, Name: value)', pl: 'Nagłówki (po jednym w wierszu, Nazwa: wartość)', ja: 'リクエストヘッダー（1 行に 1 つ、名前: 値）', ko: '요청 헤더(한 줄에 하나, 이름: 값)', pt: 'Cabeçalhos (um por linha, Nome: valor)', es: 'Cabeceras (una por línea, Nombre: valor)', fr: 'En-têtes (un par ligne, Nom : valeur)', de: 'Header (einer pro Zeile, Name: Wert)', it: 'Intestazioni (una per riga, Nome: valore)', ar: 'الترويسات (واحدة في كل سطر، الاسم: القيمة)', tr: 'İstek başlıkları (satır başına bir tane, Ad: değer)' }),
  mcpKeepHeaders: pick({ in: 'Kosongkan untuk mempertahankan header tersimpan', zh: '留空则沿用已保存的请求头', 'zh-TW': '留空則沿用已儲存的請求標頭', ru: 'Оставьте пустым, чтобы сохранить текущие заголовки', en: 'Leave empty to keep the saved headers', pl: 'Zostaw puste, aby zachować zapisane nagłówki', ja: '空欄なら保存済みのヘッダーを使います', ko: '비워 두면 저장된 헤더를 유지합니다', pt: 'Deixe em branco para manter os cabeçalhos salvos', es: 'Déjalo vacío para conservar las cabeceras guardadas', fr: 'Laissez vide pour conserver les en-têtes enregistrés', de: 'Leer lassen, um gespeicherte Header zu behalten', it: 'Lascia vuoto per mantenere le intestazioni salvate', ar: 'اتركه فارغاً للإبقاء على الترويسات المحفوظة', tr: 'Kayıtlı başlıkları korumak için boş bırakın' }),
  mcpEnabled: pick({ in: 'Aktif', zh: '启用', 'zh-TW': '啟用', ru: 'Включён', en: 'Enabled', pl: 'Włączony', ja: '有効', ko: '사용', pt: 'Ativado', es: 'Activado', fr: 'Activé', de: 'Aktiv', it: 'Attivo', ar: 'مفعّل', tr: 'Etkin' }),
  mcpDisabled: pick({ in: 'Nonaktif', zh: '已停用', 'zh-TW': '已停用', ru: 'Отключён', en: 'Disabled', pl: 'Wyłączony', ja: '無効', ko: '사용 안 함', pt: 'Desativado', es: 'Desactivado', fr: 'Désactivé', de: 'Inaktiv', it: 'Disattivo', ar: 'معطّل', tr: 'Devre dışı' }),
  mcpRoles: pick({ in: 'Peran yang boleh memakai (kosong = semua)', zh: '允许使用的角色（不勾 = 所有角色）', 'zh-TW': '允許使用的角色（不勾 = 所有角色）', ru: 'Роли с доступом (пусто = все)', en: 'Roles allowed (none checked = every role)', pl: 'Dozwolone role (brak = wszystkie)', ja: '利用できるロール（未選択 = すべて）', ko: '허용 역할(선택 없음 = 모든 역할)', pt: 'Perfis permitidos (nenhum = todos)', es: 'Roles permitidos (ninguno = todos)', fr: 'Rôles autorisés (aucun = tous)', de: 'Erlaubte Rollen (keine = alle)', it: 'Ruoli ammessi (nessuno = tutti)', ar: 'الأدوار المسموح بها (لا شيء = الكل)', tr: 'İzin verilen roller (hiçbiri = tümü)' }),
  mcpTools: pick({ in: '{n} alat ditemukan', zh: '发现 {n} 个工具', 'zh-TW': '發現 {n} 個工具', ru: 'Найдено инструментов: {n}', en: '{n} tools found', pl: 'Znaleziono {n} narzędzi', ja: '{n} 個のツールを検出', ko: '도구 {n}개 발견', pt: '{n} ferramentas encontradas', es: '{n} herramientas encontradas', fr: '{n} outils trouvés', de: '{n} Werkzeuge gefunden', it: '{n} strumenti trovati', ar: 'تم العثور على {n} أدوات', tr: '{n} araç bulundu' }),
  composioAdd: pick({ in: 'Hubungkan Composio', zh: '接入 Composio', 'zh-TW': '接入 Composio', ru: 'Подключить Composio', en: 'Connect Composio', pl: 'Połącz Composio', ja: 'Composio を接続', ko: 'Composio 연결', pt: 'Conectar Composio', es: 'Conectar Composio', fr: 'Connecter Composio', de: 'Composio verbinden', it: 'Collega Composio', ar: 'ربط Composio', tr: 'Composio bağla' }),
  composioHint: pick({ in: 'Satu kunci API Composio membuka Gmail, Slack, Notion, GitHub dan seribu lebih aplikasi lain. Saat seseorang pertama kali memakai sebuah aplikasi, asisten memberi tautan otorisasi; setelah disetujui, alat aplikasi itu tersedia.', zh: '一把 Composio API key 就能接 Gmail、Slack、Notion、GitHub 等上千个应用。某人第一次用某个应用时，助手会给一个授权链接；授权后那个应用的工具就可用了。', 'zh-TW': '一把 Composio API key 就能接 Gmail、Slack、Notion、GitHub 等上千個應用。某人第一次用某個應用時，助手會給一個授權連結；授權後那個應用的工具就可用了。', ru: 'Один ключ API Composio открывает Gmail, Slack, Notion, GitHub и более тысячи других приложений. При первом использовании приложения ассистент даёт ссылку для авторизации; после неё инструменты приложения доступны.', en: 'One Composio API key reaches Gmail, Slack, Notion, GitHub and a thousand other apps. The first time someone uses an app the assistant hands them an authorisation link; once approved, that app’s tools are available.', pl: 'Jeden klucz API Composio daje dostęp do Gmaila, Slacka, Notion, GitHuba i tysiąca innych aplikacji. Przy pierwszym użyciu aplikacji asystent podaje link autoryzacji; po zatwierdzeniu narzędzia tej aplikacji są dostępne.', ja: 'Composio の API キー 1 つで Gmail、Slack、Notion、GitHub など千以上のアプリにつながります。誰かがあるアプリを初めて使うとき、アシスタントが認可リンクを渡します。承認後はそのアプリのツールが使えます。', ko: 'Composio API 키 하나로 Gmail, Slack, Notion, GitHub 등 천 개가 넘는 앱에 연결됩니다. 누군가 앱을 처음 쓸 때 도우미가 인증 링크를 건네고, 승인되면 그 앱의 도구를 쓸 수 있습니다.', pt: 'Uma chave de API do Composio alcança Gmail, Slack, Notion, GitHub e mais de mil outros apps. Na primeira vez que alguém usa um app, o assistente entrega um link de autorização; depois de aprovado, as ferramentas do app ficam disponíveis.', es: 'Una clave de API de Composio conecta Gmail, Slack, Notion, GitHub y más de mil aplicaciones. La primera vez que alguien usa una, el asistente le da un enlace de autorización; una vez aprobado, sus herramientas quedan disponibles.', fr: 'Une seule clé API Composio donne accès à Gmail, Slack, Notion, GitHub et plus de mille autres applications. La première fois qu’une personne utilise une application, l’assistant lui remet un lien d’autorisation ; une fois approuvé, les outils de cette application sont disponibles.', de: 'Ein Composio-API-Schlüssel erreicht Gmail, Slack, Notion, GitHub und über tausend weitere Apps. Beim ersten Gebrauch einer App gibt der Assistent einen Autorisierungslink; nach der Freigabe sind die Werkzeuge dieser App verfügbar.', it: 'Una chiave API Composio raggiunge Gmail, Slack, Notion, GitHub e oltre mille altre app. La prima volta che qualcuno usa un’app l’assistente consegna un link di autorizzazione; una volta approvato, gli strumenti di quell’app sono disponibili.', ar: 'مفتاح API واحد من Composio يصل إلى Gmail وSlack وNotion وGitHub وأكثر من ألف تطبيق آخر. عند أول استخدام لتطبيق ما يعطي المساعد رابط تفويض؛ بعد الموافقة تصبح أدوات ذلك التطبيق متاحة.', tr: 'Tek bir Composio API anahtarı Gmail, Slack, Notion, GitHub ve binden fazla uygulamaya ulaşır. Biri bir uygulamayı ilk kez kullandığında asistan bir yetkilendirme bağlantısı verir; onaylandıktan sonra o uygulamanın araçları kullanılabilir.' }),
  composioKey: pick({ in: 'Kunci API Composio', zh: 'Composio API key', 'zh-TW': 'Composio API key', ru: 'Ключ API Composio', en: 'Composio API key', pl: 'Klucz API Composio', ja: 'Composio API キー', ko: 'Composio API 키', pt: 'Chave de API do Composio', es: 'Clave de API de Composio', fr: 'Clé API Composio', de: 'Composio-API-Schlüssel', it: 'Chiave API Composio', ar: 'مفتاح API لـ Composio', tr: 'Composio API anahtarı' }),
  composioKeyHint: pick({ in: 'Dari dashboard.composio.dev → Settings → API keys. Kosongkan saat mengedit untuk mempertahankan kunci tersimpan.', zh: '在 dashboard.composio.dev → Settings → API keys 获取。编辑时留空则沿用已保存的 key。', 'zh-TW': '在 dashboard.composio.dev → Settings → API keys 取得。編輯時留空則沿用已儲存的 key。', ru: 'Из dashboard.composio.dev → Settings → API keys. При редактировании оставьте пустым, чтобы сохранить текущий ключ.', en: 'From dashboard.composio.dev → Settings → API keys. Leave empty when editing to keep the saved key.', pl: 'Z dashboard.composio.dev → Settings → API keys. Przy edycji zostaw puste, aby zachować zapisany klucz.', ja: 'dashboard.composio.dev → Settings → API keys で取得。編集時に空欄なら保存済みのキーを使います。', ko: 'dashboard.composio.dev → Settings → API keys에서 발급. 편집 시 비워 두면 저장된 키를 유지합니다.', pt: 'Em dashboard.composio.dev → Settings → API keys. Ao editar, deixe em branco para manter a chave salva.', es: 'En dashboard.composio.dev → Settings → API keys. Al editar, déjalo vacío para conservar la clave guardada.', fr: 'Depuis dashboard.composio.dev → Settings → API keys. Laissez vide lors de l’édition pour conserver la clé enregistrée.', de: 'Von dashboard.composio.dev → Settings → API keys. Beim Bearbeiten leer lassen, um den gespeicherten Schlüssel zu behalten.', it: 'Da dashboard.composio.dev → Settings → API keys. Lascia vuoto in modifica per mantenere la chiave salvata.', ar: 'من dashboard.composio.dev → Settings → API keys. اتركه فارغاً عند التعديل للإبقاء على المفتاح المحفوظ.', tr: 'dashboard.composio.dev → Settings → API keys üzerinden. Düzenlerken boş bırakırsanız kayıtlı anahtar korunur.' }),
  composioToolkits: pick({ in: 'Batasi ke aplikasi (slug dipisah koma; kosong = semua)', zh: '限定应用（slug，逗号分隔；留空 = 全部）', 'zh-TW': '限定應用（slug，逗號分隔；留空 = 全部）', ru: 'Ограничить приложениями (slug через запятую; пусто = все)', en: 'Limit to apps (slugs, comma-separated; empty = all)', pl: 'Ogranicz do aplikacji (slugi po przecinku; puste = wszystkie)', ja: 'アプリを限定（slug をカンマ区切り。空 = すべて）', ko: '앱 제한(slug, 쉼표 구분; 비우면 전체)', pt: 'Limitar a apps (slugs separados por vírgula; vazio = todos)', es: 'Limitar a aplicaciones (slugs separados por comas; vacío = todas)', fr: 'Limiter aux applications (slugs séparés par des virgules ; vide = toutes)', de: 'Auf Apps beschränken (Slugs, kommagetrennt; leer = alle)', it: 'Limita alle app (slug separati da virgola; vuoto = tutte)', ar: 'حصر التطبيقات (slug مفصولة بفواصل؛ فارغ = الكل)', tr: 'Uygulamalarla sınırla (slug, virgülle; boş = tümü)' }),
  composioScope: pick({ in: 'Akun terhubung milik', zh: '已连接的账号归谁', 'zh-TW': '已連接的帳號歸誰', ru: 'Кому принадлежат подключённые аккаунты', en: 'Connected accounts belong to', pl: 'Połączone konta należą do', ja: '接続したアカウントの帰属', ko: '연결된 계정의 소유', pt: 'As contas conectadas pertencem a', es: 'Las cuentas conectadas pertenecen a', fr: 'Les comptes connectés appartiennent à', de: 'Verbundene Konten gehören', it: 'Gli account collegati appartengono a', ar: 'الحسابات المتصلة تعود إلى', tr: 'Bağlı hesaplar kime ait' }),
  composioScopeAccount: pick({ in: 'Masing-masing orang (setiap orang mengotorisasi sendiri)', zh: '每人各自（各自授权自己的账号）', 'zh-TW': '每人各自（各自授權自己的帳號）', ru: 'Каждому отдельно (каждый авторизует свои аккаунты)', en: 'Each person (everyone authorises their own accounts)', pl: 'Każdej osobie (każdy autoryzuje własne konta)', ja: '各自（それぞれが自分のアカウントを認可）', ko: '각자(각자 자기 계정을 인증)', pt: 'Cada pessoa (cada um autoriza as próprias contas)', es: 'Cada persona (cada uno autoriza sus cuentas)', fr: 'Chaque personne (chacun autorise ses propres comptes)', de: 'Jeder Person (jede autorisiert ihre eigenen Konten)', it: 'Ogni persona (ognuno autorizza i propri account)', ar: 'كل شخص (كلٌّ يفوّض حساباته)', tr: 'Her kişiye (herkes kendi hesabını yetkilendirir)' }),
  composioScopeProduct: pick({ in: 'Seluruh produk (satu set akun, diotorisasi sekali)', zh: '全产品共用（一套账号，授权一次大家都能用）', 'zh-TW': '全產品共用（一套帳號，授權一次大家都能用）', ru: 'Всему продукту (один набор аккаунтов, авторизуется один раз)', en: 'The whole product (one set of accounts, authorised once)', pl: 'Całemu produktowi (jeden zestaw kont, autoryzowany raz)', ja: '製品全体（1 組のアカウントを一度認可）', ko: '제품 전체(계정 한 벌, 한 번만 인증)', pt: 'Todo o produto (um conjunto de contas, autorizado uma vez)', es: 'Todo el producto (un conjunto de cuentas, autorizado una vez)', fr: 'Tout le produit (un seul jeu de comptes, autorisé une fois)', de: 'Dem ganzen Produkt (ein Kontensatz, einmal autorisiert)', it: 'Tutto il prodotto (un solo set di account, autorizzato una volta)', ar: 'المنتج كله (مجموعة حسابات واحدة تُفوَّض مرة واحدة)', tr: 'Tüm ürüne (tek hesap seti, bir kez yetkilendirilir)' }),
  composioBaseUrl: pick({ in: 'Alamat API Composio (ubah hanya bila lewat proxy)', zh: 'Composio 接口地址（走代理时才改）', 'zh-TW': 'Composio 介面位址（走代理時才改）', ru: 'Адрес API Composio (менять только при прокси)', en: 'Composio API base URL (change only behind a proxy)', pl: 'Adres API Composio (zmień tylko za proxy)', ja: 'Composio API の URL（プロキシ経由のときだけ変更）', ko: 'Composio API 주소(프록시를 쓸 때만 변경)', pt: 'URL base da API do Composio (mude só atrás de um proxy)', es: 'URL base de la API de Composio (cámbiala solo tras un proxy)', fr: 'URL de base de l’API Composio (à changer seulement derrière un proxy)', de: 'Composio-API-Basis-URL (nur hinter einem Proxy ändern)', it: 'URL base API Composio (cambia solo dietro proxy)', ar: 'عنوان API لـ Composio (غيّره فقط خلف وكيل)', tr: 'Composio API adresi (yalnızca proxy arkasında değiştirin)' }),
  composioSessions: pick({ in: '{n} orang sudah terhubung', zh: '已有 {n} 人建立会话', 'zh-TW': '已有 {n} 人建立工作階段', ru: 'Сессии: {n}', en: '{n} people connected', pl: 'Połączonych osób: {n}', ja: '{n} 人が接続済み', ko: '{n}명 연결됨', pt: '{n} pessoas conectadas', es: '{n} personas conectadas', fr: '{n} personnes connectées', de: '{n} Personen verbunden', it: '{n} persone collegate', ar: '{n} أشخاص متصلون', tr: '{n} kişi bağlı' }),
  mcpNone: pick({ in: 'Belum ada.', zh: '还没有配置。', 'zh-TW': '還沒有設定。', ru: 'Пока нет.', en: 'None yet.', pl: 'Jeszcze brak.', ja: 'まだありません。', ko: '아직 없습니다.', pt: 'Nenhum ainda.', es: 'Ninguno todavía.', fr: 'Aucun pour l’instant.', de: 'Noch keiner.', it: 'Nessuno ancora.', ar: 'لا يوجد بعد.', tr: 'Henüz yok.' }),
  external: pick({ in: 'Layanan eksternal', zh: '外部服务', 'zh-TW': '外部服務', ru: 'Внешний сервис', en: 'External service', pl: 'Usługa zewnętrzna', ja: '外部サービス', ko: '외부 서비스', pt: 'Serviço externo', es: 'Servicio externo', fr: 'Service externe', de: 'Externer Dienst', it: 'Servizio esterno', ar: 'خدمة خارجية', tr: 'Dış servis' }),
  hint: pick({ in: 'Kunci disimpan terenkripsi di server, hanya untuk akun Anda. Percakapan tidak disimpan.', zh: '密钥加密后存在服务端，只属于你的账号。对话内容不会被保存。', 'zh-TW': '金鑰加密後存在伺服端，只屬於你的帳號。對話內容不會被保存。', ru: 'Ключ хранится на сервере в зашифрованном виде и принадлежит только вашей учётной записи. Диалоги не сохраняются.', en: 'The key is stored encrypted on the server, for your account only. Conversations are not stored.', pl: 'Klucz jest przechowywany na serwerze w postaci zaszyfrowanej, tylko dla Twojego konta. Rozmowy nie są zapisywane.', ja: 'キーはサーバーに暗号化して保存され、あなたのアカウント専用です。会話は保存されません。', ko: '키는 서버에 암호화되어 저장되며 내 계정에서만 사용됩니다. 대화는 저장되지 않습니다.', pt: 'A chave fica armazenada criptografada no servidor, só para a sua conta. As conversas não são armazenadas.', es: 'La clave se guarda cifrada en el servidor, solo para tu cuenta. Las conversaciones no se almacenan.', fr: 'La clé est stockée chiffrée sur le serveur, pour votre compte uniquement. Les conversations ne sont pas conservées.', de: 'Der Schlüssel wird verschlüsselt auf dem Server gespeichert, nur für Ihr Konto. Unterhaltungen werden nicht gespeichert.', it: 'La chiave è salvata cifrata sul server, solo per il tuo account. Le conversazioni non vengono conservate.', ar: 'يُحفظ المفتاح مشفّراً على الخادم لحسابك فقط. لا تُحفظ المحادثات.', tr: 'Anahtar sunucuda şifreli olarak yalnızca hesabınız için saklanır. Sohbetler saklanmaz.' }),
};

/** 转移目标印声明的标签,不印存储值:「就餐中」而不是 dining。 */
function toLabel(proposal: Proposal): string {
  const entity = CONTRACT.entities.find(item => item.name === proposal.entity);
  const field = entity?.fields.find(item => item.name === entity.stateField) ?? entity?.fields.find(item => item.type === 'status');
  return String(optionCopy(field, proposal.to) ?? proposal.to ?? '');
}

function verbCopy(tool: Proposal['tool']): string {
  switch (tool) {
    case 'import_table': return COPY.verbCreate;
    case 'mcp_call': return COPY.external;
    case 'create_record': return COPY.verbCreate;
    case 'update_record': return COPY.verbUpdate;
    case 'delete_record': return COPY.verbDelete;
    case 'transition_record': return COPY.verbTransition;
    default: return COPY.verbAction;
  }
}

function errorMessage(error: unknown): string {
  // 票据失效(服务重启、会话过期)是 UNAUTHORIZED:说人话,不把服务端那句英文原样印出来。
  const code = (error as { data?: { code?: unknown } } | null)?.data?.code;
  if (code === 'UNAUTHORIZED') return COPY.signedOut;
  if (error && typeof error === 'object' && typeof (error as { message?: unknown }).message === 'string') {
    return (error as { message: string }).message;
  }
  return String(error);
}

/** 服务端 `proposalResultMessage` 的客户端影子:确认/拒绝之后追加的那条工具消息。 */
function proposalResult(proposal: Proposal, outcome: { executed: unknown } | { declined: true } | { error: string }): Message {
  const content = 'declined' in outcome
    ? JSON.stringify({ declined: true, message: 'The person declined this change. Do not retry it unless asked.' })
    : 'error' in outcome ? JSON.stringify({ error: 'FAILED', message: outcome.error }) : JSON.stringify(outcome.executed);
  return { role: 'tool', toolCallId: proposal.toolCallId, name: proposal.tool, content };
}

function hasWriteGrant(permissions: Readonly<Record<string, { canCreate: boolean; canUpdate: boolean; canDelete: boolean; actions: true | readonly string[]; transitions: true | readonly string[] }>>): boolean {
  return Object.values(permissions).some(grant => grant.canCreate || grant.canUpdate || grant.canDelete
    || grant.actions === true || grant.actions.length > 0 || grant.transitions === true || grant.transitions.length > 0);
}

type ChatState = { messages: Message[]; proposal: Proposal | null; notes: Record<string, string> };
type Capability = { name: string; label: string; read: boolean; create: boolean; update: boolean; delete: boolean };

// 「以后这类改动直接执行」的名单,按 动词:实体 记,按角色存在这台浏览器上(它是一份授权,不是密钥,
// 所以可以落 localStorage;换台机器要重新勾)。删除永远不进名单。
const AUTO_KEY = (role: string) => `manus.assistant.auto:${role}`;
const kindKey = (proposal: Pick<Proposal, 'tool' | 'entity' | 'entityLabel' | 'mcpTool'>) => (proposal.tool === 'mcp_call' ? `mcp_call:${proposal.entityLabel}` : `${proposal.tool}:${proposal.entity}`);
/** Composio 的执行工具一张卡覆盖它能到的所有应用动作(发邮件、删文件都是它),不能「以后直接执行」。 */
const composioExecute = (proposal: Pick<Proposal, 'tool' | 'mcpTool'>) => proposal.tool === 'mcp_call' && /^COMPOSIO_(?:MULTI_EXECUTE_TOOL|REMOTE_)/u.test(proposal.mcpTool ?? '');
/** `COMPOSIO_MULTI_EXECUTE_TOOL` 的参数是一组 {tool_slug, arguments};拆开逐条画,别给人一坨 JSON。 */
function composioCalls(proposal: Pick<Proposal, 'mcpTool' | 'mcpArgs'>): { slug: string; args: Record<string, unknown> }[] | null {
  if (proposal.mcpTool !== 'COMPOSIO_MULTI_EXECUTE_TOOL' || !Array.isArray(proposal.mcpArgs?.tools)) return null;
  return (proposal.mcpArgs.tools as unknown[]).map(item => {
    const call = item && typeof item === 'object' ? item as Record<string, unknown> : {};
    const args = call.arguments && typeof call.arguments === 'object' ? call.arguments as Record<string, unknown> : {};
    return { slug: typeof call.tool_slug === 'string' ? call.tool_slug : String(call.tool ?? '?'), args };
  });
}
function loadAuto(role: string): string[] {
  try { const raw = localStorage.getItem(AUTO_KEY(role)); const parsed = raw ? JSON.parse(raw) as unknown : []; return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : []; }
  catch { return []; }
}
function saveAuto(role: string, kinds: readonly string[]) {
  try { if (kinds.length) localStorage.setItem(AUTO_KEY(role), JSON.stringify(kinds)); else localStorage.removeItem(AUTO_KEY(role)); } catch { /* 隐私模式:名单只活到刷新 */ }
}
const EMPTY_CHAT: ChatState = { messages: [], proposal: null, notes: {} };
const TRANSCRIPT_KEY = (role: string) => `manus.assistant.transcript:${role}`;

// 对话记录活在这一层,不在页签里:切到「模型设置」再切回来、关掉面板再打开、刷新页面,
// 都还是同一段对话。存的是 sessionStorage:它只活在这个标签页里,关了就没了 ——
// 记录正文会进对话,不该在浏览器里留一份常驻副本。换了身份就换一段。
function loadTranscript(role: string): ChatState {
  try {
    const raw = sessionStorage.getItem(TRANSCRIPT_KEY(role));
    if (!raw) return EMPTY_CHAT;
    const parsed = JSON.parse(raw) as Partial<ChatState>;
    return { messages: Array.isArray(parsed.messages) ? parsed.messages : [], proposal: parsed.proposal ?? null, notes: parsed.notes ?? {} };
  } catch {
    return EMPTY_CHAT;
  }
}
function saveTranscript(role: string, state: ChatState) {
  try {
    if (state.messages.length === 0) { sessionStorage.removeItem(TRANSCRIPT_KEY(role)); return; }
    // 图片的 data URL 不进 sessionStorage(配额几 MB,一张照片就满了);刷新后模型看不到那张图,
    // 但对话还在。表格只存样本,本来就小。
    const slim = { ...state, messages: state.messages.map(message => (message.role === 'user' && message.attachments
      ? { ...message, attachments: message.attachments.filter(item => item.kind !== 'image' && item.kind !== 'file') } : message)) };
    sessionStorage.setItem(TRANSCRIPT_KEY(role), JSON.stringify(slim));
  } catch {
    // 隐私模式或配额用尽:对话照常,只是刷新后不保留。
  }
}

export function AssistantLauncher({ className, triggerClassName, iconOnly }: {
  readonly className?: string;
  readonly triggerClassName?: string;
  /** 轨道底部那一排:只画图标,文字进 `sr-only`,齿轮和主按钮拿同一个外形。 */
  readonly iconOnly?: boolean;
}) {
  const { loading, signedIn, permissions, role } = useActor();
  const canWrite = !loading && signedIn && hasWriteGrant(permissions);
  const status = trpc.manusDomain.assistantStatus.useQuery(undefined, {
    enabled: canWrite, retry: false, refetchOnWindowFocus: false,
  });
  // 一个弹窗,两种内容:对话,或者模型设置。设置不是对话里的一个页签 —— 它是助手按钮旁边
  // 那颗齿轮打开的另一扇门,配一次之后就不再出现在对话的路上。
  const [view, setView] = useState<'chat' | 'settings' | null>(null);
  // 弹窗可以按住标题栏拖走 —— 看着表格核对助手说的话时,它不该一直压在表格上。位置用外边距
  // 偏移实现,不碰 Radix 自己的 translate/动画类;同一次会话里记住上次拖到哪。
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const drag = useRef<{ startX: number; startY: number; baseX: number; baseY: number } | null>(null);
  function onHandlePointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if ((event.target as HTMLElement).closest('button, a, input, select, textarea')) return;
    drag.current = { startX: event.clientX, startY: event.clientY, baseX: offset.x, baseY: offset.y };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function onHandlePointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    if (!drag.current) return;
    const limitX = Math.max(0, window.innerWidth / 2 - 80);
    const limitY = Math.max(0, window.innerHeight / 2 - 60);
    setOffset({
      x: Math.min(limitX, Math.max(-limitX, drag.current.baseX + event.clientX - drag.current.startX)),
      y: Math.min(limitY, Math.max(-limitY, drag.current.baseY + event.clientY - drag.current.startY)),
    });
  }
  function onHandlePointerUp(event: ReactPointerEvent<HTMLDivElement>) {
    if (!drag.current) return;
    drag.current = null;
    try { event.currentTarget.releasePointerCapture(event.pointerId); } catch { /* 已经释放 */ }
  }
  const [chat, setChat] = useState<ChatState>(() => loadTranscript(role));
  const [auto, setAuto] = useState<string[]>(() => loadAuto(role));
  // 换了身份就关掉面板并换一段对话:上一位的对话记录不该给下一位看到。
  useEffect(() => { setView(null); setChat(loadTranscript(role)); setAuto(loadAuto(role)); }, [role]);
  useEffect(() => { saveTranscript(role, chat); }, [role, chat]);
  useEffect(() => { saveAuto(role, auto); }, [role, auto]);
  const grantAuto = (kind: string) => setAuto(previous => (previous.includes(kind) ? previous : [...previous, kind]));
  const revokeAuto = (kind: string | null) => setAuto(previous => (kind === null ? [] : previous.filter(item => item !== kind)));
  if (!canWrite || !status.data?.available) return null;
  const settings = status.data.settings;
  const configured = Boolean(settings && !settings.stale);
  return (
    <div data-business-utility="true" data-assistant-launcher="true" className={cn('relative flex items-stretch gap-1', className)}>
      <button
        type="button"
        data-assistant-open="true"
        aria-haspopup="dialog"
        aria-expanded={view === 'chat'}
        onClick={() => setView('chat')}
        aria-label={COPY.title}
        className={cn(QUIET_ACTION, TOUCH_FLOOR, 'min-w-0 flex-1 gap-2 text-sm', triggerClassName)}
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="size-4 shrink-0">
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 3l1.8 4.6L18.5 9.4l-4.7 1.8L12 15.8l-1.8-4.6L5.5 9.4l4.7-1.8L12 3z" />
          <path strokeLinecap="round" strokeLinejoin="round" d="M5 17l.9 2.1L8 20l-2.1.9L5 23l-.9-2.1L2 20l2.1-.9L5 17z" />
        </svg>
        <span className={iconOnly ? 'sr-only' : 'truncate'}>{COPY.title}</span>
      </button>
      {/* 齿轮:模型设置的入口,就在助手旁边。没配 key 时它带一个小点,提醒先来这里。 */}
      <button
        type="button"
        data-assistant-settings-open="true"
        data-assistant-configured={configured ? 'true' : 'false'}
        aria-haspopup="dialog"
        aria-expanded={view === 'settings'}
        aria-label={COPY.settings}
        title={COPY.settings}
        onClick={() => setView('settings')}
        // 齿轮跟着主按钮走。此前它只读 `triggerClassName` 的**真假**给自己补一圈描边(轨道里
        // 那一版每个控件都是描边盒子),而这一排图标按钮里描边是要留给下面「当前身份」那一格的
        // 层级信号 —— 所以 `iconOnly` 时齿轮拿的是同一个 `triggerClassName`,不是一圈自己的框。
        className={cn(QUIET_ACTION, TOUCH_FLOOR, 'relative shrink-0 px-0', iconOnly ? triggerClassName : triggerClassName && 'rounded-md border')}
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="size-4">
          <circle cx="12" cy="12" r="3" />
          <path strokeLinecap="round" strokeLinejoin="round" d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
        </svg>
        {!configured ? <span aria-hidden="true" className="absolute end-1.5 top-1.5 size-2 rounded-full bg-primary" /> : null}
      </button>
      <Dialog open={view !== null} onOpenChange={opened => { if (!opened) setView(null); }}>
        <DialogContent
          data-assistant-panel={view ?? 'closed'}
          className="flex max-h-[88vh] w-[min(96vw,48rem)] max-w-none flex-col gap-3 sm:max-w-none"
          style={{ marginLeft: offset.x, marginTop: offset.y }}
        >
          <DialogHeader
            data-assistant-drag-handle="true"
            className="shrink-0 cursor-move touch-none select-none"
            onPointerDown={onHandlePointerDown}
            onPointerMove={onHandlePointerMove}
            onPointerUp={onHandlePointerUp}
            onPointerCancel={onHandlePointerUp}
          >
            <DialogTitle>{view === 'settings' ? COPY.settings : COPY.title}</DialogTitle>
            <DialogDescription>{view === 'settings' ? COPY.hint : COPY.intro}</DialogDescription>
          </DialogHeader>
          {view === 'chat' ? (
            <div className="flex min-h-0 flex-1 flex-col gap-3">
              <AssistantChat key={role} chat={chat} setChat={setChat} configured={configured} onNeedSettings={() => setView('settings')}
                capabilities={status.data.capabilities as readonly Capability[]} auto={auto} grantAuto={grantAuto}
                profiles={(status.data.profiles ?? []) as readonly Profile[]} activeProfileId={status.data.activeProfileId ?? null} />
            </div>
          ) : null}
          {view === 'settings' ? (
            <div className="min-h-0 overflow-y-auto">
              <AssistantSettings key={role} presets={status.data.presets} settings={settings} auto={auto} revokeAuto={revokeAuto}
                profiles={(status.data.profiles ?? []) as readonly Profile[]} activeProfileId={status.data.activeProfileId ?? null}
                mcp={(status.data.mcp ?? { admin: false, servers: [] }) as McpStatus} skills={(status.data.skills ?? { admin: false, skills: [] }) as SkillsStatus} onSaved={changed => {
                // 换了提供方、地址或模型就开新对话:上一个模型说过的话(尤其是「我查不到 X」)会
                // 被下一个模型当成事实接着说 —— 实测一段剧本服务的对话让 DeepSeek 声称没有员工表。
                if (changed) setChat(() => EMPTY_CHAT);
                setView('chat');
              }} />
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}

type StoredSettings = { provider: string; protocol: 'openai' | 'anthropic'; baseUrl: string; model: string; keyHint: string; source: 'account' | 'builtin'; stale?: boolean } | null;
type ChatProps = { chat: ChatState; setChat: (update: (previous: ChatState) => ChatState) => void };

function AssistantChat({ chat, setChat, configured, onNeedSettings, capabilities, auto, grantAuto, profiles, activeProfileId }: ChatProps & {
  configured: boolean; onNeedSettings: () => void; capabilities: readonly Capability[]; auto: readonly string[]; grantAuto: (kind: string) => void;
  profiles: readonly Profile[]; activeProfileId: string | null;
}) {
  const utils = trpc.useUtils();
  const selectProfile = trpc.manusDomain.assistantSelectProfile.useMutation({ onSuccess: () => utils.manusDomain.assistantStatus.invalidate() });
  const invalidate = useInvalidateDomain();
  const chatMutation = trpc.manusDomain.assistantChat.useMutation();
  const execute = trpc.manusDomain.assistantExecute.useMutation();
  const { messages, proposal, notes } = chat;
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  // 不是错误的说明(比如「工作簿有 3 张表,读了第一张」):灰字,不红。
  const [notice, setNotice] = useState('');
  // 等模型的这段时间自己计:「正在处理…」旁边显示已经等了几秒,并且能停。停不是取消服务端那次
  // 调用(它会自己在时限内结束),是不再等它:代数一加,迟到的结果一律丢掉。
  const [pending, setPending] = useState<number | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const generation = useRef(0);
  useEffect(() => {
    if (pending === null) { setElapsed(0); return; }
    const timer = setInterval(() => setElapsed(Math.round((Date.now() - pending) / 1000)), 1000);
    return () => clearInterval(timer);
  }, [pending]);
  const busy = pending !== null || execute.isPending;
  const log = useRef<HTMLDivElement>(null);
  useEffect(() => { log.current?.scrollTo({ top: log.current.scrollHeight }); }, [messages, proposal, busy]);

  async function continueWith(transcript: Message[]) {
    setError('');
    // 先把已经有的(人刚说的那句、确认/拒绝的结果)画出来,再去等模型 —— 发出去的话要立刻看见。
    setChat(previous => ({ ...previous, messages: transcript, proposal: null }));
    const mine = ++generation.current;
    setPending(Date.now());
    try {
      const turn = await chatMutation.mutateAsync({ messages: transcript });
      if (mine !== generation.current) return;
      const next = [...transcript, ...(turn.messages as Message[])];
      const proposed = turn.kind === 'proposal' && turn.proposal ? (turn.proposal as Proposal) : null;
      setChat(previous => ({ ...previous, messages: next, proposal: proposed }));
      // 名单里的那类改动不再问,直接执行 —— 删除从不在名单里。
      if (proposed && proposed.tool !== 'delete_record' && proposed.tool !== 'import_table' && auto.includes(kindKey(proposed))) {
        setPending(null);
        await decide(true, { target: proposed, base: next, automatic: true });
        return;
      }
    } catch (failure) {
      if (mine !== generation.current) return;
      const text = errorMessage(failure);
      if (text === 'ASSISTANT_NOT_CONFIGURED') { setError(COPY.notConfigured); onNeedSettings(); return; }
      setError(text);
    } finally {
      if (mine === generation.current) setPending(null);
    }
  }
  function stop() {
    if (pending === null) return;
    generation.current += 1;
    setPending(null);
    setError(COPY.stopped);
  }
  function send() {
    const text = draft.trim();
    if ((!text && pendingAttachments.length === 0) || busy || proposal) return;
    setDraft('');
    const attachments = pendingAttachments;
    setPendingAttachments([]);
    void continueWith([...messages, { role: 'user', content: text, ...(attachments.length ? { attachments } : {}) }]);
  }
  const [rememberKind, setRememberKind] = useState(false);
  const [pendingAttachments, setPendingAttachments] = useState<Attachment[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);
  const writeBatch = useWriteRecordBatch();
  // import_table 的关系列要按目标实体的候选解析;hook 每次渲染都调,提案不是导入时字段为空。
  const importEntity = proposal?.tool === 'import_table' ? CONTRACT.entities.find(item => item.name === proposal.entity) : undefined;
  const importFields = useMemo<readonly FieldContract[]>(() => importEntity?.fields ?? [], [importEntity]);
  const relationOptions = useRelationOptions(importFields);

  // `ArrayLike<File>` 而不是 `FileList`:剪贴板那条路要先给图片补一个带扩展名的文件名,
  // 补完拿到的是一个 `File[]`,而 `FileList` 是只读的、构造不出来。选择器那条路照旧直接传。
  // Ctrl+V / Cmd+V 把剪贴板里的图片直接贴进输入框。
  //
  // 截图工具给的 `File` 常常**没有可用的文件名**:Chrome 叫它 `image.png`,而从别处复制过来的
  // 那一份 `name` 是空串。这不是个小事 —— 图片走的是 `withFileName(dataUrl, file.name)`,
  // 而可存的 data URL 要文件名带扩展名 + SHA-256 两样都齐,缺一样只在**运行时**回 400,
  // 静态门一个字都不会说。所以这里先按 MIME 补一个带扩展名的名字再交给 `attachFiles`。
  //
  // 只在剪贴板真带了文件时 `preventDefault`:纯文本的粘贴必须原样工作,而某些平台在贴图片时
  // 同时给一段 `<img>` 的 HTML,不拦就会在输入框里多出一串标记。
  const PASTE_EXTENSION: Record<string, string> = {
    'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp',
    'image/gif': 'gif', 'image/bmp': 'bmp', 'image/svg+xml': 'svg',
  };
  function namedForPaste(file: File, index: number): File {
    const hasExtension = /\.[A-Za-z0-9]{1,8}$/u.test(file.name ?? '');
    if (file.name && hasExtension) return file;
    const extension = PASTE_EXTENSION[file.type] ?? file.type.split('/').pop()?.replace(/[^a-z0-9]/giu, '') ?? 'bin';
    // 秒级时间戳 + 序号:一次贴两张的名字不能撞,撞了两张在待发区里分不出谁是谁。
    const stamp = new Date().toISOString().replace(/[-:T]/gu, '').slice(0, 14);
    return new File([file], `${COPY.pastedImage}-${stamp}-${index + 1}.${extension}`, { type: file.type });
  }
  function onPaste(event: ClipboardEvent<HTMLTextAreaElement>) {
    const data = event.clipboardData;
    if (!data) return;
    const files = Array.from(data.files ?? []);
    if (files.length === 0) return;
    event.preventDefault();
    void attachFiles(files.map(namedForPaste));
  }

  async function attachFiles(files: ArrayLike<File> | null) {
    if (!files) return;
    const problems: string[] = [];
    const notes: string[] = [];
    const added: Attachment[] = [];
    const sheetNote = (name: string, sheets: string[]) => (sheets.length > 1
      ? [COPY.sheetsNote.replace('{file}', name).replace('{n}', String(sheets.length)).replace('{first}', sheets[0]).replace('{others}', sheets.slice(1).join(', '))]
      : []);
    const asDocument = (id: string, name: string, text: string): Attachment => ({ kind: 'document', id, name, text: text.slice(0, DOCUMENT_TEXT_LIMIT), ...(text.length > DOCUMENT_TEXT_LIMIT ? { truncated: true } : {}) });
    for (const file of Array.from(files)) {
      if (pendingAttachments.length + added.length >= ATTACHMENT_LIMIT) break;
      if (file.size > FILE_LIMIT_BYTES) { problems.push(`${file.name}: ${COPY.fileTooLarge}`); continue; }
      const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
      const id = newAttachmentId();
      try {
        if (file.type.startsWith('image/')) {
          const dataUrl = await new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = () => reject(reader.error); reader.readAsDataURL(file); });
          const named = withFileName(dataUrl, file.name);
          const digest = await sha256OfDataUrl(named);
          IMAGE_STORE.set(id, digest ? withFileDigest(named, digest) : named);
          added.push({ kind: 'image', id, name: file.name, mime: file.type, dataUrl });
        } else if (['csv', 'tsv', 'txt'].includes(extension) || file.type === 'text/csv' || file.type === 'text/plain') {
          const parsed = parseDelimited(await file.text());
          TABLE_ROWS.set(id, parsed);
          added.push({ kind: 'table', id, name: file.name, header: parsed.header, sampleRows: parsed.rows.slice(0, 5), rowCount: parsed.rows.length });
        } else if (['xlsx', 'xls'].includes(extension)) {
          // 装了 SheetJS(import.xlsx 能力包)就用它;没装就用自带的最小读取器 —— 一份 Excel 拖进来
          // 不该只得到一句「另存为 CSV」。.xls(老格式)只有 SheetJS 认。
          const bytes = new Uint8Array(await file.arrayBuffer());
          let table: { header: string[]; rows: string[][]; warnings: string[]; sheets?: string[] };
          try { table = await parseWorkbook(bytes); }
          catch (failure) {
            const missing = /Cannot find|Failed to fetch|import|MIME type|module/iu.test(String(failure));
            if (!missing) { problems.push(`${file.name}: ${errorMessage(failure)}`); continue; }
            try { table = await parseXlsxLite(bytes); }
            catch (lite) { problems.push(`${file.name}: ${extension === 'xls' ? COPY.xlsxMissing : errorMessage(lite)}`); continue; }
          }
          // 多张工作表不是错:说一句读了哪张,灰字。
          notes.push(...sheetNote(file.name, table.sheets ?? []));
          TABLE_ROWS.set(id, { header: table.header, rows: table.rows });
          added.push({ kind: 'table', id, name: file.name, header: table.header, sampleRows: table.rows.slice(0, 5), rowCount: table.rows.length });
        } else if (extension === 'pdf' || file.type === 'application/pdf') {
          // PDF 不在浏览器里解析:整个文件交给模型,能读 PDF 的模型(OpenAI、Anthropic)直接读;不能的会拒绝,错误会显示出来。
          const dataUrl = await new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = () => reject(reader.error); reader.readAsDataURL(file); });
          added.push({ kind: 'file', id, name: file.name, mime: 'application/pdf', dataUrl: dataUrl.replace(/^data:[^;,]*/u, 'data:application/pdf') });
        } else if (extension === 'docx') {
          const extracted = await extractDocxText(new Uint8Array(await file.arrayBuffer()));
          if (!extracted.text.trim()) { problems.push(`${file.name}: ${COPY.emptyDocument}`); continue; }
          added.push(asDocument(id, file.name, extracted.text));
        } else if (extension === 'pptx') {
          const extracted = await extractPptxText(new Uint8Array(await file.arrayBuffer()));
          if (!extracted.text.trim()) { problems.push(`${file.name}: ${COPY.emptyDocument}`); continue; }
          added.push(asDocument(id, file.name, extracted.text));
        } else if (['md', 'markdown', 'json'].includes(extension) || file.type === 'text/markdown' || file.type === 'application/json') {
          const text = await file.text();
          if (!text.trim()) { problems.push(`${file.name}: ${COPY.emptyDocument}`); continue; }
          added.push(asDocument(id, file.name, text));
        } else {
          problems.push(`${file.name}: ${COPY.unsupportedFile}`);
        }
      } catch (failure) {
        problems.push(`${file.name}: ${errorMessage(failure)}`);
      }
    }
    if (added.length) setPendingAttachments(previous => [...previous, ...added]);
    setError(problems.join(' '));
    setNotice(notes.join(' '));
    if (fileInput.current) fileInput.current.value = '';
  }
  const attachmentNamed = (id: string) => {
    for (const message of messages) if (message.role === 'user') for (const item of message.attachments ?? []) if (item.id === id) return item.name;
    return id;
  };
  /** `{{attachment:<id>}}` → 可存的 data URL;附件没了就抛,卡片上会说明。 */
  function resolvePlaceholders(data: Record<string, unknown>): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(data)) {
      const match = typeof value === 'string' ? PLACEHOLDER.exec(value) : null;
      if (!match) { out[key] = value; continue; }
      const stored = IMAGE_STORE.get(match[1]);
      if (!stored) throw new Error(COPY.attachmentMissing);
      out[key] = stored;
    }
    return out;
  }
  /** 整张表在浏览器里:按模型给的映射校验、分批写库,一批 256 行、一批一个事务。 */
  async function runImport(current: Proposal): Promise<{ imported: number; refused: number; problems: { line: number; why: string }[] }> {
    const table = current.attachmentId ? TABLE_ROWS.get(current.attachmentId) : undefined;
    if (!table || !current.mapping) throw new Error(COPY.attachmentMissing);
    const fields: ImportField[] = importFields.filter(field => field.derived !== true).map(field => ({
      name: field.name, label: field.label, type: field.type, required: field.required, derived: field.derived, options: field.options, optionLabels: field.optionLabels,
    }));
    const planned = planImport({ header: table.header, rows: table.rows, mapping: current.mapping, fields, relationChoices: relationOptions });
    const ready = importableRows(planned);
    const refused = planned.filter(row => row.problems.length > 0);
    let imported = 0;
    for (let start = 0; start < ready.length; start += 256) {
      const chunk = ready.slice(start, start + 256);
      await writeBatch.write(chunk.map(row => ({ entity: current.entity, data: row.values })));
      imported += chunk.length;
    }
    return { imported, refused: refused.length, problems: refused.slice(0, 20).map(row => ({ line: row.line, why: row.problems.map(item => `${item.field}: ${item.why}`).join('; ') })) };
  }
  async function decide(apply: boolean, options: { target?: Proposal; base?: Message[]; automatic?: boolean } = {}) {
    const current = options.target ?? proposal;
    if (!current || (options.target ? false : busy)) return;
    const base = options.base ?? messages;
    if (apply && !options.automatic && rememberKind && !composioExecute(current) && current.tool !== 'delete_record' && current.tool !== 'import_table') grantAuto(kindKey(current));
    setRememberKind(false);
    setChat(previous => ({ ...previous, proposal: null }));
    let outcome: { executed: unknown } | { declined: true } | { error: string };
    let noteText: string;
    if (apply) {
      try {
        if (current.tool === 'import_table') {
          const result = await runImport(current);
          outcome = { executed: { ok: true, ...result } };
          noteText = COPY.imported.replace('{n}', String(result.imported)) + (result.refused ? `，${COPY.refused.replace('{n}', String(result.refused))}` : '');
        } else {
          const executed = await execute.mutateAsync({
            tool: current.tool as Exclude<Proposal['tool'], 'import_table'>, entity: current.entity,
            ...(current.id ? { id: current.id } : {}), ...(current.data ? { data: resolvePlaceholders(current.data) } : {}),
            ...(current.to ? { to: current.to } : {}), ...(current.actionId ? { actionId: current.actionId } : {}),
            ...(current.mcpServer ? { mcpServer: current.mcpServer, mcpTool: current.mcpTool, mcpArgs: current.mcpArgs ?? {} } : {}),
          });
          outcome = { executed };
          noteText = options.automatic ? COPY.autoApplied : COPY.applied;
        }
        await invalidate();
      } catch (failure) {
        outcome = { error: errorMessage(failure) };
        noteText = errorMessage(failure);
      }
    } else {
      outcome = { declined: true };
      noteText = COPY.declined;
    }
    setChat(previous => ({ ...previous, notes: { ...previous.notes, [current.toolCallId]: noteText } }));
    await continueWith([...base, proposalResult(current, outcome)]);
  }
  // 提案卡上印字段标签,不印字段名:`items` 对读者是「菜品明细」。
  function fieldLabel(entity: string, field: string): string {
    return CONTRACT.entities.find(item => item.name === entity)?.fields.find(item => item.name === field)?.label ?? field;
  }
  // 空状态给几句按这个角色能查、能建的实体生成的示例问题,点一下就进输入框。
  const suggestions = useMemo(() => {
    const readable = capabilities.filter(item => item.read).slice(0, 2).map(item => COPY.askList.replace('{label}', item.label));
    const creatable = capabilities.filter(item => item.create).slice(0, 1).map(item => COPY.askCreate.replace('{label}', item.label));
    return [...readable, ...creatable];
  }, [capabilities]);
  function reset() {
    setChat(() => EMPTY_CHAT);
    setError('');
  }
  const [copiedAt, setCopiedAt] = useState<number | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  // 文本框随内容长高,到 10rem 封顶再滚动(ChatGPT / Claude 的输入框都这样);发出去或编辑重发时也跟着变。
  useEffect(() => {
    const element = input.current;
    if (!element) return;
    element.style.height = 'auto';
    element.style.height = `${Math.min(element.scrollHeight, 160)}px`;
  }, [draft]);
  async function copyMessage(index: number) {
    const message = messages[index];
    if (!message || message.role === 'tool') return;
    try {
      await navigator.clipboard.writeText(message.content);
    } catch {
      // 非安全上下文没有 clipboard API:退回选中一段隐藏文本再 execCommand。
      const area = document.createElement('textarea');
      area.value = message.content; area.setAttribute('readonly', ''); area.style.position = 'fixed'; area.style.opacity = '0';
      document.body.append(area); area.select();
      try { document.execCommand('copy'); } finally { area.remove(); }
    }
    setCopiedAt(index);
    setTimeout(() => setCopiedAt(current => (current === index ? null : current)), 1500);
  }
  // 一个用户消息的「回合」:从它开始,到下一条用户消息之前。
  function turnEnd(index: number): number {
    let end = index + 1;
    while (end < messages.length && messages[end].role !== 'user') end += 1;
    return end;
  }
  // 编辑重发:内容回到输入框,记录截到这句之前 —— 重发就是从这里重新开始。
  function editMessage(index: number) {
    const message = messages[index];
    if (!message || message.role !== 'user' || busy) return;
    setDraft(message.content);
    setChat(previous => ({ ...previous, messages: previous.messages.slice(0, index), proposal: null }));
    setError('');
    input.current?.focus();
  }
  // 删除:用户消息连同它的整个回合一起删;助手消息连同它带出的工具结果一起删。
  function removeMessage(index: number) {
    const message = messages[index];
    if (!message || busy) return;
    let end = index + 1;
    if (message.role === 'user') end = turnEnd(index);
    else while (end < messages.length && messages[end].role === 'tool') end += 1;
    setChat(previous => ({
      ...previous,
      messages: [...previous.messages.slice(0, index), ...previous.messages.slice(end)],
      proposal: previous.proposal && index <= previous.messages.length ? null : previous.proposal,
    }));
    setError('');
  }
  const visible = useMemo(() => messages.map((message, index) => ({ message, index })).filter(item => item.message.role !== 'tool'), [messages]);
  return (
    <>
      <div ref={log} data-assistant-log="true" className="min-h-[14rem] flex-1 space-y-3 overflow-y-auto pb-4 pe-1">
        {messages.length === 0 && !busy ? (
          <div className="space-y-2">
            {suggestions.length ? (
              <div className="flex flex-wrap gap-2" data-assistant-suggestions="true">
                {suggestions.map(text => (
                  <button key={text} type="button" onClick={() => { setDraft(text); input.current?.focus(); }} className={cn(QUIET_ACTION, 'rounded-full border text-sm')}>{text}</button>
                ))}
              </div>
            ) : null}
            {!configured ? (
              <p className="text-sm">
                <span className="text-muted-foreground">{COPY.notConfigured}</span>{' '}
                <button type="button" data-assistant-go-settings="true" onClick={onNeedSettings} className={cn(QUIET_ACTION, 'align-baseline')}>{COPY.settings}</button>
              </p>
            ) : null}
          </div>
        ) : null}
        {visible.map(({ message, index }) => {
          const actions = (
            <div className={MESSAGE_ACTIONS_ROW} data-assistant-message-actions="true">
              <button type="button" data-assistant-copy="true" aria-label={copiedAt === index ? COPY.copied : COPY.copy} title={copiedAt === index ? COPY.copied : COPY.copy}
                onClick={() => { void copyMessage(index); }} className={cn(MESSAGE_ACTION, FOCUS_RING, copiedAt === index && 'text-[var(--business-status-success-foreground,inherit)]')}>
                {copiedAt === index ? <CheckIcon /> : <CopyIcon />}
              </button>
              {message.role === 'user' ? (
                <button type="button" data-assistant-edit="true" aria-label={COPY.edit} title={COPY.edit} onClick={() => editMessage(index)} className={cn(MESSAGE_ACTION, FOCUS_RING)}><EditIcon /></button>
              ) : null}
              <button type="button" data-assistant-remove="true" aria-label={COPY.deleteMessage} title={COPY.deleteMessage} onClick={() => removeMessage(index)} className={cn(MESSAGE_ACTION, FOCUS_RING)}><TrashIcon /></button>
            </div>
          );
          if (message.role === 'user') {
            return (
              <div key={index} data-assistant-message="user" className="group ms-auto flex max-w-[80%] flex-col items-end gap-0.5">
                {message.attachments?.length ? (
                  <div className="flex flex-wrap justify-end gap-1.5" data-assistant-attachments="true">
                    {message.attachments.map(item => item.kind === 'image'
                      ? (item.dataUrl ? <img key={item.id} src={item.dataUrl} alt={item.name} className="h-16 max-w-[8rem] rounded-lg border object-cover" /> : <span key={item.id} className="rounded-full border px-2 py-0.5 text-xs">{COPY.imageValue} · {item.name}</span>)
                      : <span key={item.id} className="rounded-full border px-2 py-0.5 text-xs">{attachmentChip(item)}</span>)}
                  </div>
                ) : null}
                {message.content ? <p className="whitespace-pre-wrap rounded-2xl rounded-br-md bg-primary px-3.5 py-2 text-sm leading-relaxed text-primary-foreground">{message.content}</p> : null}
                {actions}
              </div>
            );
          }
          if (message.role === 'assistant') {
            const reads = (message.toolCalls ?? []).filter(call => !notes[call.id] && !(proposal && proposal.toolCallId === call.id)).length;
            const noted = (message.toolCalls ?? []).filter(call => notes[call.id]);
            return (
              <div key={index} data-assistant-message="assistant" className="group flex max-w-[92%] flex-col items-start gap-0.5">
                {message.content ? (
                  <div className="max-w-full overflow-x-auto rounded-2xl rounded-bl-md bg-muted/50 px-3.5 py-2.5 text-sm leading-relaxed [&_p]:my-1 [&_ul]:my-1 [&_ol]:my-1 [&_li]:my-0.5 [&_table]:my-2 [&_pre]:my-2 [&_h1]:my-2 [&_h2]:my-2 [&_h3]:my-1.5">
                    {/* Markdown 渲染:表格、列表、代码块,以及 mermaid 代码块画成图。模板自带 Streamdown,
                        AIChatBox 用的就是它;这里不再自己画纯文本。 */}
                    <Streamdown>{message.content}</Streamdown>
                  </div>
                ) : null}
                {reads > 0 || noted.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5 px-1 text-xs text-muted-foreground">
                    {reads > 0 ? <span>{COPY.looked} ×{reads}</span> : null}
                    {noted.map(call => <span key={call.id} className="rounded-full bg-muted px-2 py-0.5">{notes[call.id]}</span>)}
                  </div>
                ) : null}
                {message.content ? actions : null}
              </div>
            );
          }
          return null;
        })}
        {proposal ? (
          <div data-assistant-proposal="true" className="max-w-[92%] space-y-2 rounded-2xl border border-primary/30 border-s-4 border-s-primary bg-card px-4 py-3 shadow-sm">
            <p className="text-sm font-medium">{COPY.confirmTitle}</p>
            {proposal.tool === 'import_table' ? (
              <div className="space-y-2 text-sm" data-assistant-import="true">
                <p className="font-medium">{COPY.importTitle.replace('{n}', String(proposal.rowCount ?? 0)).replace('{label}', proposal.entityLabel)} <span className="font-normal text-muted-foreground">· {proposal.tableName}</span></p>
                <dl className="grid grid-cols-[auto_auto_1fr] gap-x-2 gap-y-1">
                  {Object.entries(proposal.mapping ?? {}).map(([column, field]) => (
                    <div key={column} className="contents">
                      <dt className="text-muted-foreground">{column}</dt><dd aria-hidden="true">→</dd><dd className="min-w-0 break-words">{fieldLabel(proposal.entity, field)}</dd>
                    </div>
                  ))}
                </dl>
                {(() => {
                  const table = proposal.attachmentId ? TABLE_ROWS.get(proposal.attachmentId) : undefined;
                  const left = table ? table.header.filter(column => !(proposal.mapping ?? {})[column]) : [];
                  return left.length ? <p className="text-xs text-muted-foreground">{COPY.unmapped}: {left.join('、')}</p> : null;
                })()}
                {proposal.attachmentId && !TABLE_ROWS.has(proposal.attachmentId) ? <p role="alert" className="text-xs">{COPY.attachmentMissing}</p> : null}
              </div>
            ) : null}
            {proposal.tool === 'mcp_call' ? (
              <div className="space-y-2 text-sm" data-assistant-mcp-call="true">
                <p><span className="font-medium">{COPY.external}</span> · {proposal.entityLabel}</p>
                {composioCalls(proposal) ? composioCalls(proposal)!.map((call, index) => (
                  <div key={index} data-assistant-composio-call={call.slug} className="space-y-1 rounded-md border px-3 py-2">
                    <p className="font-medium">{call.slug}</p>
                    {Object.keys(call.args).length ? (
                      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
                        {Object.entries(call.args).map(([key, value]) => (
                          <div key={key} className="contents"><dt className="text-muted-foreground">{key}</dt><dd className="min-w-0 break-words">{typeof value === 'string' ? value : JSON.stringify(value)}</dd></div>
                        ))}
                      </dl>
                    ) : null}
                  </div>
                )) : proposal.mcpArgs && Object.keys(proposal.mcpArgs).length ? (
                  <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
                    {Object.entries(proposal.mcpArgs).map(([key, value]) => (
                      <div key={key} className="contents"><dt className="text-muted-foreground">{key}</dt><dd className="min-w-0 break-words">{typeof value === 'string' ? value : JSON.stringify(value)}</dd></div>
                    ))}
                  </dl>
                ) : null}
              </div>
            ) : null}
            <p className={cn('text-sm', (proposal.tool === 'import_table' || proposal.tool === 'mcp_call') && 'hidden')}>
              <span className="font-medium">{verbCopy(proposal.tool)}</span> · {proposal.entityLabel}
              {proposal.recordName ? <span> · {proposal.recordName}</span> : proposal.id ? <span className="text-muted-foreground"> · {proposal.id}</span> : null}
              {proposal.to ? <span> → {toLabel(proposal)}</span> : null}
              {proposal.actionId ? <span> · {proposal.actionId}</span> : null}
            </p>
            {proposal.data && Object.keys(proposal.data).length > 0 ? (
              <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
                {Object.entries(proposal.data).map(([field, value]) => (
                  <div key={field} className="contents">
                    <dt className="text-muted-foreground">{fieldLabel(proposal.entity, field)}</dt>
                    <dd className="min-w-0 break-words">{typeof value === 'string' && PLACEHOLDER.test(value)
                      ? `${COPY.imageValue} · ${attachmentNamed(PLACEHOLDER.exec(value)![1])}`
                      : typeof value === 'string' ? value : JSON.stringify(value)}</dd>
                  </div>
                ))}
              </dl>
            ) : null}
            {proposal.tool !== 'delete_record' && proposal.tool !== 'import_table' && !composioExecute(proposal) ? (
              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                <input type="checkbox" data-assistant-remember="true" checked={rememberKind} onChange={event => setRememberKind(event.target.checked)} className="size-4" />
                <span>{COPY.autoOffer}（{verbCopy(proposal.tool)} · {proposal.entityLabel}）</span>
              </label>
            ) : null}
            <div className="flex flex-wrap gap-2">
              <button type="button" data-assistant-apply="true" onClick={() => { void decide(true); }}
                className={proposal.tool === 'delete_record' ? DESTRUCTIVE_ACTION : PRIMARY_ACTION}>{COPY.apply}</button>
              <button type="button" data-assistant-decline="true" onClick={() => { void decide(false); }} className={SECONDARY_ACTION}>{COPY.decline}</button>
            </div>
          </div>
        ) : null}
        {busy ? (
          <p role="status" className="flex items-center gap-2 px-1 text-sm text-muted-foreground">
            <span aria-hidden="true" className="inline-block size-2 animate-pulse rounded-full bg-primary/70" />
            <span>{COPY.thinking}{elapsed >= 3 ? ` ${elapsed}s` : ''}</span>
            {pending !== null ? <button type="button" data-assistant-stop="true" onClick={stop} className={cn(QUIET_ACTION, 'min-h-8 px-2 text-xs')}>{COPY.stop}</button> : null}
          </p>
        ) : null}
        {error ? <p role="alert" className="px-1 text-sm text-[var(--business-status-danger-foreground,inherit)]">{error}</p> : null}
        {notice ? <p role="status" data-assistant-notice="true" className="px-1 text-xs text-muted-foreground">{notice}</p> : null}
      </div>
      {/* shrink-0:弹窗到了高度上限时,flex 会把这一行压扁,textarea 就溢出到上边框上面 ——
          看起来像输入框中间横着一条线。能压缩的只有上面的消息区。 */}
      {/* 输入区照业界的「作曲器」形状:一张卡,上面是附件条,中间是会长高的文本框,底下一排工具 ——
          左边回形针和模型切换,右边新对话与圆形发送。回形针不再孤零零地横在文本框外面。 */}
      <form className="mt-1 shrink-0 border-t pt-3" onSubmit={event => { event.preventDefault(); send(); }}>
        <div data-assistant-composer="true" className="rounded-2xl border bg-card px-3 pb-2 pt-2 focus-within:ring-2 focus-within:ring-ring/40">
          {pendingAttachments.length ? (
            <div className="mb-2 flex flex-wrap gap-1.5" data-assistant-pending-attachments="true">
              {pendingAttachments.map(item => (
                <span key={item.id} className="inline-flex items-center gap-1 rounded-full border bg-muted/40 px-2 py-0.5 text-xs">
                  {item.kind === 'image' ? <img src={item.dataUrl} alt="" className="size-5 rounded-md object-cover" /> : null}
                  <span>{attachmentChip(item)}</span>
                  <button type="button" aria-label={COPY.deleteMessage} onClick={() => setPendingAttachments(previous => previous.filter(other => other.id !== item.id))} className={cn(MESSAGE_ACTION, FOCUS_RING, 'size-5')}><TrashIcon /></button>
                </span>
              ))}
            </div>
          ) : null}
          <textarea
            ref={input}
            aria-label={COPY.chat}
            data-assistant-input="true"
            rows={2}
            value={draft}
            placeholder={COPY.placeholder}
            onChange={event => setDraft(event.target.value)}
            onPaste={onPaste}
            onKeyDown={event => {
              if (event.key === 'Enter' && !event.shiftKey && !(event.nativeEvent as { isComposing?: boolean }).isComposing) {
                event.preventDefault(); send();
              }
            }}
            className="block w-full resize-none border-0 bg-transparent px-1 py-1 text-sm leading-6 outline-none placeholder:text-muted-foreground focus-visible:outline-none"
          />
          <div className="mt-1 flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1">
              <input ref={fileInput} type="file" multiple accept="image/png,image/jpeg,image/webp,image/gif,.png,.jpg,.jpeg,.webp,.gif,.csv,.tsv,.txt,.xlsx,.xls,.pdf,.docx,.pptx,.md,.json" className="hidden" data-assistant-file="true" onChange={event => { void attachFiles(event.target.files); }} />
              <button type="button" data-assistant-attach="true" aria-label={COPY.attach} title={COPY.attach} onClick={() => fileInput.current?.click()} className={cn(MESSAGE_ACTION, FOCUS_RING, 'size-9 rounded-full')}><ClipIcon /></button>
              {/* 存了不止一套模型时,这里能直接换:换的是「使用中」,对话照旧。 */}
              {profiles.length > 1 ? (
                <select
                  aria-label={COPY.model}
                  data-assistant-profile-switch="true"
                  value={activeProfileId ?? ''}
                  onChange={event => { void selectProfile.mutateAsync({ id: event.target.value }); }}
                  className={cn('h-8 max-w-[11rem] truncate rounded-md border-0 bg-transparent ps-2 pe-6 text-xs text-muted-foreground hover:bg-accent hover:text-accent-foreground', FOCUS_RING)}
                >
                  {profiles.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
                </select>
              ) : null}
            </div>
            <div className="flex items-center gap-2">
              <span className="hidden text-xs text-muted-foreground sm:inline">{COPY.enterHint}</span>
              {messages.length > 0 ? (
                <button type="button" data-assistant-reset="true" onClick={reset} className={cn(QUIET_ACTION, 'min-h-8 px-2 text-xs')}>{COPY.clear}</button>
              ) : null}
              <button type="submit" data-assistant-send="true" aria-label={COPY.send} title={COPY.send} className={cn('inline-flex size-9 items-center justify-center rounded-full bg-primary text-primary-foreground transition-opacity hover:opacity-90', FOCUS_RING)}><SendIcon /></button>
            </div>
          </div>
        </div>
      </form>
    </>
  );
}

function autoKindLabel(kind: string): string {
  const [tool, ...rest] = kind.split(':') as [Proposal['tool'], ...string[]];
  const entity = rest.join(':');
  const label = CONTRACT.entities.find(item => item.name === entity)?.label ?? entity;
  return `${verbCopy(tool)} · ${label}`;
}

function AssistantSettings({ presets, settings, auto, revokeAuto, profiles, activeProfileId, mcp, skills, onSaved }: {
  presets: readonly Preset[]; settings: StoredSettings; auto: readonly string[]; revokeAuto: (kind: string | null) => void;
  profiles: readonly Profile[]; activeProfileId: string | null; mcp: McpStatus; skills: SkillsStatus; onSaved?: (changed: boolean) => void;
}) {
  const utils = trpc.useUtils();
  const save = trpc.manusDomain.assistantSaveSettings.useMutation();
  const test = trpc.manusDomain.assistantTestSettings.useMutation();
  const remove = trpc.manusDomain.assistantClearSettings.useMutation();
  const select = trpc.manusDomain.assistantSelectProfile.useMutation();
  const blank = useMemo<SettingsForm>(() => {
    const first = presets[0];
    return first
      ? { name: '', provider: first.id, protocol: first.protocol, baseUrl: first.baseUrl, model: first.model, apiKey: '' }
      : { name: '', provider: 'custom', protocol: 'openai', baseUrl: '', model: '', apiKey: '' };
  }, [presets]);
  // 没有任何一套时直接开着表单;有了就先看列表,点「添加」或「编辑」才展开。
  const [form, setForm] = useState<SettingsForm | null>(profiles.length === 0 ? blank : null);
  // 最后一套也删掉了:表单再次展开,不留一个空列表。
  useEffect(() => { if (profiles.length === 0) setForm(previous => previous ?? blank); }, [profiles.length, blank]);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  // 人主动选了「自定义」。另一半判据(存着的名字不在清单里)在下面按 form 现算,不进状态。
  const [customModelChosen, setCustomModel] = useState(false);
  const editing = form?.id ? profiles.find(item => item.id === form.id) : undefined;
  const busy = save.isPending || test.isPending || remove.isPending || select.isPending;

  function startEdit(profile: Profile) {
    setNotice(null);
    setForm({ id: profile.id, name: profile.name, provider: profile.provider, protocol: profile.protocol, baseUrl: profile.baseUrl, model: profile.model, apiKey: '' });
  }
  function choosePreset(id: string) {
    const preset = presets.find(item => item.id === id);
    if (!preset) return;
    // 换提供方就回到那一档的下拉:上一档的模型名在这一档几乎肯定不存在。
    setCustomModel(false);
    setForm(previous => previous && ({
      ...previous, provider: preset.id, protocol: preset.protocol,
      baseUrl: preset.customBaseUrl ? previous.baseUrl : preset.baseUrl,
      model: preset.customBaseUrl ? previous.model : preset.model,
    }));
  }
  function validate(current: SettingsForm, requireKey: boolean): string | null {
    if (!/^https?:\/\/\S+$/u.test(current.baseUrl.trim())) return COPY.urlRequired;
    if (requireKey && !current.apiKey.trim()) return COPY.keyRequired;
    return null;
  }
  async function refresh() { await utils.manusDomain.assistantStatus.invalidate(); }
  async function onSave() {
    if (busy || !form) return;
    const problem = validate(form, !editing || Boolean(editing.stale));
    if (problem) { setNotice({ tone: 'error', text: problem }); return; }
    try {
      const saved = await save.mutateAsync({ ...form, name: form.name.trim() || `${presets.find(item => item.id === form.provider)?.label ?? form.provider} · ${form.model.trim()}` });
      setNotice({ tone: 'ok', text: COPY.saved });
      await refresh();
      // 新加的一套直接成为使用中;改的是使用中的那套且模型/地址变了 —— 两种都算换了模型。
      const changed = !editing || (editing.id === activeProfileId && (editing.model !== saved.model || editing.baseUrl !== saved.baseUrl));
      setForm(null);
      onSaved?.(changed);
    } catch (failure) { setNotice({ tone: 'error', text: errorMessage(failure) }); }
  }
  async function onTest() {
    if (busy || !form) return;
    const problem = validate(form, !editing || Boolean(editing.stale));
    if (problem) { setNotice({ tone: 'error', text: problem }); return; }
    try {
      const result = await test.mutateAsync(form);
      setNotice(result.ok ? { tone: 'ok', text: COPY.testOk } : { tone: 'error', text: result.error });
    } catch (failure) { setNotice({ tone: 'error', text: errorMessage(failure) }); }
  }
  async function onRemove(profile: Profile) {
    if (busy) return;
    try {
      await remove.mutateAsync({ id: profile.id });
      if (form?.id === profile.id) setForm(null);
      await refresh();
    } catch (failure) { setNotice({ tone: 'error', text: errorMessage(failure) }); }
  }
  async function onUse(profile: Profile) {
    if (busy || profile.id === activeProfileId) return;
    try {
      await select.mutateAsync({ id: profile.id });
      await refresh();
      onSaved?.(true);
    } catch (failure) { setNotice({ tone: 'error', text: errorMessage(failure) }); }
  }
  const preset = form ? presets.find(item => item.id === form.provider) : undefined;
  const knownModels = preset?.models ?? [];
  // 存着的名字不在清单里(代理上的模型、清单没跟上的新模型、已下线的旧模型)时,一开始就是
  // 输入框 —— 下拉找不到当前值会显示成清单里的第一项,那等于替人改了配置。
  const customModel = customModelChosen
    || (knownModels.length > 0 && form?.model !== undefined && !knownModels.includes(form.model));
  // 三个页签,默认落在模型上 —— 没配密钥时那一节是唯一有事可做的。
  const [tab, setTab] = useState<'model' | 'skills' | 'servers'>('model');
  const TABS = [
    { id: 'model' as const, label: COPY.tabModel },
    { id: 'skills' as const, label: COPY.tabSkills },
    { id: 'servers' as const, label: COPY.tabServers },
  ];
  return (
    <div data-assistant-settings="true" className="space-y-4">
      {settings?.source === 'builtin' ? <p className="text-sm text-muted-foreground">{COPY.builtin}</p> : null}
      {/* 页签行。`role="tablist"` 与每个面板的 `role="tabpanel"` 成对 —— 读屏器要靠这对
          关系才说得出「三选一」,而不是念出三个孤立按钮。 */}
      <div role="tablist" aria-label={COPY.settings} className="flex flex-wrap gap-1 border-b pb-2">
        {TABS.map(item => (
          <button
            key={item.id}
            type="button"
            role="tab"
            id={`assistant-tab-${item.id}`}
            aria-selected={item.id === tab}
            aria-controls={`assistant-panel-${item.id}`}
            data-assistant-settings-tab={item.id}
            onClick={() => setTab(item.id)}
            className={cn(SETTINGS_TAB, FOCUS_RING, item.id === tab && 'bg-accent font-medium text-accent-foreground')}
          >
            {item.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id="assistant-panel-model" aria-labelledby="assistant-tab-model" hidden={tab !== 'model'} className="space-y-4">
      <section data-assistant-profiles="true" className="space-y-2">
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm font-medium">{COPY.profiles}</p>
          {form && !form.id ? null : (
            <button type="button" data-assistant-add-profile="true" onClick={() => { setNotice(null); setForm(blank); }} className={cn(QUIET_ACTION, 'min-h-8 px-2 text-xs')}>{COPY.addProfile}</button>
          )}
        </div>
        {profiles.length === 0 ? null : (
          <ul className="divide-y rounded-2xl border">
            {profiles.map(profile => (
              <li key={profile.id} data-assistant-profile={profile.id} data-assistant-profile-active={profile.id === activeProfileId ? 'true' : 'false'} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm">
                <span className="min-w-0 flex-1">
                  <span className="font-medium">{profile.name}</span>
                  <span className="ms-2 text-xs text-muted-foreground">{profile.model} · {presets.find(item => item.id === profile.provider)?.label ?? profile.provider} · {profile.keyHint}</span>
                  {profile.stale ? <span role="alert" className="ms-2 text-xs">{COPY.stale}</span> : null}
                </span>
                {profile.id === activeProfileId
                  ? <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">{COPY.inUse}</span>
                  : <button type="button" data-assistant-use-profile={profile.id} onClick={() => { void onUse(profile); }} className={cn(QUIET_ACTION, 'min-h-8 px-2 text-xs')}>{COPY.use}</button>}
                <button type="button" data-assistant-edit-profile={profile.id} onClick={() => startEdit(profile)} className={cn(QUIET_ACTION, 'min-h-8 px-2 text-xs')}>{COPY.editProfile}</button>
                <button type="button" data-assistant-remove-profile={profile.id} onClick={() => { void onRemove(profile); }} className={cn(QUIET_ACTION, 'min-h-8 px-2 text-xs')}>{COPY.deleteMessage}</button>
              </li>
            ))}
          </ul>
        )}
      </section>
      {form ? (
        <form data-assistant-profile-form="true" className="space-y-3 rounded-2xl border px-4 py-3" onSubmit={event => { event.preventDefault(); void onSave(); }}>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="assistant-provider">{COPY.provider}</Label>
              <select id="assistant-provider" className={FIELD} value={form.provider} onChange={event => choosePreset(event.target.value)}>
                {presets.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
                {!preset ? <option value={form.provider}>{form.provider}</option> : null}
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="assistant-model">{COPY.model}</Label>
              {/* 已知的几个画成下拉,最后一档是「自定义」。清单**不是白名单**:它会过期,而代理后面
                  挂什么模型只有配它的人知道 —— 所以存着的名字只要不在清单里,这里一开始就是
                  输入框(`customModel`),不会被下拉悄悄改成清单里的第一个。 */}
              {knownModels.length > 0 ? (
                <select
                  id="assistant-model-choice"
                  aria-label={COPY.model}
                  data-assistant-model-choice="true"
                  className={FIELD}
                  value={customModel ? CUSTOM_MODEL : form.model}
                  onChange={event => {
                    const chosen = event.target.value;
                    if (chosen === CUSTOM_MODEL) { setCustomModel(true); return; }
                    setCustomModel(false);
                    setForm(previous => previous && ({ ...previous, model: chosen }));
                  }}
                >
                  {knownModels.map(name => <option key={name} value={name}>{name}</option>)}
                  <option value={CUSTOM_MODEL}>{COPY.modelCustom}</option>
                </select>
              ) : null}
              {knownModels.length === 0 || customModel ? (
                <Input id="assistant-model" value={form.model} placeholder={preset?.model || 'model-name'} autoComplete="off"
                  aria-label={COPY.model}
                  onChange={event => setForm(previous => previous && ({ ...previous, model: event.target.value }))} />
              ) : null}
              {knownModels.length > 0 ? <p className="text-xs text-muted-foreground">{COPY.modelHint}</p> : null}
            </div>
            <div className="space-y-1 sm:col-span-2">
              <Label htmlFor="assistant-base-url">{COPY.baseUrl}</Label>
              <Input id="assistant-base-url" value={form.baseUrl} placeholder="https://…" autoComplete="off" inputMode="url"
                onChange={event => setForm(previous => previous && ({ ...previous, baseUrl: event.target.value }))} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="assistant-api-key">{COPY.apiKey}{editing && !editing.stale ? <span className="ms-2 text-xs text-muted-foreground">{COPY.savedKey}: {editing.keyHint}</span> : null}</Label>
              <Input id="assistant-api-key" type="password" value={form.apiKey} autoComplete="off" placeholder={editing && !editing.stale ? COPY.keepKey : 'sk-…'}
                onChange={event => setForm(previous => previous && ({ ...previous, apiKey: event.target.value }))} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="assistant-profile-name">{COPY.profileName}</Label>
              <Input id="assistant-profile-name" value={form.name} placeholder={`${preset?.label ?? form.provider} · ${form.model || preset?.model || ''}`} autoComplete="off"
                onChange={event => setForm(previous => previous && ({ ...previous, name: event.target.value }))} />
            </div>
          </div>
          {notice ? <p role={notice.tone === 'error' ? 'alert' : 'status'} className={cn('text-sm', notice.tone === 'error' ? 'text-[var(--business-status-danger-foreground,inherit)]' : 'text-[var(--business-status-success-foreground,inherit)]')}>{notice.text}</p> : null}
          {busy ? <p role="status" className="text-sm text-muted-foreground">{COPY.thinking}</p> : null}
          <div className="flex flex-wrap gap-2">
            <button type="submit" data-assistant-save="true" className={PRIMARY_ACTION}>{COPY.save}</button>
            <button type="button" data-assistant-test="true" onClick={() => { void onTest(); }} className={SECONDARY_ACTION}>{COPY.test}</button>
            {profiles.length > 0 ? <button type="button" data-assistant-cancel-profile="true" onClick={() => { setForm(null); setNotice(null); }} className={QUIET_ACTION}>{COPY.cancel}</button> : null}
          </div>
        </form>
      ) : notice ? <p role={notice.tone === 'error' ? 'alert' : 'status'} className="text-sm">{notice.text}</p> : null}
      </div>
      <div role="tabpanel" id="assistant-panel-skills" aria-labelledby="assistant-tab-skills" hidden={tab !== 'skills'} className="space-y-4">
        <SkillsSettings skills={skills} roles={mcp.admin ? mcp.roles : []} />
      </div>
      <div role="tabpanel" id="assistant-panel-servers" aria-labelledby="assistant-tab-servers" hidden={tab !== 'servers'} className="space-y-4">
        <McpSettings mcp={mcp} />
      </div>
      {/* 名单空着的时候整节不画。这一节是「撤销」用的 —— 它列出你勾过「以后这类改动直接执行」的
          那些动词,好让你反悔。一个人没勾过任何东西时,它印的是一句「没有」,而设置页上已经排着
          另外两节同样在说「还没有」;三句「还没有」摞在一起,读者要读三遍才知道三处都不用管。
          这条能力本来也不靠这里被发现:它是提案卡上的那个勾选框。 */}
      {/* 名单空着时整节不画。这一节的用处是**撤销** —— 列出你勾过「以后这类改动直接执行」的动词,
          好让你反悔。一个人没勾过任何东西时它只能印一句「没有」,而设置页上已经排着另外两节在说
          「还没有」;三句摞在一起,读者要读三遍才知道三处都不用管。这条能力也不靠这里被发现:
          它是提案卡上那个勾选框。上面两节空着仍然画,因为它们各自带一个「添加」按钮,是入口。 */}
      {auto.length > 0 ? (
        <section data-assistant-auto-list="true" className="space-y-2 rounded-2xl bg-muted/40 px-4 py-3">
          <p className="text-sm font-medium">{COPY.autoSection}</p>
          <ul className="space-y-1">
            {auto.map(kind => (
              <li key={kind} className="flex items-center justify-between gap-3 text-sm">
                <span>{autoKindLabel(kind)}</span>
                <button type="button" data-assistant-revoke={kind} onClick={() => revokeAuto(kind)} className={cn(QUIET_ACTION, 'min-h-8 px-2 text-xs')}>{COPY.revoke}</button>
              </li>
            ))}
            <li><button type="button" data-assistant-revoke-all="true" onClick={() => revokeAuto(null)} className={cn(QUIET_ACTION, 'min-h-8 px-2 text-xs')}>{COPY.revokeAll}</button></li>
          </ul>
        </section>
      ) : null}
    </div>
  );
}

type McpForm = { id?: string; kind: 'http' | 'composio'; name: string; url: string; headersText: string; apiKey: string; toolkitsText: string; scope: 'account' | 'product'; enabled: boolean; allowedRoles: string[] };

const COMPOSIO_BASE_URL = 'https://backend.composio.dev';

/** `Name: value` 每行一个 → 对象。空文本返回 undefined(= 编辑时沿用已存的)。 */
function parseHeaderLines(text: string): Record<string, string> | undefined {
  const lines = text.split('\n').map(line => line.trim()).filter(Boolean);
  if (!lines.length) return undefined;
  const headers: Record<string, string> = {};
  for (const line of lines) {
    const at = line.indexOf(':');
    if (at <= 0) continue;
    headers[line.slice(0, at).trim().toLowerCase()] = line.slice(at + 1).trim();
  }
  return headers;
}

// 助手技能:管理员写规程,其他角色只看到自己能用哪几条。
type SkillForm = { id?: string; name: string; description: string; body: string; enabled: boolean; allowedRoles: string[] };

function SkillsSettings({ skills, roles }: { skills: SkillsStatus; roles: { id: string; label: string }[] }) {
  const utils = trpc.useUtils();
  const save = trpc.manusDomain.assistantSaveSkill.useMutation();
  const remove = trpc.manusDomain.assistantDeleteSkill.useMutation();
  const [form, setForm] = useState<SkillForm | null>(null);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const busy = save.isPending || remove.isPending;
  if (!skills.admin) {
    return skills.skills.length ? (
      <section data-assistant-skills="true" className="space-y-1 rounded-2xl bg-muted/40 px-4 py-3 text-sm">
        <p className="font-medium">{COPY.skillsSection}</p>
        <ul className="space-y-0.5 text-muted-foreground">
          {skills.skills.map(skill => <li key={skill.id}><span className="text-foreground">{skill.name}</span>{skill.description ? ` · ${skill.description}` : ''}</li>)}
        </ul>
      </section>
    ) : null;
  }
  const blank: SkillForm = { name: '', description: '', body: '', enabled: true, allowedRoles: [] };
  const update = (patch: Partial<SkillForm>) => setForm(previous => previous && ({ ...previous, ...patch }));
  async function refresh() { await utils.manusDomain.assistantStatus.invalidate(); }
  async function onSave() {
    if (busy || !form) return;
    if (!form.name.trim() || !form.body.trim()) { setNotice({ tone: 'error', text: COPY.required }); return; }
    try {
      await save.mutateAsync({ ...(form.id ? { id: form.id } : {}), name: form.name.trim(), description: form.description.trim(), body: form.body.trim(), enabled: form.enabled, allowedRoles: form.allowedRoles });
      setNotice({ tone: 'ok', text: COPY.saved });
      setForm(null);
      await refresh();
    } catch (failure) { setNotice({ tone: 'error', text: errorMessage(failure) }); }
  }
  async function onRemove(id: string) {
    if (busy) return;
    try { await remove.mutateAsync({ id }); if (form?.id === id) setForm(null); await refresh(); }
    catch (failure) { setNotice({ tone: 'error', text: errorMessage(failure) }); }
  }
  return (
    <section data-assistant-skills="true" className="space-y-2 rounded-2xl bg-muted/40 px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium">{COPY.skillsSection}</p>
        {form && !form.id ? null : <button type="button" data-assistant-skill-add="true" onClick={() => { setNotice(null); setForm(blank); }} className={cn(QUIET_ACTION, 'min-h-8 px-2 text-xs')}>{COPY.skillAdd}</button>}
      </div>
      <p className="text-xs text-muted-foreground">{COPY.skillsHint}</p>
      {skills.skills.length === 0 ? <p className="text-sm text-muted-foreground">{COPY.skillsNone}</p> : (
        <ul className="divide-y rounded-2xl border bg-card">
          {skills.skills.map(skill => (
            <li key={skill.id} data-assistant-skill={skill.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm">
              <span className="min-w-0 flex-1">
                <span className="font-medium">{skill.name}</span>
                {skill.description ? <span className="ms-2 text-xs text-muted-foreground">{skill.description}</span> : null}
                {skill.allowedRoles.length ? <span className="ms-2 text-xs text-muted-foreground">{skill.allowedRoles.join(', ')}</span> : null}
              </span>
              <span className={cn('rounded-full px-2 py-0.5 text-xs', skill.enabled ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground')}>{skill.enabled ? COPY.mcpEnabled : COPY.mcpDisabled}</span>
              <button type="button" data-assistant-skill-edit={skill.id} onClick={() => { setNotice(null); setForm({ id: skill.id, name: skill.name, description: skill.description, body: skill.body, enabled: skill.enabled, allowedRoles: skill.allowedRoles }); }} className={cn(QUIET_ACTION, 'min-h-8 px-2 text-xs')}>{COPY.editProfile}</button>
              <button type="button" data-assistant-skill-remove={skill.id} onClick={() => { void onRemove(skill.id); }} className={cn(QUIET_ACTION, 'min-h-8 px-2 text-xs')}>{COPY.deleteMessage}</button>
            </li>
          ))}
        </ul>
      )}
      {form ? (
        <form data-assistant-skill-form="true" className="space-y-3 rounded-2xl border bg-card px-4 py-3" onSubmit={event => { event.preventDefault(); void onSave(); }}>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="assistant-skill-name">{COPY.profileName}</Label>
              <Input id="assistant-skill-name" value={form.name} autoComplete="off" maxLength={80} onChange={event => update({ name: event.target.value })} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="assistant-skill-description">{COPY.skillDescription}</Label>
              <Input id="assistant-skill-description" value={form.description} autoComplete="off" maxLength={300} onChange={event => update({ description: event.target.value })} />
            </div>
            <div className="space-y-1 sm:col-span-2">
              <Label htmlFor="assistant-skill-body">{COPY.skillBody}</Label>
              <textarea id="assistant-skill-body" rows={8} value={form.body} maxLength={20000} onChange={event => update({ body: event.target.value })} className={cn(FIELD, 'text-sm')} />
            </div>
            <div className="space-y-1 sm:col-span-2">
              <p className="text-sm font-medium">{COPY.mcpRoles}</p>
              <div className="flex flex-wrap gap-3">
                {roles.map(role => (
                  <label key={role.id} className="flex items-center gap-1.5 text-sm">
                    <input type="checkbox" className="size-4" checked={form.allowedRoles.includes(role.id)} onChange={event => update({ allowedRoles: event.target.checked ? [...form.allowedRoles, role.id] : form.allowedRoles.filter(item => item !== role.id) })} />
                    <span>{role.label}</span>
                  </label>
                ))}
              </div>
            </div>
            <label className="flex items-center gap-1.5 text-sm">
              <input type="checkbox" className="size-4" data-assistant-skill-enabled="true" checked={form.enabled} onChange={event => update({ enabled: event.target.checked })} />
              <span>{COPY.mcpEnabled}</span>
            </label>
          </div>
          {notice ? <p role={notice.tone === 'error' ? 'alert' : 'status'} className={cn('text-sm break-words', notice.tone === 'error' ? 'text-[var(--business-status-danger-foreground,inherit)]' : 'text-[var(--business-status-success-foreground,inherit)]')}>{notice.text}</p> : null}
          {busy ? <p role="status" className="text-sm text-muted-foreground">{COPY.thinking}</p> : null}
          <div className="flex flex-wrap gap-2">
            <button type="submit" data-assistant-skill-save="true" className={PRIMARY_ACTION}>{COPY.save}</button>
            <button type="button" onClick={() => { setForm(null); setNotice(null); }} className={QUIET_ACTION}>{COPY.cancel}</button>
          </div>
        </form>
      ) : notice ? <p role={notice.tone === 'error' ? 'alert' : 'status'} className="text-sm">{notice.text}</p> : null}
    </section>
  );
}

// 管理员才有的一节:产品级的 MCP 服务器。其他角色只看到自己能用哪几台。
function McpSettings({ mcp }: { mcp: McpStatus }) {
  const utils = trpc.useUtils();
  const save = trpc.manusDomain.assistantSaveMcpServer.useMutation();
  const remove = trpc.manusDomain.assistantDeleteMcpServer.useMutation();
  const test = trpc.manusDomain.assistantTestMcpServer.useMutation();
  const [form, setForm] = useState<McpForm | null>(null);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const busy = save.isPending || remove.isPending || test.isPending;
  // 会话是在对话里按需建的,状态查询不会因此失效;打开设置时刷新一次,人数才对。
  useEffect(() => { void utils.manusDomain.assistantStatus.invalidate(); }, [utils]);
  if (!mcp.admin) {
    return mcp.servers.length ? (
      <section data-assistant-mcp="true" className="space-y-1 rounded-2xl bg-muted/40 px-4 py-3 text-sm">
        <p className="font-medium">{COPY.mcpSection}</p>
        <p className="text-muted-foreground">{mcp.servers.map(server => server.name).join('、')}</p>
      </section>
    ) : null;
  }
  const blank = (kind: McpForm['kind']): McpForm => ({ kind, name: kind === 'composio' ? 'Composio' : '', url: kind === 'composio' ? COMPOSIO_BASE_URL : '', headersText: '', apiKey: '', toolkitsText: '', scope: 'account', enabled: true, allowedRoles: [] });
  const editForm = (server: McpServerView): McpForm => ({ id: server.id, kind: server.kind, name: server.name, url: server.url, headersText: '', apiKey: '', toolkitsText: server.toolkits.join(', '), scope: server.scope, enabled: server.enabled, allowedRoles: server.allowedRoles });
  const toolkitsOf = (text: string) => text.split(/[,\s，、]+/u).map(item => item.trim()).filter(Boolean);
  async function refresh() { await utils.manusDomain.assistantStatus.invalidate(); }
  /** 表单 → 两条过程共用的输入;composio 不送空 key(= 沿用已存的)。 */
  function validate(current: McpForm): string | null {
    if (current.kind === 'composio') {
      if (!current.id && !current.apiKey.trim()) return COPY.keyRequired;
      if (current.url.trim() && !/^https?:\/\/\S+$/u.test(current.url.trim())) return COPY.urlRequired;
      return null;
    }
    return /^https?:\/\/\S+$/u.test(current.url.trim()) ? null : COPY.urlRequired;
  }
  async function onSave() {
    if (busy || !form) return;
    const problem = validate(form);
    if (problem) { setNotice({ tone: 'error', text: problem }); return; }
    try {
      if (form.kind === 'composio') {
        await save.mutateAsync({ ...(form.id ? { id: form.id } : {}), kind: 'composio', name: form.name.trim() || 'Composio', url: form.url.trim() || COMPOSIO_BASE_URL, ...(form.apiKey.trim() ? { apiKey: form.apiKey.trim() } : {}), toolkits: toolkitsOf(form.toolkitsText), scope: form.scope, enabled: form.enabled, allowedRoles: form.allowedRoles });
      } else {
        const headers = parseHeaderLines(form.headersText);
        await save.mutateAsync({ ...(form.id ? { id: form.id } : {}), kind: 'http', name: form.name.trim() || form.url.trim(), url: form.url.trim(), ...(headers || !form.id ? { headers: headers ?? {} } : {}), enabled: form.enabled, allowedRoles: form.allowedRoles });
      }
      setNotice({ tone: 'ok', text: COPY.saved });
      setForm(null);
      await refresh();
    } catch (failure) { setNotice({ tone: 'error', text: errorMessage(failure) }); }
  }
  async function onTest() {
    if (busy || !form) return;
    const problem = validate(form);
    if (problem) { setNotice({ tone: 'error', text: problem }); return; }
    try {
      const result = form.kind === 'composio'
        ? await test.mutateAsync({ ...(form.id ? { id: form.id } : {}), kind: 'composio', url: form.url.trim() || COMPOSIO_BASE_URL, ...(form.apiKey.trim() ? { apiKey: form.apiKey.trim() } : {}), toolkits: toolkitsOf(form.toolkitsText) })
        : await (() => { const headers = parseHeaderLines(form.headersText); return test.mutateAsync({ ...(form.id ? { id: form.id } : {}), kind: 'http', url: form.url.trim(), ...(headers ? { headers } : {}) }); })();
      setNotice(result.ok
        ? { tone: 'ok', text: `${COPY.mcpTools.replace('{n}', String(result.tools.length))}: ${result.tools.map(tool => tool.name).join(', ')}` }
        : { tone: 'error', text: result.error });
    } catch (failure) { setNotice({ tone: 'error', text: errorMessage(failure) }); }
  }
  async function onRemove(id: string) {
    if (busy) return;
    try { await remove.mutateAsync({ id }); if (form?.id === id) setForm(null); await refresh(); }
    catch (failure) { setNotice({ tone: 'error', text: errorMessage(failure) }); }
  }
  const update = (patch: Partial<McpForm>) => setForm(previous => previous && ({ ...previous, ...patch }));
  return (
    <section data-assistant-mcp="true" className="space-y-2 rounded-2xl bg-muted/40 px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium">{COPY.mcpSection}</p>
        {form && !form.id ? null : (
          <span className="flex flex-wrap gap-1">
            <button type="button" data-assistant-mcp-composio="true" onClick={() => { setNotice(null); setForm(blank('composio')); }} className={cn(QUIET_ACTION, 'min-h-8 px-2 text-xs')}>{COPY.composioAdd}</button>
            <button type="button" data-assistant-mcp-add="true" onClick={() => { setNotice(null); setForm(blank('http')); }} className={cn(QUIET_ACTION, 'min-h-8 px-2 text-xs')}>{COPY.mcpAdd}</button>
          </span>
        )}
      </div>
      <p className="text-xs text-muted-foreground">{COPY.mcpHint}</p>
      {mcp.servers.length === 0 ? <p className="text-sm text-muted-foreground">{COPY.mcpNone}</p> : (
        <ul className="divide-y rounded-2xl border bg-card">
          {mcp.servers.map(server => (
            <li key={server.id} data-assistant-mcp-server={server.id} data-assistant-mcp-kind={server.kind} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm">
              <span className="min-w-0 flex-1">
                <span className="font-medium">{server.name}</span>
                {server.kind === 'composio' ? (
                  <span className="ms-2 text-xs text-muted-foreground">
                    Composio · {server.toolkits.length ? server.toolkits.join(', ') : '*'} · {server.scope === 'product' ? COPY.composioScopeProduct : COPY.composioScopeAccount} · {COPY.composioSessions.replace('{n}', String(server.sessionCount))}
                  </span>
                ) : <span className="ms-2 break-all text-xs text-muted-foreground">{server.url}</span>}
                {server.allowedRoles.length ? <span className="ms-2 text-xs text-muted-foreground">{server.allowedRoles.join(', ')}</span> : null}
              </span>
              <span className={cn('rounded-full px-2 py-0.5 text-xs', server.enabled ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground')}>{server.enabled ? COPY.mcpEnabled : COPY.mcpDisabled}</span>
              <button type="button" data-assistant-mcp-edit={server.id} onClick={() => { setNotice(null); setForm(editForm(server)); }} className={cn(QUIET_ACTION, 'min-h-8 px-2 text-xs')}>{COPY.editProfile}</button>
              <button type="button" data-assistant-mcp-remove={server.id} onClick={() => { void onRemove(server.id); }} className={cn(QUIET_ACTION, 'min-h-8 px-2 text-xs')}>{COPY.deleteMessage}</button>
            </li>
          ))}
        </ul>
      )}
      {form ? (
        <form data-assistant-mcp-form={form.kind} className="space-y-3 rounded-2xl border bg-card px-4 py-3" onSubmit={event => { event.preventDefault(); void onSave(); }}>
          {form.kind === 'composio' ? <p className="text-xs text-muted-foreground">{COPY.composioHint}</p> : null}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="assistant-mcp-name">{COPY.profileName}</Label>
              <Input id="assistant-mcp-name" value={form.name} autoComplete="off" onChange={event => update({ name: event.target.value })} />
            </div>
            {form.kind === 'composio' ? (
              <>
                <div className="space-y-1">
                  <Label htmlFor="assistant-mcp-key">{COPY.composioKey}</Label>
                  <Input id="assistant-mcp-key" type="password" value={form.apiKey} placeholder={form.id ? COPY.mcpKeepHeaders : 'ck_…'} autoComplete="off" onChange={event => update({ apiKey: event.target.value })} />
                  <p className="text-xs text-muted-foreground">{COPY.composioKeyHint}</p>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="assistant-mcp-toolkits">{COPY.composioToolkits}</Label>
                  <Input id="assistant-mcp-toolkits" value={form.toolkitsText} placeholder="gmail, slack, notion" autoComplete="off" onChange={event => update({ toolkitsText: event.target.value })} />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="assistant-mcp-scope">{COPY.composioScope}</Label>
                  <select id="assistant-mcp-scope" className={FIELD} value={form.scope} onChange={event => update({ scope: event.target.value === 'product' ? 'product' : 'account' })}>
                    <option value="account">{COPY.composioScopeAccount}</option>
                    <option value="product">{COPY.composioScopeProduct}</option>
                  </select>
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <Label htmlFor="assistant-mcp-url">{COPY.composioBaseUrl}</Label>
                  <Input id="assistant-mcp-url" value={form.url} placeholder={COMPOSIO_BASE_URL} autoComplete="off" inputMode="url" onChange={event => update({ url: event.target.value })} />
                </div>
              </>
            ) : (
              <>
                <div className="space-y-1">
                  <Label htmlFor="assistant-mcp-url">{COPY.mcpUrl}</Label>
                  <Input id="assistant-mcp-url" value={form.url} placeholder="https://…/mcp" autoComplete="off" inputMode="url" onChange={event => update({ url: event.target.value })} />
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <Label htmlFor="assistant-mcp-headers">{COPY.mcpHeaders}</Label>
                  <textarea id="assistant-mcp-headers" rows={2} value={form.headersText} placeholder={form.id ? COPY.mcpKeepHeaders : 'Authorization: Bearer …'} onChange={event => update({ headersText: event.target.value })} className={cn(FIELD, 'font-mono text-xs')} />
                </div>
              </>
            )}
            <div className="space-y-1 sm:col-span-2">
              <p className="text-sm font-medium">{COPY.mcpRoles}</p>
              <div className="flex flex-wrap gap-3">
                {mcp.roles.map(role => (
                  <label key={role.id} className="flex items-center gap-1.5 text-sm">
                    <input type="checkbox" className="size-4" checked={form.allowedRoles.includes(role.id)} onChange={event => update({ allowedRoles: event.target.checked ? [...form.allowedRoles, role.id] : form.allowedRoles.filter(item => item !== role.id) })} />
                    <span>{role.label}</span>
                  </label>
                ))}
              </div>
            </div>
            <label className="flex items-center gap-1.5 text-sm">
              <input type="checkbox" className="size-4" data-assistant-mcp-enabled="true" checked={form.enabled} onChange={event => update({ enabled: event.target.checked })} />
              <span>{COPY.mcpEnabled}</span>
            </label>
          </div>
          {notice ? <p role={notice.tone === 'error' ? 'alert' : 'status'} className={cn('text-sm break-words', notice.tone === 'error' ? 'text-[var(--business-status-danger-foreground,inherit)]' : 'text-[var(--business-status-success-foreground,inherit)]')}>{notice.text}</p> : null}
          {busy ? <p role="status" className="text-sm text-muted-foreground">{COPY.thinking}</p> : null}
          <div className="flex flex-wrap gap-2">
            <button type="submit" data-assistant-mcp-save="true" className={PRIMARY_ACTION}>{COPY.save}</button>
            <button type="button" data-assistant-mcp-test="true" onClick={() => { void onTest(); }} className={SECONDARY_ACTION}>{COPY.test}</button>
            <button type="button" onClick={() => { setForm(null); setNotice(null); }} className={QUIET_ACTION}>{COPY.cancel}</button>
          </div>
        </form>
      ) : notice ? <p role={notice.tone === 'error' ? 'alert' : 'status'} className="text-sm">{notice.text}</p> : null}
    </section>
  );
}
