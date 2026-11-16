import { createHash } from 'node:crypto';
import { inflateRawSync } from 'node:zlib';
import type { DomainField } from './types';

// 拒绝一次写入,用产品自己的语言说。
//
// 到这里为止,这两个校验器文件里的 26 句拒绝全是写死的中文字面量。一份交付的 ar-SA 医检
// 控制台因此被量到:界面文案 335/335 是阿拉伯语,而**13 条探过的拒绝路径里 12 条**回中文 ——
// `معرّف المريض 的格式不正确`、`المبلغ المدفوع 不能小于 0`。四个校验器家族全中(枚举成员、
// 格式/正则、数值区间、上传),也就是这个栈里每一个服务端字段校验器。
//
// 语言从哪儿读:`domainPlan.locale`,契约自己声明的那一个键。这是仓库里**已经存在**的那份
// 服务端语言声明 —— `domain-plan.mjs` 编译时写它("The product's own language, on the plan"),
// `contract-runtime.ts` 已经按它做 `localeCompare`。接的是同一个键,不是第二套推断:
// 「同一语义两份实现」是这个仓库反复翻车的那件事,而客户端的 `copy.ts` 住在 `components/`,
// 服务端不该向客户端组件伸手。
//
// 这个文件**不 import `./plan`**,而是由 `field-values.ts` 把那个键喂进来(`useRefusalLocale`)。
// 理由是这个模块到今天为止只有一个 `import type`,而 `import type` 在运行时会被擦掉 ——
// 于是它是这一族里唯一一个能被直接 `import()` 的文件,`result-template.test.mjs` 和
// `upload-remote-origin-reachable.test.mjs` 两条测试正是这么载入它的(其余邻居因为带了
// 无扩展名的值 import,只能走 `stripTypeScriptTypes` + `runInNewContext`)。加一条
// `import { domainPlan } from './plan'` 会把这个唯一的直接入口一起弄坏。
//
// 形状照 `copy.ts` 的 `pick` 抄:每条消息是一张 `{ en, zh, … }` 表,`en` 是不能缺的那一门,
// 因为它是回退。按整标签查一次(`zh-tw` 可以有自己的文案)、再按子标签查一次(`en-GB` 读
// `en`)。一门没写条目的语言落到 `en` —— 英语是一个真答案,而中文对一个阿拉伯语操作员不是。
//
// **中文产品读到的还是原来那一句**:`zh` 那一列逐字是改动前的字面量,所以既有体验不动。
// 契约没声明语言(`locale: null`,源码里那份 conformance fixture 就是)也走 `zh`,和今天一样。
//
// 一张表而不是 26 处 `if`:26 个条件分支只是把一份硬编码变成两份,而且下一门语言要改 26 个
// 地方。`REFUSALS` 是这两个文件所有拒绝的唯一出口,加一门语言是每条消息加一个键。
//
// 占位符而不是拼接:`{label}`、`{bound}`、`{signature}` 让每种语言自己决定词序 —— 土耳其语
// 和韩语把限定语放在名词后面,而 `${label} 不能小于 ${min}` 这种拼法把中文语序焊死在了结构里。
// 保留占位符也是保留**可操作性**:哪个字段、越了哪个界,翻译之后必须还在句子里,不能退化成
// 一句 "invalid value"。
type Copy = Record<string, string> & { en: string };

// 这个产品说哪门话。契约没声明语言时说中文 —— 这是这两个文件到今天为止的全部行为,所以
// 默认值就是它,而不是英文:回到英文会把现有中文产品的文案换掉,而这条修复的前提是既有
// 体验不退化。
let localeTag = 'zh';
let language = 'zh';

/**
 * 产品语言,由持有契约的那一侧喂进来。
 *
 * `field-values.ts` 按 `domainPlan.locale` 调它 —— 那是仓库里已有的那份服务端语言声明。
 * 参数没给出一个能用的标签就**不动**当前值:这个函数是可选的接线,不是一道必须走的门,
 * 所以任何一个只想直接 `import` 这个模块的读者(测试、工具)照旧拿到中文那一列。
 */
export function useRefusalLocale(locale: unknown): void {
  const tag = String(locale ?? '').replace(/_/gu, '-').toLowerCase();
  if (!tag) return;
  localeTag = tag;
  language = tag.split('-')[0] || tag;
}

/** 这两个文件里每一句拒绝。键按 `家族.情形` 命名,和它们被问出来的顺序一致。 */
const REFUSALS: Record<string, Copy> = {
  'upload.notDataUrl': {
    zh: '{label} 需要 data URL',
    en: '{label} must be a data URL',
    ar: '{label} يجب أن يكون عنوان data URL',
    tr: '{label} bir data URL olmalıdır',
    ko: '{label}은(는) data URL이어야 합니다',
    ja: '{label} は data URL である必要があります',
    es: '{label} debe ser una data URL',
    fr: '{label} doit être une data URL',
    de: '{label} muss eine Data-URL sein',
    pt: '{label} deve ser uma data URL',
    ru: '{label} должно быть data URL',
  },
  'upload.remoteAddress': {
    zh: '{label} 需要 https 图片地址或 data URL',
    en: '{label} must be an https image address or a data URL',
    ar: '{label} يجب أن يكون عنوان صورة https أو data URL',
    tr: '{label} bir https görsel adresi ya da data URL olmalıdır',
    ko: '{label}은(는) https 이미지 주소 또는 data URL이어야 합니다',
    ja: '{label} は https 画像アドレスまたは data URL である必要があります',
    es: '{label} debe ser una dirección de imagen https o una data URL',
    fr: '{label} doit être une adresse d’image https ou une data URL',
    de: '{label} muss eine https-Bildadresse oder eine Data-URL sein',
    pt: '{label} deve ser um endereço de imagem https ou uma data URL',
    ru: '{label} должно быть https-адресом изображения или data URL',
  },
  'upload.invalidDataUrl': {
    zh: '{label} 的 data URL 无效',
    en: '{label} has an invalid data URL',
    ar: '{label} يحتوي على data URL غير صالح',
    tr: '{label} geçersiz bir data URL içeriyor',
    ko: '{label}의 data URL이 올바르지 않습니다',
    ja: '{label} の data URL が無効です',
    es: '{label} tiene una data URL no válida',
    fr: '{label} contient une data URL invalide',
    de: '{label} hat eine ungültige Data-URL',
    pt: '{label} tem uma data URL inválida',
    ru: '{label} содержит недопустимый data URL',
  },
  'upload.tooMany': {
    zh: '{label} 最多 {limit} 张',
    en: '{label} accepts at most {limit} images',
    ar: '{label} يقبل {limit} صور كحد أقصى',
    tr: '{label} en fazla {limit} görsel kabul eder',
    ko: '{label}은(는) 최대 {limit}장까지 가능합니다',
    ja: '{label} は最大 {limit} 枚です',
    es: '{label} admite como máximo {limit} imágenes',
    fr: '{label} accepte au maximum {limit} images',
    de: '{label} nimmt höchstens {limit} Bilder auf',
    pt: '{label} aceita no máximo {limit} imagens',
    ru: '{label} принимает не более {limit} изображений',
  },
  'upload.tooLarge': {
    zh: '{label} 超过 {limit}',
    en: '{label} exceeds {limit}',
    ar: '{label} يتجاوز {limit}',
    tr: '{label} {limit} sınırını aşıyor',
    ko: '{label}이(가) {limit}을(를) 초과합니다',
    ja: '{label} が {limit} を超えています',
    es: '{label} supera {limit}',
    fr: '{label} dépasse {limit}',
    de: '{label} überschreitet {limit}',
    pt: '{label} excede {limit}',
    ru: '{label} превышает {limit}',
  },
  'upload.dangerousSignature': {
    zh: '{label} 的文件头 signature 不允许',
    en: '{label} has a file signature that is not allowed',
    ar: '{label} يحتوي على توقيع ملف غير مسموح به',
    tr: '{label} izin verilmeyen bir dosya imzası taşıyor',
    ko: '{label}의 파일 시그니처는 허용되지 않습니다',
    ja: '{label} のファイル署名は許可されていません',
    es: '{label} tiene una firma de archivo no permitida',
    fr: '{label} porte une signature de fichier non autorisée',
    de: '{label} hat eine nicht zugelassene Dateisignatur',
    pt: '{label} tem uma assinatura de arquivo não permitida',
    ru: '{label} имеет недопустимую подпись файла',
  },
  'upload.notAnImage': {
    zh: '{label} 的文件头 signature 不是支持的图片',
    en: '{label} has a file signature that is not a supported image',
    ar: '{label} يحتوي على توقيع ملف ليس صورة مدعومة',
    tr: '{label} desteklenen bir görsel imzası taşımıyor',
    ko: '{label}의 파일 시그니처가 지원되는 이미지가 아닙니다',
    ja: '{label} のファイル署名は対応画像ではありません',
    es: '{label} tiene una firma de archivo que no es una imagen admitida',
    fr: '{label} porte une signature de fichier qui n’est pas une image prise en charge',
    de: '{label} hat eine Dateisignatur, die kein unterstütztes Bild ist',
    pt: '{label} tem uma assinatura de arquivo que não é uma imagem suportada',
    ru: '{label} имеет подпись файла, не являющуюся поддерживаемым изображением',
  },
  'upload.missingExtension': {
    zh: '{label} 缺少文件名扩展名 filename extension',
    en: '{label} is missing a filename extension',
    ar: '{label} يفتقد امتداد اسم الملف',
    tr: '{label} dosya adı uzantısı içermiyor',
    ko: '{label}에 파일 확장자가 없습니다',
    ja: '{label} にファイル拡張子がありません',
    es: '{label} no tiene extensión de nombre de archivo',
    fr: '{label} n’a pas d’extension de nom de fichier',
    de: '{label} hat keine Dateiendung',
    pt: '{label} não tem extensão de nome de arquivo',
    ru: '{label} не содержит расширения имени файла',
  },
  'upload.missingMime': {
    zh: '{label} 缺少 MIME',
    en: '{label} is missing a MIME type',
    ar: '{label} يفتقد نوع MIME',
    tr: '{label} MIME türü içermiyor',
    ko: '{label}에 MIME 유형이 없습니다',
    ja: '{label} に MIME タイプがありません',
    es: '{label} no tiene tipo MIME',
    fr: '{label} n’a pas de type MIME',
    de: '{label} hat keinen MIME-Typ',
    pt: '{label} não tem tipo MIME',
    ru: '{label} не содержит MIME-типа',
  },
  'upload.extensionMismatch': {
    zh: '{label} 的扩展名与 {signature} 文件头不一致',
    en: '{label} has an extension that does not match its {signature} file signature',
    ar: '{label} امتدادُه لا يطابق توقيع ملف {signature}',
    tr: '{label} uzantısı {signature} dosya imzasıyla uyuşmuyor',
    ko: '{label}의 확장자가 {signature} 파일 시그니처와 일치하지 않습니다',
    ja: '{label} の拡張子が {signature} のファイル署名と一致しません',
    es: '{label} tiene una extensión que no coincide con su firma de archivo {signature}',
    fr: '{label} a une extension qui ne correspond pas à sa signature de fichier {signature}',
    de: '{label} hat eine Dateiendung, die nicht zur {signature}-Dateisignatur passt',
    pt: '{label} tem uma extensão que não corresponde à assinatura de arquivo {signature}',
    ru: '{label} имеет расширение, не соответствующее подписи файла {signature}',
  },
  'upload.mimeMismatch': {
    zh: '{label} 的 MIME 与 {signature} 文件头不一致',
    en: '{label} has a MIME type that does not match its {signature} file signature',
    ar: '{label} نوع MIME الخاص به لا يطابق توقيع ملف {signature}',
    tr: '{label} MIME türü {signature} dosya imzasıyla uyuşmuyor',
    ko: '{label}의 MIME 유형이 {signature} 파일 시그니처와 일치하지 않습니다',
    ja: '{label} の MIME タイプが {signature} のファイル署名と一致しません',
    es: '{label} tiene un tipo MIME que no coincide con su firma de archivo {signature}',
    fr: '{label} a un type MIME qui ne correspond pas à sa signature de fichier {signature}',
    de: '{label} hat einen MIME-Typ, der nicht zur {signature}-Dateisignatur passt',
    pt: '{label} tem um tipo MIME que não corresponde à assinatura de arquivo {signature}',
    ru: '{label} имеет MIME-тип, не соответствующий подписи файла {signature}',
  },
  'upload.unrecognizedImage': {
    zh: '{label} 的文件头 signature 无法识别',
    en: '{label} has an unrecognized file signature',
    ar: '{label} يحتوي على توقيع ملف غير معروف',
    tr: '{label} tanınmayan bir dosya imzası taşıyor',
    ko: '{label}의 파일 시그니처를 인식할 수 없습니다',
    ja: '{label} のファイル署名を認識できません',
    es: '{label} tiene una firma de archivo no reconocida',
    fr: '{label} porte une signature de fichier non reconnue',
    de: '{label} hat eine unbekannte Dateisignatur',
    pt: '{label} tem uma assinatura de arquivo não reconhecida',
    ru: '{label} имеет нераспознанную подпись файла',
  },
  'upload.unrecognizedText': {
    zh: '{label} 的文件头或文本格式无法识别',
    en: '{label} has an unrecognized file signature or text format',
    ar: '{label} يحتوي على توقيع ملف أو تنسيق نص غير معروف',
    tr: '{label} tanınmayan bir dosya imzası veya metin biçimi taşıyor',
    ko: '{label}의 파일 시그니처 또는 텍스트 형식을 인식할 수 없습니다',
    ja: '{label} のファイル署名またはテキスト形式を認識できません',
    es: '{label} tiene una firma de archivo o un formato de texto no reconocido',
    fr: '{label} porte une signature de fichier ou un format de texte non reconnu',
    de: '{label} hat eine unbekannte Dateisignatur oder ein unbekanntes Textformat',
    pt: '{label} tem uma assinatura de arquivo ou formato de texto não reconhecido',
    ru: '{label} имеет нераспознанную подпись файла или формат текста',
  },
  'upload.missingDigest': {
    zh: '{label} 缺少 SHA-256 哈希',
    en: '{label} is missing a SHA-256 digest',
    ar: '{label} يفتقد بصمة SHA-256',
    tr: '{label} SHA-256 özeti içermiyor',
    ko: '{label}에 SHA-256 해시가 없습니다',
    ja: '{label} に SHA-256 ハッシュがありません',
    es: '{label} no tiene un resumen SHA-256',
    fr: '{label} n’a pas d’empreinte SHA-256',
    de: '{label} hat keinen SHA-256-Hash',
    pt: '{label} não tem um resumo SHA-256',
    ru: '{label} не содержит хеша SHA-256',
  },
  'upload.digestMismatch': {
    zh: '{label} 的 SHA-256 哈希 digest 不匹配',
    en: '{label} has a SHA-256 digest that does not match its bytes',
    ar: '{label} بصمة SHA-256 الخاصة به لا تطابق بياناته',
    tr: '{label} SHA-256 özeti içeriğiyle uyuşmuyor',
    ko: '{label}의 SHA-256 해시가 내용과 일치하지 않습니다',
    ja: '{label} の SHA-256 ハッシュが内容と一致しません',
    es: '{label} tiene un resumen SHA-256 que no coincide con sus bytes',
    fr: '{label} a une empreinte SHA-256 qui ne correspond pas à son contenu',
    de: '{label} hat einen SHA-256-Hash, der nicht zu den Bytes passt',
    pt: '{label} tem um resumo SHA-256 que não corresponde aos seus bytes',
    ru: '{label} имеет хеш SHA-256, не соответствующий содержимому',
  },
  'field.autonumberShape': {
    zh: '{label} 的自动编号格式不正确',
    en: '{label} has an invalid auto-number format',
    ar: '{label} تنسيق الترقيم التلقائي غير صحيح',
    tr: '{label} otomatik numara biçimi geçersiz',
    ko: '{label}의 자동 번호 형식이 올바르지 않습니다',
    ja: '{label} の自動採番の形式が正しくありません',
    es: '{label} tiene un formato de numeración automática no válido',
    fr: '{label} a un format de numérotation automatique invalide',
    de: '{label} hat ein ungültiges Format für die automatische Nummerierung',
    pt: '{label} tem um formato de numeração automática inválido',
    ru: '{label} имеет недопустимый формат автонумерации',
  },
  'field.notAnEmail': {
    zh: '{label} 不是一个可用的邮箱地址',
    en: '{label} is not a usable email address',
    ar: '{label} ليس عنوان بريد إلكتروني صالحًا',
    tr: '{label} kullanılabilir bir e-posta adresi değil',
    ko: '{label}은(는) 사용할 수 있는 이메일 주소가 아닙니다',
    ja: '{label} は使用できるメールアドレスではありません',
    es: '{label} no es una dirección de correo válida',
    fr: "{label} n'est pas une adresse e-mail utilisable",
    de: '{label} ist keine verwendbare E-Mail-Adresse',
    pt: '{label} não é um endereço de e-mail utilizável',
    ru: '{label} не является допустимым адресом эл. почты',
  },
  'field.notAUrl': {
    zh: '{label} 不是一个可打开的网址',
    en: '{label} is not a usable web address',
    ar: '{label} ليس عنوان ويب صالحًا',
    tr: '{label} kullanılabilir bir web adresi değil',
    ko: '{label}은(는) 열 수 있는 주소가 아닙니다',
    ja: '{label} は開けるURLではありません',
    es: '{label} no es una dirección web válida',
    fr: "{label} n'est pas une adresse web utilisable",
    de: '{label} ist keine verwendbare Webadresse',
    pt: '{label} não é um endereço web utilizável',
    ru: '{label} не является допустимым веб-адресом',
  },
  'field.notAPhone': {
    zh: '{label} 不是一个可拨打的号码',
    en: '{label} is not a usable phone number',
    ar: '{label} ليس رقم هاتف صالحًا',
    tr: '{label} kullanılabilir bir telefon numarası değil',
    ko: '{label}은(는) 사용할 수 있는 전화번호가 아닙니다',
    ja: '{label} は使用できる電話番号ではありません',
    es: '{label} no es un número de teléfono válido',
    fr: "{label} n'est pas un numéro de téléphone utilisable",
    de: '{label} ist keine verwendbare Telefonnummer',
    pt: '{label} não é um número de telefone utilizável',
    ru: '{label} не является допустимым номером телефона',
  },
  'field.notANumber': {
    zh: '{label} 需要一个数字',
    en: '{label} must be a number',
    ar: '{label} يجب أن يكون رقمًا',
    tr: '{label} bir sayı olmalıdır',
    ko: '{label}은(는) 숫자여야 합니다',
    ja: '{label} は数値である必要があります',
    es: '{label} debe ser un número',
    fr: '{label} doit être un nombre',
    de: '{label} muss eine Zahl sein',
    pt: '{label} deve ser um número',
    ru: '{label} должно быть числом',
  },
  'field.unsafeMagnitude': {
    zh: '{label} 超出了可以精确保存的范围',
    en: '{label} is outside the range that can be stored exactly',
    ar: '{label} خارج النطاق الذي يمكن تخزينه بدقة',
    tr: '{label} tam olarak saklanabilecek aralığın dışında',
    ko: '{label}이(가) 정확히 저장할 수 있는 범위를 벗어났습니다',
    ja: '{label} は正確に保存できる範囲を超えています',
    es: '{label} está fuera del rango que puede almacenarse con exactitud',
    fr: '{label} est en dehors de la plage pouvant être stockée exactement',
    de: '{label} liegt außerhalb des exakt speicherbaren Bereichs',
    pt: '{label} está fora do intervalo que pode ser armazenado com exatidão',
    ru: '{label} выходит за пределы точно сохраняемого диапазона',
  },
  'field.notAnInteger': {
    zh: '{label} 需要一个整数',
    en: '{label} must be a whole number',
    ar: '{label} يجب أن يكون عددًا صحيحًا',
    tr: '{label} bir tam sayı olmalıdır',
    ko: '{label}은(는) 정수여야 합니다',
    ja: '{label} は整数である必要があります',
    es: '{label} debe ser un número entero',
    fr: '{label} doit être un nombre entier',
    de: '{label} muss eine ganze Zahl sein',
    pt: '{label} deve ser um número inteiro',
    ru: '{label} должно быть целым числом',
  },
  'field.belowMinimum': {
    zh: '{label} 不能小于 {bound}',
    en: '{label} cannot be less than {bound}',
    ar: '{label} لا يمكن أن يكون أقل من {bound}',
    tr: '{label} {bound} değerinden küçük olamaz',
    ko: '{label}은(는) {bound}보다 작을 수 없습니다',
    ja: '{label} は {bound} より小さくできません',
    es: '{label} no puede ser menor que {bound}',
    fr: '{label} ne peut pas être inférieur à {bound}',
    de: '{label} darf nicht kleiner als {bound} sein',
    pt: '{label} não pode ser menor que {bound}',
    ru: '{label} не может быть меньше {bound}',
  },
  'field.aboveMaximum': {
    zh: '{label} 不能大于 {bound}',
    en: '{label} cannot be greater than {bound}',
    ar: '{label} لا يمكن أن يكون أكبر من {bound}',
    tr: '{label} {bound} değerinden büyük olamaz',
    ko: '{label}은(는) {bound}보다 클 수 없습니다',
    ja: '{label} は {bound} より大きくできません',
    es: '{label} no puede ser mayor que {bound}',
    fr: '{label} ne peut pas être supérieur à {bound}',
    de: '{label} darf nicht größer als {bound} sein',
    pt: '{label} não pode ser maior que {bound}',
    ru: '{label} не может быть больше {bound}',
  },
  'field.tooShort': {
    zh: '{label} 至少需要 {bound} 个字符',
    en: '{label} must be at least {bound} characters',
    ar: '{label} يجب أن يكون {bound} أحرف على الأقل',
    tr: '{label} en az {bound} karakter olmalıdır',
    ko: '{label}은(는) 최소 {bound}자여야 합니다',
    ja: '{label} は {bound} 文字以上である必要があります',
    es: '{label} debe tener al menos {bound} caracteres',
    fr: '{label} doit comporter au moins {bound} caractères',
    de: '{label} muss mindestens {bound} Zeichen lang sein',
    pt: '{label} deve ter pelo menos {bound} caracteres',
    ru: '{label} должно содержать не менее {bound} символов',
  },
  'field.tooLong': {
    zh: '{label} 最多 {bound} 个字符',
    en: '{label} must be at most {bound} characters',
    ar: '{label} يجب ألا يزيد عن {bound} أحرف',
    tr: '{label} en fazla {bound} karakter olmalıdır',
    ko: '{label}은(는) 최대 {bound}자여야 합니다',
    ja: '{label} は {bound} 文字以内である必要があります',
    es: '{label} debe tener como máximo {bound} caracteres',
    fr: '{label} doit comporter au plus {bound} caractères',
    de: '{label} darf höchstens {bound} Zeichen lang sein',
    pt: '{label} deve ter no máximo {bound} caracteres',
    ru: '{label} должно содержать не более {bound} символов',
  },
  // 引用完整性的那句拒绝（`repository.ts` 的 `removeRecord`）。它原来是写死的中文字面量：
  // 一份 pt-BR 的租赁台账删客户时答「还有 5 条记录引用它（Contrato 2、Evento 1、Orçamento 2），
  // 先处理这些记录再删除」——判据本身是对的，说给读者听的那半不是这个产品的语言。这张表
  // 是这两个文件里所有拒绝唯一的出口，所以它也该走这里。
  'record.stillReferenced': {
    zh: '还有 {count} 条记录引用它（{detail}），先处理这些记录再删除',
    en: '{count} record(s) still reference this one ({detail}). Handle them before deleting it.',
    ar: 'لا يزال {count} سجلاً يشير إلى هذا السجل ({detail}). عالجها قبل الحذف.',
    tr: 'Bu kaydı hâlâ {count} kayıt kullanıyor ({detail}). Silmeden önce onları düzenleyin.',
    ko: '아직 {count}건이 이 레코드를 참조합니다({detail}). 삭제하기 전에 정리하세요.',
    ja: 'このレコードはまだ {count} 件から参照されています（{detail}）。削除する前に処理してください。',
    es: 'Todavía hay {count} registro(s) que hacen referencia a este ({detail}). Resuélvelos antes de eliminarlo.',
    fr: '{count} enregistrement(s) référencent encore celui-ci ({detail}). Traitez-les avant de le supprimer.',
    de: '{count} Datensätze verweisen noch auf diesen ({detail}). Bearbeiten Sie sie vor dem Löschen.',
    pt: 'Ainda há {count} registro(s) que fazem referência a este ({detail}). Resolva-os antes de excluí-lo.',
    ru: 'На эту запись всё ещё ссылаются {count} записей ({detail}). Разберитесь с ними перед удалением.',
  },
  'field.patternMismatch': {
    zh: '{label} 的格式不正确',
    en: '{label} has an incorrect format',
    ar: '{label} تنسيقه غير صحيح',
    tr: '{label} biçimi geçersiz',
    ko: '{label}의 형식이 올바르지 않습니다',
    ja: '{label} の形式が正しくありません',
    es: '{label} tiene un formato incorrecto',
    fr: '{label} a un format incorrect',
    de: '{label} hat ein ungültiges Format',
    pt: '{label} tem um formato incorreto',
    ru: '{label} имеет неверный формат',
  },
  'field.notAnOption': {
    zh: '{label} 不是可选项之一',
    en: '{label} is not one of the available options',
    ar: '{label} ليس من الخيارات المتاحة',
    tr: '{label} mevcut seçeneklerden biri değil',
    ko: '{label}은(는) 선택 가능한 항목이 아닙니다',
    ja: '{label} は選択できる項目ではありません',
    es: '{label} no es una de las opciones disponibles',
    fr: '{label} n’est pas une des options disponibles',
    de: '{label} ist keine der verfügbaren Optionen',
    pt: '{label} não é uma das opções disponíveis',
    ru: '{label} не входит в число доступных вариантов',
  },
  'field.notATime': {
    zh: '{label} 需要形如 {example} 的时刻',
    en: '{label} must be a time of day such as {example}',
    ar: '{label} يجب أن يكون وقتًا مثل {example}',
    tr: '{label} {example} biçiminde bir saat olmalıdır',
    ko: '{label}은(는) {example} 형식의 시각이어야 합니다',
    ja: '{label} は {example} のような時刻である必要があります',
    es: '{label} debe ser una hora como {example}',
    fr: '{label} doit être une heure telle que {example}',
    de: '{label} muss eine Uhrzeit wie {example} sein',
    pt: '{label} deve ser uma hora como {example}',
    ru: '{label} должно быть временем суток, например {example}',
  },
  'field.notADate': {
    zh: '{label} 需要一个日期',
    en: '{label} must be a date',
    ar: '{label} يجب أن يكون تاريخًا',
    tr: '{label} bir tarih olmalıdır',
    ko: '{label}은(는) 날짜여야 합니다',
    ja: '{label} は日付である必要があります',
    es: '{label} debe ser una fecha',
    fr: '{label} doit être une date',
    de: '{label} muss ein Datum sein',
    pt: '{label} deve ser uma data',
    ru: '{label} должно быть датой',
  },
};

/**
 * 这句话在这个产品里怎么说。
 *
 * 这是这两个文件里 26 句拒绝**唯一**的出口。占位符在这里代入,所以每一句在每一门语言里
 * 都还带着它那份具体信息:哪个字段、越了哪个界、该拿什么形状去改。
 *
 * 找不到的键回一句英文而不是抛异常 —— 一次写入的拒绝不该因为文案缺一条而变成 500。
 */
export function refuse(key: string, values: Record<string, string | number> = {}): string {
  const variants = REFUSALS[key];
  const template = variants
    ? variants[localeTag] ?? variants[language] ?? variants.en
    : String(values.label ?? '').concat(' is not valid').trim();
  return template.replace(/\{(\w+)\}/gu, (whole, name: string) => (
    Object.hasOwn(values, name) ? String(values[name]) : whole
  ));
}

export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;

// 「超过多少」这句话里的那个数,从上面那个常量算出来而不是再写一次 `4MB`。原来的两句文案各
// 把它抄了一遍,所以改上限只会让消息说谎 —— 而这条消息的全部用处就是告诉人这个上限是多少。
const UPLOAD_LIMIT_TEXT = `${Math.round(MAX_UPLOAD_BYTES / (1024 * 1024))}MB`;

type Signature = { label: string; extensions: string[]; mimes: string[]; image?: boolean };

const SIGNATURES: Array<Signature & { matches: (bytes: Buffer) => boolean }> = [
  { label: 'PNG', extensions: ['png'], mimes: ['image/png'], image: true,
    matches: b => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { label: 'JPEG', extensions: ['jpg', 'jpeg'], mimes: ['image/jpeg'], image: true,
    matches: b => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { label: 'WEBP', extensions: ['webp'], mimes: ['image/webp'], image: true,
    matches: b => b.subarray(0, 4).toString('ascii') === 'RIFF' && b.subarray(8, 12).toString('ascii') === 'WEBP' },
  { label: 'PDF', extensions: ['pdf'], mimes: ['application/pdf'],
    matches: b => b.subarray(0, 5).toString('ascii') === '%PDF-' },
  { label: 'MP4', extensions: ['mp4', 'm4v'], mimes: ['video/mp4', 'video/x-m4v'],
    matches: b => b.length >= 16 && b.readUInt32BE(0) >= 16 && b.readUInt32BE(0) <= b.length
      && b.subarray(4, 8).toString('ascii') === 'ftyp'
      && ['isom', 'iso2', 'iso3', 'iso4', 'iso5', 'iso6', 'mp41', 'mp42', 'avc1', 'M4V '].includes(b.subarray(8, 12).toString('ascii')) },
  // 音频。整张表原先一个音频格式都没有,于是**任何**产品都存不下一段录音:一条语音留言、
  // 一通通话录音、一首歌,都停在这张表上,报的却是「文件头 signature 不允许」。图片有五种、
  // 视频有一种、文档有三种,音频零种 —— 不是决定,是漏掉的一格。
  // WAV 是 `RIFF....WAVE`,与 WebP 同族但第二个标记不同;MP3 两种起头都要认,带 ID3 标签的
  // 以 `ID3` 开头,裸帧以 0xFF 加同步字节开头。
  { label: 'WAV', extensions: ['wav', 'wave'], mimes: ['audio/wav', 'audio/x-wav', 'audio/wave', 'audio/vnd.wave'],
    matches: b => b.subarray(0, 4).toString('ascii') === 'RIFF' && b.subarray(8, 12).toString('ascii') === 'WAVE' },
  { label: 'MP3', extensions: ['mp3'], mimes: ['audio/mpeg', 'audio/mp3'],
    matches: b => b.subarray(0, 3).toString('ascii') === 'ID3'
      || (b[0] === 0xff && [0xfb, 0xf3, 0xf2, 0xfa, 0xe3, 0xe2].includes(b[1] ?? -1)) },
  { label: 'ZIP', extensions: ['zip', 'docx', 'xlsx', 'pptx', 'kmz'], mimes: [],
    matches: b => b[0] === 0x50 && b[1] === 0x4b && [0x03, 0x05, 0x07].includes(b[2]) },
  // 字体。和上面那格音频同一个形状:图片五种、视频一种、文档三种、音频两种,字体零种 ——
  // 于是任何「上传自定义字体」的产品都存不下一个字体文件,报的却是「文件头或文本格式无法识别」。
  // 实测:QrCard 数字名片系统(frappe-light-b-plus-c-01)的请求原文写着「创建 assets/fonts
  // 文件夹,支持用户上传自定义字体文件」,契约据此声明了 `CompanyTheme.customFont: file`,
  // 一个真实的 FreeSerif.ttf 被这张表拒在门外,而 typecheck、build 和全部静态门都是绿的。
  // 四种签名都是规范里写死的定长标记:sfnt 版本号 0x00010000(TrueType)、`true`(旧 Mac
  // TrueType)、`ttcf`(TrueType Collection)、`OTTO`(CFF 轮廓的 OpenType),以及 WOFF 的
  // `wOFF` 和 WOFF2 的 `wOF2`。MIME 留两种是因为浏览器和操作系统对同一个 .ttf 说法不一。
  { label: 'TTF', extensions: ['ttf', 'ttc'], mimes: ['font/ttf', 'font/collection', 'application/x-font-ttf', 'application/octet-stream'],
    matches: b => b.length >= 4 && (b.readUInt32BE(0) === 0x00010000
      || b.subarray(0, 4).toString('ascii') === 'true' || b.subarray(0, 4).toString('ascii') === 'ttcf') },
  { label: 'OTF', extensions: ['otf'], mimes: ['font/otf', 'application/x-font-opentype', 'application/octet-stream'],
    matches: b => b.subarray(0, 4).toString('ascii') === 'OTTO' },
  { label: 'WOFF', extensions: ['woff'], mimes: ['font/woff', 'application/font-woff'],
    matches: b => b.subarray(0, 4).toString('ascii') === 'wOFF' },
  { label: 'WOFF2', extensions: ['woff2'], mimes: ['font/woff2'],
    matches: b => b.subarray(0, 4).toString('ascii') === 'wOF2' },
];

const DANGEROUS = [
  (b: Buffer) => b[0] === 0x4d && b[1] === 0x5a,
  (b: Buffer) => b.subarray(0, 4).equals(Buffer.from([0x7f, 0x45, 0x4c, 0x46])),
  (b: Buffer) => b.subarray(0, 2).toString('ascii') === '#!',
];

const UNSIGNED_TEXT = new Map([
  ['txt', new Set(['text/plain'])],
  ['md', new Set(['text/markdown', 'text/plain'])],
  ['csv', new Set(['text/csv', 'text/plain', 'application/csv'])],
  ['json', new Set(['application/json', 'text/json'])],
  ['xml', new Set(['application/xml', 'text/xml'])],
  ['kml', new Set(['application/vnd.google-earth.kml+xml', 'application/xml', 'text/xml'])],
  // A bank statement. Browsers report no MIME type for `.ofx` / `.qif` (both are plain
  // SGML/text), so the empty string and the generic binary type are what actually arrive;
  // the two registered spellings are kept for the clients that do send one. Measured on a
  // greenhouse ledger whose request reads 「支持文件上传（OFX/CSV）」: the CSV half worked and
  // every OFX was refused as `upload.unrecognizedText` before the product's own parser saw it.
  ['ofx', new Set(['application/x-ofx', 'application/ofx', 'text/plain', 'application/octet-stream', ''])],
  ['qif', new Set(['application/qif', 'application/x-qif', 'text/plain', 'application/octet-stream', ''])],
]);

function extensionOf(name: string): string {
  const leaf = name.split(/[\\/]/u).at(-1) ?? '';
  const dot = leaf.lastIndexOf('.');
  return dot <= 0 || dot === leaf.length - 1 ? '' : leaf.slice(dot + 1).toLowerCase();
}

function parse(value: string) {
  const marker = ';base64,';
  const cut = value.indexOf(marker);
  if (!value.startsWith('data:') || cut < 0) return null;
  const header = value.slice(5, cut);
  const [mime = '', ...params] = header.split(';');
  const values = Object.fromEntries(params.map(item => {
    const at = item.indexOf('=');
    return at < 0 ? [item, ''] : [item.slice(0, at), item.slice(at + 1)];
  }));
  const encoded = value.slice(cut + marker.length);
  if (!/^[A-Za-z0-9+/]*={0,2}$/u.test(encoded)) return null;
  const estimated = Math.floor(encoded.length * 3 / 4);
  if (estimated > MAX_UPLOAD_BYTES) return { tooLarge: true } as const;
  const bytes = Buffer.from(encoded, 'base64');
  try {
    return {
      bytes,
      mime: mime.toLowerCase(),
      name: decodeURIComponent(values.name ?? ''),
      digest: values.sha256?.toLowerCase() ?? null,
    };
  } catch {
    return null;
  }
}

// 一张列表，逐个按单张的规矩查。
//
// `batchUpload` 的契约帮助写着「one record carry several photographs … The field then
// holds the list」，表单也确实会发出一个数组（`onChange(multiple ? images : images[0])`），
// 而这里第一行就是 `typeof value !== 'string'` -> `upload.notDataUrl`：列表进不来。
// 于是这条能力只有声明和控件两端，中间是断的 —— 与 [[exemption-written-one-end-only]]
// 同形。上限沿用仓储侧 `createImageBatch` 用过的 8，两处说同一个数。
const BATCH_LIMIT = 8;
// 文件的批量上限比图片宽 —— 一个文件夹通常不止八份 —— 单文件仍是 MAX_UPLOAD_BYTES。
const FILE_BATCH_LIMIT = 12;
export function batchLimitFor(sourceType: string): number {
  return sourceType === 'file' ? FILE_BATCH_LIMIT : BATCH_LIMIT;
}

export function uploadValueProblem(field: DomainField, value: unknown): string | null {
  if (!['file', 'image'].includes(field.sourceType) || value === null || value === undefined || value === '') return null;
  const label = field.label || field.name;
  if (field.batchUpload && ['image', 'file'].includes(field.sourceType) && Array.isArray(value)) {
    const limit = batchLimitFor(field.sourceType);
    if (value.length > limit) return refuse('upload.tooMany', { label, limit: String(limit) });
    for (const entry of value) {
      const problem = uploadValueProblem({ ...field, batchUpload: false }, entry);
      if (problem) return problem;
    }
    return null;
  }
  if (typeof value !== 'string') return refuse('upload.notDataUrl', { label });
  // An attachment the server has already stored.
  //
  // `file-storage.ts` swaps a validated data URL for `/api/files/<id>` at the write point, so
  // an edit form sends that address back unchanged on the next save. It is not bytes to
  // inspect and not a remote origin to allow-list -- it is this server's own record of a
  // file it already checked -- and refusing it here would make every record holding an
  // attachment uneditable after its first save. Only the exact shape: a 32-hex id, no query.
  if (/^\/api\/files\/[a-f0-9]{32}$/u.test(value)) return null;
  // An image field may hold an address instead of bytes.
  //
  // Two writers produce one: the fixture seeder, which fills catalogue photographs with
  // HTTPS URLs, and the product itself, which derives QR-code and share-image links from
  // its own public URL. Neither is an upload — there are no bytes for this server to
  // inspect, hash or size — and both were being refused here, while the seeder reached the
  // same column by writing SQL directly. The result measured on a delivery: a list that
  // renders 20 remote photographs and a 400 on every edit of the record showing them.
  // `其中一条路能写进去而另一条不能` is the defect; the byte checks below are not.
  //
  // The declared allow-list stays authoritative where a contract writes one — naming
  // origins *narrows* the field to exactly those. Its absence used to mean "no address is
  // acceptable", which made it the only way to permit one and left the capability
  // unreachable: nothing in the generator emits it, so every product refused every
  // address. Absence now means "any HTTPS origin", which is the state those products are
  // already in on the read side.
  //
  // Only `image`, and only `https:` with no credentials in the address. A `file` field
  // holds a contract or a report, whose content must be the bytes this server received
  // rather than an address it would have to fetch; `http:` is cleartext; a userinfo
  // component is a credential in a value that gets rendered and logged.
  //
  // A `file` field opts in by naming origins: `validation.remoteOrigins: ["https://archives.example"]`
  // (or `["*"]` for any https origin) says this product links documents it does not host --
  // the legacy-attachment import every migration asks for (「从既有观测中提取照片、视频、文档附件」)
  // arrives as addresses on the old host, and refusing them left that column empty on every
  // imported row. Without the declaration a file stays bytes, exactly as before.
  const remoteOrigins = field.validation?.remoteOrigins;
  const remoteAllowed = field.sourceType === 'image'
    || (field.sourceType === 'file' && Array.isArray(remoteOrigins) && remoteOrigins.length > 0);
  if (remoteAllowed && !value.startsWith('data:')) {
    let url: URL | null = null;
    try {
      url = new URL(value);
    } catch {
      // Not a URL at all — it falls through to the data-URL checks, which name the problem.
      url = null;
    }
    if (url && url.protocol === 'https:' && !url.username && !url.password
      && (!Array.isArray(remoteOrigins) || remoteOrigins.includes('*') || remoteOrigins.includes(url.origin))) return null;
    if (url) return refuse('upload.remoteAddress', { label });
  }
  const parsed = parse(value);
  if (!parsed) return refuse('upload.invalidDataUrl', { label });
  if ('tooLarge' in parsed) return refuse('upload.tooLarge', { label, limit: UPLOAD_LIMIT_TEXT });
  if (parsed.bytes.length > MAX_UPLOAD_BYTES) return refuse('upload.tooLarge', { label, limit: UPLOAD_LIMIT_TEXT });
  if (DANGEROUS.some(matches => matches(parsed.bytes))) return refuse('upload.dangerousSignature', { label });
  const signature = SIGNATURES.find(candidate => candidate.matches(parsed.bytes));
  if (field.sourceType === 'image' && !signature?.image) return refuse('upload.notAnImage', { label });
  if (signature) {
    const extension = extensionOf(parsed.name);
    if (!extension) return refuse('upload.missingExtension', { label });
    if (!parsed.mime) return refuse('upload.missingMime', { label });
    if (extension && !signature.extensions.includes(extension)) {
      return refuse('upload.extensionMismatch', { label, signature: signature.label });
    }
    if (parsed.mime && signature.mimes.length > 0 && !signature.mimes.includes(parsed.mime)) {
      return refuse('upload.mimeMismatch', { label, signature: signature.label });
    }
  } else if (field.sourceType === 'image') {
    return refuse('upload.unrecognizedImage', { label });
  } else {
    const extension = extensionOf(parsed.name);
    const allowedMimes = UNSIGNED_TEXT.get(extension);
    if (!allowedMimes || !allowedMimes.has(parsed.mime)) {
      return refuse('upload.unrecognizedText', { label });
    }
  }
  if (!parsed.digest || !/^[0-9a-f]{64}$/u.test(parsed.digest)) return refuse('upload.missingDigest', { label });
  const actual = createHash('sha256').update(parsed.bytes).digest('hex');
  if (actual !== parsed.digest) return refuse('upload.digestMismatch', { label });
  return null;
}

/** Read text only from an already-authorized uploaded template. Never resolve URLs,
 * execute Word fields/macros, or extract archive entries to the filesystem. */
export function templateTextFromUpload(field: DomainField, value: unknown): string {
  const problem = uploadValueProblem(field, value);
  if (problem) throw new Error('Invalid template upload');
  const parsed = typeof value === 'string' ? parse(value) : null;
  if (!parsed || 'tooLarge' in parsed) throw new Error('Upload a DOCX or TXT template first');
  const extension = extensionOf(parsed.name);
  let text: string;
  if (extension === 'txt') {
    text = new TextDecoder('utf-8', { fatal: true }).decode(parsed.bytes);
  } else if (extension === 'docx') {
    const bytes = parsed.bytes;
    let end = -1;
    for (let at = bytes.length - 22; at >= Math.max(0, bytes.length - 65557); at--) {
      if (bytes.readUInt32LE(at) === 0x06054b50 && at + 22 + bytes.readUInt16LE(at + 20) === bytes.length) { end = at; break; }
    }
    if (end < 0 || bytes.readUInt16LE(end + 4) || bytes.readUInt16LE(end + 6)) throw new Error('Invalid DOCX archive');
    const count = bytes.readUInt16LE(end + 10);
    let at = bytes.readUInt32LE(end + 16);
    const centralEnd = at + bytes.readUInt32LE(end + 12);
    if (!count || count > 1024 || centralEnd > end) throw new Error('Invalid DOCX archive');
    let document: Buffer | undefined;
    for (let entry = 0; entry < count; entry++) {
      if (at + 46 > centralEnd || bytes.readUInt32LE(at) !== 0x02014b50) throw new Error('Invalid DOCX directory');
      const flags = bytes.readUInt16LE(at + 8), method = bytes.readUInt16LE(at + 10);
      const size = bytes.readUInt32LE(at + 20), expanded = bytes.readUInt32LE(at + 24);
      const nameSize = bytes.readUInt16LE(at + 28);
      const next = at + 46 + nameSize + bytes.readUInt16LE(at + 30) + bytes.readUInt16LE(at + 32);
      if (next > centralEnd) throw new Error('Invalid DOCX directory');
      const name = bytes.subarray(at + 46, at + 46 + nameSize).toString('utf8');
      if (name === 'word/document.xml') {
        if (document || flags & 1 || ![0, 8].includes(method) || expanded > 1024 * 1024) throw new Error('Unsupported or oversized DOCX content');
        const offset = bytes.readUInt32LE(at + 42);
        if (offset + 30 > at || bytes.readUInt32LE(offset) !== 0x04034b50) throw new Error('Invalid DOCX entry');
        const start = offset + 30 + bytes.readUInt16LE(offset + 26) + bytes.readUInt16LE(offset + 28);
        if (start + size > bytes.readUInt32LE(end + 16)) throw new Error('Invalid DOCX entry length');
        const compressed = bytes.subarray(start, start + size);
        document = method === 8 ? inflateRawSync(compressed, { maxOutputLength: 1024 * 1024 }) : compressed;
        if (document.length !== expanded) throw new Error('Invalid DOCX expanded length');
      }
      at = next;
    }
    if (!document) throw new Error('DOCX has no document body');
    const xml = new TextDecoder('utf-8', { fatal: true }).decode(document);
    if (/<!DOCTYPE|<!ENTITY/iu.test(xml)) throw new Error('Unsupported DOCX entities');
    const decode = (value: string) => value.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/giu, (_match, key: string) => {
      const named: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
      if (key.startsWith('#')) {
        const point = key[1].toLowerCase() === 'x' ? parseInt(key.slice(2), 16) : Number(key.slice(1));
        if (!Number.isInteger(point) || point <= 0 || point > 0x10ffff || (point >= 0xd800 && point <= 0xdfff)) throw new Error('Invalid DOCX character');
        return String.fromCodePoint(point);
      }
      return named[key];
    });
    text = [...xml.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:(?:br|tab)\b[^>]*\/>|<\/w:(?:p|tr)>/gu)]
      .map(match => match[1] !== undefined ? decode(match[1]) : match[0].startsWith('<w:tab') ? '\t' : '\n').join('');
  } else throw new Error('Use a DOCX or UTF-8 TXT template');
  text = text.replace(/\r\n?/gu, '\n').replace(/\n{3,}/gu, '\n\n').trim();
  if (!text || text.length > 50000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(text)) throw new Error('Template text is empty, invalid or too long');
  return text;
}
