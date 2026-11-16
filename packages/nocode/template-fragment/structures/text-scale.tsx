// 字号档位。整份产品里唯一一个能把正文改大改小的地方。
//
// 为什么是根元素的 `font-size` 而不是某个 `--business-text-*` token：这套渲染器的排版、
// 间距、控件高度、圆角全部写在 `rem` 上（Tailwind 的默认刻度就是 rem），所以把
// `<html>` 的字号从 16px 挪到 18.4px，正文、标题、按钮的触达高度和它们之间的留白是
// 一起走的——这正是浏览器自己的「文字大小」设置在做的事。只改一个字号 token 会让
// 20px 的字塞进按 16px 算出来的 44px 按钮里，那是「文字重叠、控件遮挡」的做法。
//
// 为什么两个按钮都永远可点：一个 `disabled` 的控件会让浏览器 QA 等不到可交互而整页超时
// （见 `disabled-control-kills-browser-audit`）。到了两端再按就只是不动，`aria-disabled`
// 把这件事说给读屏软件听，而元素本身仍然是可聚焦、可点击的。
//
// 为什么带 `data-business-utility`：它和 `ThemeSwitcher`、`RoleSwitcher` 一样不动任何
// 一条记录，浏览器 QA 的「点了没产生领域结果」那条判据对界面控件不成立。
import { useEffect, useState } from 'react';

import { cn } from '@/lib/utils';
import { ICON_ACTION } from './design-system';
import { pick } from './copy';

// 四档，不是无级：一个儿童或一个视力不好的读者要的是「按一下明显大一点」，
// 而不是一个滑块。0.85 是仍然舒服的下限，1.3 是 20.8px 正文——在 390px 上量过不横向溢出。
export const TEXT_SCALE_STEPS = [0.85, 1, 1.15, 1.3] as const;
const BASE_PX = 16;
const STORAGE_KEY = 'manus.text-scale';

export function readTextScale(): number {
  try {
    const held = Number(window.localStorage.getItem(STORAGE_KEY));
    if (TEXT_SCALE_STEPS.includes(held as (typeof TEXT_SCALE_STEPS)[number])) return held;
  } catch {
    // 隐私窗口、被禁用的站点数据、缩略图抓取——读不到就是没存过，不是错误。
  }
  return 1;
}

export function applyTextScale(scale: number): void {
  if (typeof document === 'undefined') return;
  document.documentElement.style.fontSize = `${BASE_PX * scale}px`;
  document.documentElement.dataset.textScale = String(scale);
}

// 模块级副作用，和 `theme.ts` 同一个理由：外壳在第一帧就渲染，所以存过的档位要在首帧
// 之前贴到 `<html>` 上，否则读者会先看到一次默认字号再跳一下。
if (typeof document !== 'undefined') applyTextScale(readTextScale());

const COPY = {
  bigger: pick({
    in: 'Perbesar ukuran teks',
    zh: '增大字号', 'zh-TW': '增大字級', ru: 'Увеличить размер текста', en: 'Increase text size',
    pl: 'Zwiększ rozmiar tekstu', ar: 'تكبير حجم النص', ja: '文字を大きくする', ko: '글자 크게',
    es: 'Aumentar el tamaño del texto', pt: 'Aumentar o tamanho do texto', it: 'Aumenta la dimensione del testo',
    tr: 'Yazı boyutunu büyüt', de: 'Schrift vergrößern', fr: 'Agrandir le texte',
  }),
  smaller: pick({
    in: 'Perkecil ukuran teks',
    zh: '减小字号', 'zh-TW': '減小字級', ru: 'Уменьшить размер текста', en: 'Decrease text size',
    pl: 'Zmniejsz rozmiar tekstu', ar: 'تصغير حجم النص', ja: '文字を小さくする', ko: '글자 작게',
    es: 'Reducir el tamaño del texto', pt: 'Reduzir o tamanho do texto', it: 'Riduci la dimensione del testo',
    tr: 'Yazı boyutunu küçült', de: 'Schrift verkleinern', fr: 'Réduire le texte',
  }),
  current: pick({
    in: 'Ukuran teks',
    zh: '当前字号', 'zh-TW': '目前字級', ru: 'Размер текста', en: 'Text size',
    pl: 'Rozmiar tekstu', ar: 'حجم النص', ja: '文字サイズ', ko: '글자 크기',
    es: 'Tamaño del texto', pt: 'Tamanho do texto', it: 'Dimensione del testo',
    tr: 'Yazı boyutu', de: 'Schriftgröße', fr: 'Taille du texte',
  }),
};

export function TextScaleControl({ className }: { readonly className?: string }) {
  const [scale, setScale] = useState<number>(() => readTextScale());
  useEffect(() => {
    applyTextScale(scale);
    try {
      window.localStorage.setItem(STORAGE_KEY, String(scale));
    } catch {
      // 存不下就只在这一次会话里生效，页面照样是大的。
    }
  }, [scale]);
  const index = TEXT_SCALE_STEPS.indexOf(scale as (typeof TEXT_SCALE_STEPS)[number]);
  const at = index < 0 ? 1 : index;
  const percent = `${Math.round(scale * 100)}%`;
  const step = (direction: -1 | 1) => () => {
    const next = TEXT_SCALE_STEPS[Math.min(TEXT_SCALE_STEPS.length - 1, Math.max(0, at + direction))];
    setScale(next);
  };
  return (
    <div
      // shrink-0：它是两颗固定宽度的图标按钮，让它缩只会把 A+ 挤成半个字；挤不下时
      // 该让的是旁边 flex-1 的兄弟（轨道里的主题按钮、顶栏里的换行）。
      className={cn('flex shrink-0 items-center gap-1', className)}
      data-text-scale-control=""
      data-text-scale={String(scale)}
      role="group"
      aria-label={`${COPY.current}: ${percent}`}
    >
      <button
        type="button"
        data-business-utility="true"
        data-text-scale-step="smaller"
        aria-label={COPY.smaller}
        aria-disabled={at === 0}
        title={`${COPY.smaller} · ${percent}`}
        className={cn(ICON_ACTION, 'text-xs font-semibold', at === 0 && 'opacity-60')}
        onClick={step(-1)}
      >
        A−
      </button>
      <button
        type="button"
        data-business-utility="true"
        data-text-scale-step="bigger"
        aria-label={COPY.bigger}
        aria-disabled={at === TEXT_SCALE_STEPS.length - 1}
        title={`${COPY.bigger} · ${percent}`}
        className={cn(ICON_ACTION, 'text-base font-semibold', at === TEXT_SCALE_STEPS.length - 1 && 'opacity-60')}
        onClick={step(1)}
      >
        A+
      </button>
    </div>
  );
}
