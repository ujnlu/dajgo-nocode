// 通往「系统设置」的那一个控件,画在两个外壳的同一层:tob 的轨道底部、toc 的头部一排。
//
// 为什么单独一个文件而不是在外壳里写一个 `<ViewLink to="/system-settings">`:该不该画这个入口
// 是服务端答的(`usersStatus.administrator`),而外壳是静态生成的字符串模板 —— 在那里问,
// 就得把一次查询和它的加载态写进 render-app.mjs 的模板里,每个产品复制一份。
//
// 不是管理员就**不画**,不是画成灰的:一个点不动的入口比没有入口更难解释。
import { type JSX } from 'react';
import { Settings } from 'lucide-react';
import { useLocation } from 'wouter';
import { trpc } from '@/lib/trpc';
import { cn } from '@/lib/utils';
import { pick } from './copy';
import { FOCUS_RING, QUIET_ACTION } from './design-system';

const COPY = {
  settings: pick({ zh: '系统设置', en: 'System settings', 'zh-TW': '系統設定', ja: 'システム設定', ko: '시스템 설정', pt: 'Configurações', es: 'Configuración', fr: 'Paramètres', de: 'Einstellungen', it: 'Impostazioni', ru: 'Настройки', pl: 'Ustawienia', ar: 'إعدادات النظام', tr: 'Sistem ayarları', in: 'Pengaturan sistem' }),
};

export function SettingsEntry({ className, triggerClassName, iconOnly }: { className?: string; triggerClassName?: string; iconOnly?: boolean }): JSX.Element | null {
  const [, navigate] = useLocation();
  const status = trpc.manusDomain.usersStatus.useQuery(undefined, { staleTime: 60_000, retry: false });
  if (status.data?.administrator !== true) return null;
  return (
    <div className={className}>
      <button
        type="button"
        data-settings-entry="true"
        // 外壳家具,不是这个产品声明的命令 —— 和这一排上通知、助手、提醒、导出同一个约定。
        // 今天中文的「系统设置」不命中采集器的动词表,但那张表读的是**标签文字**,而这个标签
        // 有 15 种语言;靠某一种语言碰巧不命中来免检,是把判据锚在会变的参照物上。
        data-business-utility="settings-entry"
        aria-label={COPY.settings}
        onClick={() => navigate('/system-settings')}
        className={cn(QUIET_ACTION, FOCUS_RING, triggerClassName)}
      >
        <Settings className="size-4" aria-hidden="true" />
        {/* `iconOnly`:轨道底部收成一排图标时只留齿轮。文字进 `sr-only` 而不是被删掉 ——
            `aria-label` 已经在开标签里,这一条是同一句话在阅读流里的位置。 */}
        <span className={iconOnly ? 'sr-only' : undefined}>{COPY.settings}</span>
      </button>
    </div>
  );
}
