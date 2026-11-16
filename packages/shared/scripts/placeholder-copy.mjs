// Truthful empty-state copy explicitly denying sample records (“系统不会生成
// 示例记录”, “no sample records are generated”) must not count as positive
// placeholder-record evidence; only bounded negated phrases are removed, so
// literal sample records keep failing (SOURCES.md: negated placeholder-copy
// normalization).
const NEGATED_PLACEHOLDER_COPY =
  /(?:不会|不再|不能|不应|并不会?|从不|绝不|未|没有|无需|无)(?:自动)?(?:生成|创建|插入|提供|包含|填充|展示|显示)?(?:任何)?(?:示例|样例)(?:记录|数据)|(?:no|not|never|without|won't|will\s+not|doesn't|does\s+not|do\s+not)\s+(?:automatically\s+)?(?:generate|create|insert|include|provide|show|display\s+)?\s*(?:any\s+)?(?:sample|example)\s+(?:records?|data)/giu;

export function withoutNegatedPlaceholderCopy(source) {
  return source.replace(NEGATED_PLACEHOLDER_COPY, ' ');
}
