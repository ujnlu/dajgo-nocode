// 这个产品会说的语言，和此刻正在说的那一种。
//
// 一份产品一个 `locale`：它决定方向、月份名、数字系统和货币格式，所以「切换语言」从来不是
// 一个开关，而是第二套标签。请求点名了两门界面语言（`系统需支持阿拉伯语和英语双语界面`）时，
// 授权那一轮会把第二套写进 payload 的 `translations`，契约把它带到这里，下拉里就有两项。
// 请求没点名，`translations` 就是空的，这里只有一项，外壳也不画切换器 —— 单语产品不该多一个
// 只有一个选项的控件。
//
// **切换靠重载，不是靠状态。** 方向、`Intl` 的格式化、以及每个模块顶层那张 `COPY` 表都是在
// 加载时按当前语言算一次的；把它们改成响应式要动三十个文件，而重载一次就全部重算，代价是
// 一次刷新。语言不是一秒切三回的东西。
import { CONTRACT } from '@/contract';

const STORAGE_KEY = 'manus.language';

type Translated = { readonly translations?: Readonly<Record<string, unknown>> };

/** 契约自己声明的那一种 —— 没人选过时就是它。 */
export const DECLARED_LOCALE = String(CONTRACT.locale ?? 'en-US');

/** 这个产品会说的语言，第一项永远是它自己声明的那一种。 */
export const LANGUAGE_OPTIONS: readonly string[] = [
  DECLARED_LOCALE,
  ...Object.keys((CONTRACT as Translated).translations ?? {})
    .filter(tag => tag !== DECLARED_LOCALE),
];

function storedLanguage(): string | null {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    // 存过的值也要对着契约验一遍：产品换了语言集之后，旧的选择就不再是这个产品说的话了。
    return value && LANGUAGE_OPTIONS.includes(value) ? value : null;
  } catch {
    // 隐私模式下 localStorage 会抛。读不到就是没选过，不是错误。
    return null;
  }
}

/** 此刻这个产品说的那一种。 */
export const ACTIVE_LOCALE = storedLanguage() ?? DECLARED_LOCALE;

export function setLanguage(tag: string): void {
  if (!LANGUAGE_OPTIONS.includes(tag) || tag === ACTIVE_LOCALE) return;
  try {
    localStorage.setItem(STORAGE_KEY, tag);
  } catch {
    // 存不下就切不了 —— 与其半切（chrome 变了、标签没变），不如什么都不做。
    return;
  }
  window.location.reload();
}

/** 下拉里显示的名字：每种语言用它自己的写法。 */
export const LANGUAGE_NAMES: Readonly<Record<string, string>> = {
  'en-US': 'English', 'en-GB': 'English', 'zh-CN': '简体中文', 'zh-TW': '繁體中文',
  'ja-JP': '日本語', 'ko-KR': '한국어', 'es-ES': 'Español', 'pt-BR': 'Português',
  'it-IT': 'Italiano', 'tr-TR': 'Türkçe', 'de-DE': 'Deutsch', 'fr-FR': 'Français',
  'ar-SA': 'العربية', 'ar-IQ': 'العربية', 'ru-RU': 'Русский', 'id-ID': 'Bahasa Indonesia',
};

export function languageName(tag: string): string {
  return LANGUAGE_NAMES[tag] ?? LANGUAGE_NAMES[`${tag.split('-')[0]}-${tag.split('-')[0].toUpperCase()}`] ?? tag;
}
