// 品牌徽标上印哪几个字。
//
// 徽标此前只印产品名的第一个字符：「LR Automação」印成一个「L」，请求里写明的字母组合
// （「Logo 为 LR Automação，字母 R 为橙色」）在产品上一个字都没有。一个字对 CJK 名字是对的
// （「宴请酒店」印「宴」），对拉丁名字不是：拉丁品牌的徽标是首字母组合，两个字母才认得出是谁。
//
// 规则只读名字本身，不读请求：开头是 2–3 个大写字母的缩写词（LR、ERP、XYZ）就用它；否则取
// 前两个拉丁词的首字母（「Homérico Frotas」→ HF）；只有一个拉丁词就取它的首字母；名字不以
// 拉丁字母开头（CJK、西里尔、阿拉伯）就保留原来的一个字符。第二个字母走强调色（见调用方）：
// 双色字母组合是徽标最常见的画法，也是请求点名「其中一个字母用品牌色」时唯一能落地的形状。
export function brandMonogram(name: string | null | undefined): readonly string[] {
  const trimmed = String(name ?? '').trim();
  if (trimmed === '') return ['·'];
  const acronym = trimmed.match(/^([A-Z]{2,3})(?![A-Za-z])/u);
  if (acronym) return acronym[1].split('');
  const words = trimmed.split(/[\s\-–—·/|]+/u).filter(word => /^[A-Za-zÀ-ÖØ-öø-ÿ]/u.test(word));
  if (words.length === 0) return [trimmed.slice(0, 1)];
  return words.slice(0, 2).map(word => word.charAt(0).toUpperCase());
}
