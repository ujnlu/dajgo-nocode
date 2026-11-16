// 从一条正则里采一个能匹配它的串。
//
// 一列声明了 `validation.pattern`,值就得长那个样子:词表和身份兜底都造不出
// `^(?:\d{2})(?:\s+\d{2})*$`,播种器于是往一个有格式的列里写「待补充」,而产品自己的行为测试拿
// 这一行去建记录 —— 实测一份彩票产品:`Dezenas apostadas tem um formato incorreto`,product-tests
// 门红,verify blocked。
//
// 只认最常见的那一小段语法:锚点、\d \w \s \. 与字面量、字符类(含区间)、(?:…) / (…) 分组、
// {n} {m,n} ? * + 量词、顶层或组内的 |。看不懂的(回溯引用、断言、\b、命名组)返回 undefined,
// 让调用方走老路 —— 一个采错的值比「待补充」更糟,所以采完再用真正的 RegExp 验一次。
// `index` 让不同的行采到不同的值:量词的次数、字符类里的字、交替的分支都按它走。
export function sampleFromPattern(pattern, index = 0) {
  if (typeof pattern !== 'string' || pattern.trim() === '') return undefined;
  const src = pattern;
  let at = 0;
  let salt = 0;
  const pickIn = span => span[(index + (salt += 1)) % span.length];
  const classChars = body => {
    if (body[0] === '^') return undefined;
    const chars = [];
    let i = 0;
    while (i < body.length) {
      const c = body[i];
      if (c === '\\') {
        const e = body[i + 1];
        if (e === 'd') chars.push(...'0123456789');
        else if (e === 'w') chars.push(...'abcdefghijklmnopqrstuvwxyz0123456789');
        else if (e === 's') chars.push(' ');
        else chars.push(e);
        i += 2;
        continue;
      }
      if (body[i + 1] === '-' && i + 2 < body.length) {
        const lo = body.charCodeAt(i);
        const hi = body.charCodeAt(i + 2);
        if (hi < lo || hi - lo > 200) return undefined;
        for (let code = lo; code <= hi; code += 1) chars.push(String.fromCharCode(code));
        i += 3;
        continue;
      }
      chars.push(c);
      i += 1;
    }
    return chars.length > 0 ? chars : undefined;
  };
  const quantifier = () => {
    const m = /^(?:\{(\d+)(?:,(\d*))?\}|[?*+])/u.exec(src.slice(at));
    if (!m) return { min: 1, max: 1 };
    at += m[0].length;
    if (m[0] === '?') return { min: 0, max: 1 };
    if (m[0] === '*') return { min: 0, max: 3 };
    if (m[0] === '+') return { min: 1, max: 3 };
    const min = Number(m[1]);
    const max = m[2] === undefined ? min : (m[2] === '' ? min + 3 : Number(m[2]));
    return { min, max };
  };
  const times = ({ min, max }) => min + ((index + (salt += 1)) % (max - min + 1));
  // 解析一个序列直到 `)` 或串尾;交替在这一层处理。返回一组「发射器」。
  const sequence = () => {
    const alternatives = [[]];
    while (at < src.length) {
      const c = src[at];
      if (c === ')') break;
      if (c === '|') { alternatives.push([]); at += 1; continue; }
      if (c === '^' || c === '$') { at += 1; continue; }
      let atom;
      let whitespace = false;
      if (c === '(') {
        at += 1;
        if (src[at] === '?') {
          if (src[at + 1] === ':') at += 2;
          else return undefined; // 断言、命名组:不认
        }
        const inner = sequence();
        if (inner === undefined || src[at] !== ')') return undefined;
        at += 1;
        atom = () => inner.map(fn => fn()).join('');
      } else if (c === '[') {
        const close = src.indexOf(']', at + 1);
        if (close < 0) return undefined;
        const chars = classChars(src.slice(at + 1, close));
        if (!chars) return undefined;
        at = close + 1;
        atom = () => pickIn(chars);
      } else if (c === '\\') {
        const e = src[at + 1];
        at += 2;
        if (e === 'd') atom = () => pickIn('0123456789');
        else if (e === 'w') atom = () => pickIn('abcdefghijklmnopqrstuvwxyz');
        else if (e === 's') { atom = () => ' '; whitespace = true; }
        else if (e === 'n') atom = () => '\n';
        else if (e === 't') atom = () => '\t';
        else if (/[A-Za-z0-9]/u.test(e)) return undefined; // \b \B \1 之类
        else atom = () => e;
      } else if (c === '.') {
        at += 1;
        atom = () => pickIn('abcdefghijklmnopqrstuvwxyz0123456789');
      } else {
        at += 1;
        atom = () => c;
      }
      const q = quantifier();
      // 空白一次就够:`\s+` 采成两个空格合法但难看,而分隔符只需要一个。
      const n = times(q);
      const count = whitespace ? Math.min(n, 1) || (q.min > 0 ? 1 : 0) : n;
      alternatives[alternatives.length - 1].push(() => Array.from({ length: count }, () => atom()).join(''));
    }
    return alternatives[(index + (salt += 1)) % alternatives.length];
  };
  const parsed = sequence();
  if (parsed === undefined || at !== src.length) return undefined;
  const out = parsed.map(fn => fn()).join('');
  try {
    return new RegExp(pattern, 'u').test(out) ? out : undefined;
  } catch {
    return undefined;
  }
}
