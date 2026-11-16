// 系统设置 —— 产品级能力的那一页。
//
// 为什么是一页而不是六个入口:用户、密钥、审计、配额、保留策略这些东西,一个产品里各自只有
// 一节内容,分成六条导航会把业务页面(订单、菜品、桌台)挤到看不见 —— 而它们才是这个产品的
// 主题。侧栏底部一个「系统设置」,进来按页签分,是 SaaS 后台的通行形状。
//
// 谁能看见:除了「我的安全」那一页,其余全是管理员(契约里 `access: '*'` 的角色)的。判据在
// 服务端 —— 每一节自己问 `*Status` 过程,不是管理员就 `return null`,所以这里的页签只是
// 收纳,不是权限。一个非管理员进来只看得到「我的安全」,其余页签不画。
//
// 页签存在地址栏的查询串里(`?tab=users`),而不是组件状态:管理员之间互发链接「你去看审计」
// 才有意义,刷新也回到同一页。
import { useMemo, type JSX, type ReactNode } from 'react';
import { useLocation, useSearch } from 'wouter';
import { KeyRound, ScrollText, ShieldCheck, Server, Users, Wallet } from 'lucide-react';
import { ViewRoot } from '@/business';
import { cn } from '@/lib/utils';
import { pick } from './copy';
import { FOCUS_RING, PAGE_PAD, PAGE_QUIET, SECTION_GAP, TITLE_PAGE, BODY_MUTED } from './design-system';
import { UsersAdminSection } from './users-admin';
import { SecuritySelfSection } from './security-self';
import { DeveloperAdminSection } from './developer-admin';
import { AuditAdminSection } from './audit-admin';
import { QuotaAdminSection } from './quota-admin';
import { PlatformAdminSection } from './platform-admin';

const COPY = {
  title: pick({ zh: '系统设置', en: 'System settings', 'zh-TW': '系統設定', ja: 'システム設定', ko: '시스템 설정', pt: 'Configurações do sistema', es: 'Configuración del sistema', fr: 'Paramètres du système', de: 'Systemeinstellungen', it: 'Impostazioni di sistema', ru: 'Настройки системы', pl: 'Ustawienia systemu', ar: 'إعدادات النظام', tr: 'Sistem ayarları', in: 'Pengaturan sistem' }),
  intro: pick({ zh: '账号、二次验证、对外接口、审计记录、套餐用量与平台运维都在这里。除了「我的安全」,其余只有管理员看得到。', en: 'Accounts, two-factor sign-in, the public interface, the audit record, plan usage and platform upkeep live here. Everything except My security is for administrators.', 'zh-TW': '帳號、二次驗證、對外介面、稽核紀錄、方案用量與平台維運都在這裡。除了「我的安全」,其餘只有管理員看得到。', ja: 'アカウント、二段階認証、外部インターフェース、監査記録、プランの使用量、プラットフォーム保守がここにあります。「マイセキュリティ」以外は管理者向けです。', ko: '계정, 2단계 인증, 외부 인터페이스, 감사 기록, 요금제 사용량, 플랫폼 운영이 여기에 있습니다. 「내 보안」을 빼면 모두 관리자용입니다.', pt: 'Contas, verificação em duas etapas, interface pública, registro de auditoria, uso do plano e manutenção da plataforma ficam aqui. Tudo, menos Minha segurança, é para administradores.', es: 'Cuentas, verificación en dos pasos, interfaz pública, registro de auditoría, uso del plan y mantenimiento de la plataforma están aquí. Todo salvo Mi seguridad es para administradores.', fr: 'Comptes, double authentification, interface publique, journal d’audit, usage du forfait et maintenance de la plateforme sont ici. Tout sauf Ma sécurité est réservé aux administrateurs.', de: 'Konten, Zwei-Faktor-Anmeldung, öffentliche Schnittstelle, Prüfprotokoll, Tarifnutzung und Plattformpflege liegen hier. Alles außer Meine Sicherheit ist für Administratoren.', it: 'Account, verifica in due passaggi, interfaccia pubblica, registro di controllo, uso del piano e manutenzione della piattaforma stanno qui. Tutto tranne La mia sicurezza è per gli amministratori.', ru: 'Учётные записи, двухфакторный вход, внешний интерфейс, журнал аудита, использование тарифа и обслуживание платформы — здесь. Всё, кроме «Моя безопасность», доступно администраторам.', pl: 'Konta, logowanie dwuskładnikowe, interfejs publiczny, dziennik audytu, zużycie planu i utrzymanie platformy są tutaj. Wszystko poza Moim bezpieczeństwem należy do administratorów.', ar: 'الحسابات والتحقق بخطوتين والواجهة العامة وسجل التدقيق واستهلاك الخطة وصيانة المنصة كلها هنا. كل شيء عدا «أماني» مخصص للمسؤولين.', tr: 'Hesaplar, iki adımlı giriş, dış arayüz, denetim kaydı, plan kullanımı ve platform bakımı burada. Güvenliğim dışındaki her şey yöneticilere aittir.', in: 'Akun, verifikasi dua langkah, antarmuka publik, catatan audit, pemakaian paket, dan perawatan platform ada di sini. Selain Keamanan saya, semuanya untuk administrator.' }),
  users: pick({ zh: '用户', en: 'Users', 'zh-TW': '使用者', ja: 'ユーザー', ko: '사용자', pt: 'Usuários', es: 'Usuarios', fr: 'Utilisateurs', de: 'Benutzer', it: 'Utenti', ru: 'Пользователи', pl: 'Użytkownicy', ar: 'المستخدمون', tr: 'Kullanıcılar', in: 'Pengguna' }),
  security: pick({ zh: '我的安全', en: 'My security', 'zh-TW': '我的安全', ja: 'マイセキュリティ', ko: '내 보안', pt: 'Minha segurança', es: 'Mi seguridad', fr: 'Ma sécurité', de: 'Meine Sicherheit', it: 'La mia sicurezza', ru: 'Моя безопасность', pl: 'Moje bezpieczeństwo', ar: 'أماني', tr: 'Güvenliğim', in: 'Keamanan saya' }),
  developer: pick({ zh: '开发者', en: 'Developer', 'zh-TW': '開發者', ja: '開発者', ko: '개발자', pt: 'Desenvolvedor', es: 'Desarrollador', fr: 'Développeur', de: 'Entwickler', it: 'Sviluppatore', ru: 'Разработчику', pl: 'Deweloper', ar: 'المطوّر', tr: 'Geliştirici', in: 'Pengembang' }),
  audit: pick({ zh: '审计', en: 'Audit', 'zh-TW': '稽核', ja: '監査', ko: '감사', pt: 'Auditoria', es: 'Auditoría', fr: 'Audit', de: 'Prüfprotokoll', it: 'Controllo', ru: 'Аудит', pl: 'Audyt', ar: 'التدقيق', tr: 'Denetim', in: 'Audit' }),
  plan: pick({ zh: '套餐与用量', en: 'Plan and usage', 'zh-TW': '方案與用量', ja: 'プランと使用量', ko: '요금제와 사용량', pt: 'Plano e uso', es: 'Plan y uso', fr: 'Forfait et usage', de: 'Tarif und Nutzung', it: 'Piano e utilizzo', ru: 'Тариф и расход', pl: 'Plan i zużycie', ar: 'الخطة والاستهلاك', tr: 'Plan ve kullanım', in: 'Paket dan pemakaian' }),
  platform: pick({ zh: '平台', en: 'Platform', 'zh-TW': '平台', ja: 'プラットフォーム', ko: '플랫폼', pt: 'Plataforma', es: 'Plataforma', fr: 'Plateforme', de: 'Plattform', it: 'Piattaforma', ru: 'Платформа', pl: 'Platforma', ar: 'المنصّة', tr: 'Platform', in: 'Platform' }),
};

type TabId = 'users' | 'security' | 'developer' | 'audit' | 'plan' | 'platform';

const TABS: readonly { id: TabId; label: string; icon: typeof Users }[] = [
  { id: 'users', label: COPY.users, icon: Users },
  { id: 'security', label: COPY.security, icon: ShieldCheck },
  { id: 'developer', label: COPY.developer, icon: KeyRound },
  { id: 'audit', label: COPY.audit, icon: ScrollText },
  { id: 'plan', label: COPY.plan, icon: Wallet },
  { id: 'platform', label: COPY.platform, icon: Server },
];

// 焦点环写在 `className` 里而不是折进这个常量:`nocode.test.mjs` 的焦点门读的是 `<button>`
// 开标签里出没出现设计系统的常量名,一个本地常量它看不穿(而且它是对的 —— 本地常量正是焦点
// 环走丢的那条路)。
const TAB_CONTROL = 'inline-flex min-h-11 items-center gap-2 rounded-md px-3 text-sm whitespace-nowrap '
  + 'transition-colors hover:bg-accent hover:text-accent-foreground';

/**
 * 一节自己判断该不该画(不是管理员就返回 null)。页签跟着走:一整页都没有内容的页签不该留在
 * 上面等人点进去看空白 —— 但组件返回 null 是渲染之后才知道的事,类名里判断不了。所以每一节
 * 包一层,内容为空时**这一节**不画,而页签始终在;非管理员点进去看到的是那一节自己的沉默。
 * 这是刻意的取舍:少画一个页签要把六个 `*Status` 查询提到这里再查一遍,页面为此多六次请求。
 */
function TabPanel({ id, current, children }: { id: TabId; current: TabId; children: ReactNode }) {
  return <div role="tabpanel" id={`settings-panel-${id}`} aria-labelledby={`settings-tab-${id}`} hidden={current !== id}>{children}</div>;
}

export function AdminSettingsPage(): JSX.Element {
  const [, navigate] = useLocation();
  const search = useSearch();
  const current = useMemo<TabId>(() => {
    const asked = new URLSearchParams(search).get('tab');
    return TABS.some(tab => tab.id === asked) ? asked as TabId : 'users';
  }, [search]);
  return (
    <ViewRoot viewId="system-settings" className={cn('@container', PAGE_PAD)}>
      <div className={cn(PAGE_QUIET, 'flex flex-col', SECTION_GAP)}>
        <header>
          <h1 className={TITLE_PAGE}>{COPY.title}</h1>
          <p className={cn(BODY_MUTED, 'mt-1 max-w-3xl')}>{COPY.intro}</p>
        </header>
        <div role="tablist" aria-label={COPY.title} data-settings-tabs className="flex flex-wrap gap-1 border-b pb-2">
          {TABS.map(tab => {
            const Icon = tab.icon;
            const active = tab.id === current;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                id={`settings-tab-${tab.id}`}
                aria-selected={active}
                aria-controls={`settings-panel-${tab.id}`}
                data-settings-tab={tab.id}
                onClick={() => navigate(`/system-settings?tab=${tab.id}`)}
                className={cn(TAB_CONTROL, FOCUS_RING, active && 'bg-accent font-medium text-accent-foreground')}
              >
                <Icon className="size-4" aria-hidden="true" />{tab.label}
              </button>
            );
          })}
        </div>
        <TabPanel id="users" current={current}><UsersAdminSection /></TabPanel>
        <TabPanel id="security" current={current}><SecuritySelfSection /></TabPanel>
        <TabPanel id="developer" current={current}><DeveloperAdminSection /></TabPanel>
        <TabPanel id="audit" current={current}><AuditAdminSection /></TabPanel>
        <TabPanel id="plan" current={current}><QuotaAdminSection /></TabPanel>
        <TabPanel id="platform" current={current}><PlatformAdminSection /></TabPanel>
      </div>
    </ViewRoot>
  );
}
