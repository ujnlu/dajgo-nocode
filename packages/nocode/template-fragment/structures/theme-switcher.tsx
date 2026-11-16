// 明暗切换。产品里唯一能按到那套暗色 token 的地方。
//
// 为什么是一个按钮而不是三选一的「浅色／暗色／跟随系统」：读者按下它的那一刻，想要的是
// 「现在换过去」。第三档是个设置项，而这是页头角落里的一个控件——多一档就要多一个下拉，
// 而它要挨着 `LanguageSwitcher` 和 `RoleSwitcher` 排在同一行里。`theme.ts` 的默认仍然跟随
// 系统，只是一旦按过就不再跟随，那条规矩写在它那边。
import { Moon, Sun } from 'lucide-react';
import { useState } from 'react';

import { cn } from '@/lib/utils';
import { ICON_ACTION } from './design-system';
import { activeTheme, setTheme, type Theme } from './theme';
import { pick } from './copy';

const COPY = {
  toDark: pick({
    in: 'Beralih ke tema gelap',
    zh: '切换到暗色主题', 'zh-TW': '切換到暗色主題', ru: 'Перейти на тёмную тему', en: 'Switch to dark theme', pl: 'Przełącz na ciemny motyw',
    ar: 'التبديل إلى المظهر الداكن', ja: 'ダークテーマに切り替える', ko: '다크 테마로 전환',
    es: 'Cambiar al tema oscuro', pt: 'Mudar para o tema escuro', it: 'Passa al tema scuro',
    tr: 'Koyu temaya geç', de: 'Zum dunklen Design wechseln', fr: 'Passer au thème sombre',
  }),
  toLight: pick({
    in: 'Beralih ke tema terang',
    zh: '切换到浅色主题', 'zh-TW': '切換到淺色主題', ru: 'Перейти на светлую тему', en: 'Switch to light theme', pl: 'Przełącz na jasny motyw',
    ar: 'التبديل إلى المظهر الفاتح', ja: 'ライトテーマに切り替える', ko: '라이트 테마로 전환',
    es: 'Cambiar al tema claro', pt: 'Mudar para o tema claro', it: 'Passa al tema chiaro',
    tr: 'Açık temaya geç', de: 'Zum hellen Design wechseln', fr: 'Passer au thème clair',
  }),
};

export function ThemeSwitcher({ className }: { readonly className?: string }) {
  // 初值从 `theme.ts` 读，不从这里自己判断：那边已经把「存过的选择 > 系统偏好」这条顺序
  // 写死了，在这里重判一次就是同一条规则的第二份，而两份规则迟早会分叉。
  const [theme, setThemeState] = useState<Theme>(() => activeTheme());
  const next: Theme = theme === 'dark' ? 'light' : 'dark';
  const label = next === 'dark' ? COPY.toDark : COPY.toLight;
  return (
    <button
      type="button"
      // 界面控件，不是业务命令。浏览器 QA 会点每一个可见控件、然后检查「有没有产生一个领域
      // 结果」，没有的报 `result-did-not-change`——`RoleSwitcher` 因为同一件事带着同一个标记。
      // 换主题不动任何一条记录，它本来就不该被当成业务动作来判。
      data-business-utility="true"
      data-theme-switcher=""
      // QA 和人工复核都读得到「现在是哪个主题」，不必去猜根元素上的类。
      data-active-theme={theme}
      aria-label={label}
      title={label}
      // `ICON_ACTION` 而不是自己拼样式：44px 的触达地板在两个轴上都在这个 token 里，
      // 一个只有图标的按钮宽度正是此前被验收量出来过的那一类问题。
      className={cn(ICON_ACTION, className)}
      onClick={() => {
        setTheme(next);
        setThemeState(next);
      }}
    >
      {/* 画的是**按下去会变成什么**，不是现在是什么：一个亮着太阳的按钮在暗色页面上，读者
          读到的是「按它去到亮的地方」，这也是它 `aria-label` 说的那句话。两者必须一致，
          否则图标和读屏软件说的是反的。 */}
      {next === 'dark' ? <Moon aria-hidden className="size-4" /> : <Sun aria-hidden className="size-4" />}
    </button>
  );
}
