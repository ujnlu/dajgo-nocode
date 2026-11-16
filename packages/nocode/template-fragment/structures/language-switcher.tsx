// 这个产品说的语言之间切换 —— 只有它说不止一种时才画。
//
// 请求点名了两门界面语言（`系统需支持阿拉伯语和英语双语界面`）时，`translations` 把第二套
// 标签带进契约，这里就有两项。请求没点名，`LANGUAGE_OPTIONS` 只有一项，`shouldOffer` 是
// false，外壳什么都不画 —— 一个只有一个选项的下拉是在承诺一件产品做不到的事。
//
// 换语言会重载页面：方向、`Intl` 的格式化和每个模块顶层那张 COPY 表都是加载时算一次的，
// 见 `language.ts` 的说明。所以这个控件不是即时切换，是「选定并重新载入」。
import { Globe } from 'lucide-react';

import { cn } from '@/lib/utils';
import { ACTIVE_LOCALE, LANGUAGE_OPTIONS, languageName, setLanguage } from './language';
import { pick } from './copy';

/** 产品只说一种语言时不画这个控件。外壳读它来决定要不要留位置。 */
export const shouldOffer = LANGUAGE_OPTIONS.length > 1;

const COPY = {
  label: pick({ in: 'Bahasa antarmuka',
    zh: '界面语言', 'zh-TW': '介面語言', ru: 'Язык интерфейса', en: 'Interface language', pl: 'Język interfejsu', ar: 'لغة الواجهة',
    ja: '表示言語', ko: '표시 언어', es: 'Idioma de la interfaz', pt: 'Idioma da interface',
    it: 'Lingua dell’interfaccia', tr: 'Arayüz dili', de: 'Anzeigesprache', fr: 'Langue de l’interface',
  }),
};

export function LanguageSwitcher({ className, selectClassName }: {
  readonly className?: string;
  readonly selectClassName?: string;
}) {
  if (!shouldOffer) return null;
  return (
    <div className={cn('flex items-center gap-2', className)} data-language-switcher="">
      <Globe aria-hidden className="size-4 shrink-0 opacity-70" />
      {/* 原生 `select`，不是自绘的 listbox：它是页面上唯一一个读者可能在**看不懂当前语言**
          的情况下要用的控件，而原生控件带着系统自己的语言、键盘行为和无障碍语义。 */}
      <select
        aria-label={COPY.label}
        className={cn(
          'w-full min-w-0 rounded-md border bg-transparent px-2 py-1 text-sm',
          selectClassName,
        )}
        value={ACTIVE_LOCALE}
        onChange={event => setLanguage(event.target.value)}
      >
        {LANGUAGE_OPTIONS.map(tag => (
          <option key={tag} value={tag}>{languageName(tag)}</option>
        ))}
      </select>
    </div>
  );
}
