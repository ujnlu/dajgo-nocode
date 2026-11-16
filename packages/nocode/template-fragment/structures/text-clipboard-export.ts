// 把当前这一页记录复制成一段**人能直接贴进聊天窗口**的文本。
//
// 为什么这不是第四种「导出文件」：CSV / Excel / PDF 都是给电子表格和打印机的，而这一条
// 请求要的是另一件事——把清单贴进 WhatsApp、微信、邮件正文。一份贴纸相册的验收逐字写着
// 「按组与编号组织、国家代码替换为 emoji、复制到剪贴板」，一份纪念馆和一份清关系统各自
// 也点名了剪贴板（101 份请求里 3 份）。三份产品的形状是同一个：**当前筛选出来的这些行，
// 按它们的分组列分段，一段一行地摊平**。
//
// 分组列不是猜的，也不需要新键：取这个视图自己声明的 `columns` 里第一个闭集列
// （relation / status / select）。贴纸清单的 columns 是 编号·球员·组别·相册·状态，
// 第一个闭集列就是「组别」，于是文本按国家分段——这正是那份请求写的「按组组织」。
// 没有闭集列的列表就不分段，整份平铺，那也是对的：一张没有类目的表本来就只有一段。
import type { DomainRecord } from '@/business/types';

export type TextExportField = {
  readonly name: string;
  readonly label?: string;
  readonly type?: unknown;
};

const CLOSED_SET_TYPES = new Set(['relation', 'status', 'select', 'enum', 'multiselect']);

/** 这份投影里第一个能当分段依据的列，没有就返回 null。 */
export function groupingFieldOf(fields: readonly TextExportField[]): TextExportField | null {
  return fields.find(field => CLOSED_SET_TYPES.has(String(field.type ?? '').toLowerCase())) ?? null;
}

/**
 * 一段可以直接贴走的文本。
 *
 * 第一列是这条记录的身份（清单里读者找的就是它），其余列跟在后面用 ` · ` 连起来；
 * 分组列本身不再重复印在每一行上——它已经是那一段的标题了。
 */
export function groupedTextExport(input: {
  readonly title: string;
  readonly fields: readonly TextExportField[];
  readonly records: readonly DomainRecord[];
  readonly value: (field: TextExportField, record: DomainRecord) => string;
  readonly countLabel: (count: number) => string;
}): string {
  const { title, fields, records, value, countLabel } = input;
  const grouping = groupingFieldOf(fields);
  const body = fields.filter(field => field !== grouping);
  const line = (record: DomainRecord) => body
    .map(field => value(field, record))
    .filter(text => text !== '')
    .join(' · ');
  const header = `${title} · ${new Date().toISOString().slice(0, 10)} · ${countLabel(records.length)}`;
  if (!grouping) {
    return [header, '', ...records.map(record => line(record))].join('\n');
  }
  // 分段顺序按第一次出现，不排序：列表已经排过一次，读者手里的顺序和文本里的顺序要一样。
  const buckets = new Map<string, DomainRecord[]>();
  for (const record of records) {
    const key = value(grouping, record) || '—';
    const held = buckets.get(key);
    if (held) held.push(record);
    else buckets.set(key, [record]);
  }
  const sections = [...buckets.entries()].map(([key, rows]) => [
    `【${key}】${countLabel(rows.length)}`,
    ...rows.map(record => `  ${line(record)}`),
  ].join('\n'));
  return [header, '', ...sections].join('\n\n');
}

/**
 * 写剪贴板，写不进去就说清楚为什么。
 *
 * `navigator.clipboard` 在非安全上下文（http 的非 localhost）、被拒绝的权限、以及一部分
 * 内嵌 webview 里都不存在或直接 reject —— 那三种情况下静默失败等于一个按了没反应的按钮，
 * 而这正是浏览器 QA 会报出来的那一类缺陷。返回 false 让调用方把文本摊到一个可选中的
 * 文本框里，读者仍然拿得走。
 */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (!navigator.clipboard?.writeText) return false;
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
