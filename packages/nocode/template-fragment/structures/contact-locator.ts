// 一个联系方式是一个动作，不是一串字符。
//
// 自己一个文件、不 import React，理由与隔壁 `safe-href.ts` 写的是同一条：`node --test` 能
// 直接把它加载起来，对判据本身求值，而不是回去 grep 渲染器里有没有这么一行。这条规则是一个
// 字符串谓词，用渲染出来的锚点去测它等于在测 JSX。
//
// `safe-href.ts` 的注释里写着 `mailto` / `tel` 是「契约的 `email` 和 `phone` 类型也会产出
// 的那两个」—— 但整个渲染器里一个 `mailto:` 都没有，一个 `tel:` 也没有。那句话描述的是
// 一个从未被实现的意图：联系方式列一直走到最后那个 `<span>`，被印成字。
//
// 101 份请求里 20 份点名 WhatsApp、19 份点名邮件、6 份点名短信，而它们要的几乎都是同一件
// 事：「在客户记录上直接联系他」。这条动线在产品上是走不通的 —— 读者只能把号码抄下来。
//
// **判据读标签而不是读类型**，因为两条路给出的类型不一样：行业包把这一列声明成 `phone`
// （语料 263 列里 260 列），而 derive 出来的产品把它声明成 `text`（实测 nc7 的
// `联系电话` 就是 `type: 'text'`）。只认 `phone` 会漏掉真实项目走的那条路。
//
// 标定：417 个行业包 11325 个字段，这条标签判据命中 263 列、13 种写法，**没有一条不是电话**
// （联系电话 115、手机号 102、电话 30、Phone 7、Contact number 2，加上 6 条单次出现的
// 司机/收件人/发件人/紧急联系电话与三种拼法的 Téléphone）。
const CONTACT_PHONE_LABEL =
  /电话|手机|whatsapp|telefone|tel[ée]fono|celular|m[oó]vil|\bphone\b|\bmobile\b|\btel\b|contact number/iu;
const WHATSAPP_LABEL = /whatsapp/iu;
// 形状闸。标签命中而值不是号码时（一列写着「电话：见备注」），这里返回 null，那一列照旧
// 印成字 —— 一个造不出来的目的地不该被造出来（`locators-are-uninventable`）。
const EMAIL_VALUE = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/iu;
const PHONE_VALUE = /^\+?[0-9][0-9\s()\-.]{5,20}$/u;

/**
 * 这个值能不能变成一个可以点的联系动作。
 *
 * 邮箱形状**不看标签** —— 一个 `a@b.com` 是什么，它自己已经说清楚了。电话形状要标签作证，
 * 否则一个 11 位的单号会变成一个可拨的号码。
 *
 * WhatsApp 只在**值自带国际区号**（`+` 开头）时才发 `wa.me`：wa.me 收的是不带 `+` 的全球
 * 号码，把一个 11 位的国内号直接塞进去等于替它编一个国家（`13801350099` 会被读成 +1 380…）。
 * 没有区号时退回 `tel:` —— 那是这台设备真的能拨通的那一个。
 */
export function contactLocator(
  field: { label?: string; name?: string },
  value: unknown,
): { readonly href: string; readonly kind: 'email' | 'phone' | 'whatsapp' } | null {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (text === '') return null;
  if (EMAIL_VALUE.test(text)) return { href: `mailto:${text}`, kind: 'email' };
  const label = `${field.label ?? ''} ${field.name ?? ''}`;
  if (!CONTACT_PHONE_LABEL.test(label) || !PHONE_VALUE.test(text)) return null;
  const digits = text.replace(/[^0-9]/gu, '');
  // E.164：最短的国家里 7 位就是一个完整号码，最长 15 位。区间之外的不是号码。
  if (digits.length < 7 || digits.length > 15) return null;
  if (WHATSAPP_LABEL.test(label) && text.startsWith('+')) {
    return { href: `https://wa.me/${digits}`, kind: 'whatsapp' };
  }
  return { href: `tel:${text.replace(/[\s()\-.]/gu, '')}`, kind: 'phone' };
}
