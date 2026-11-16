// ── 游戏开发术语学习站的规则 ─────────────────────────────────────────────────
//
// 契约表达不了的一件事:练习的判分。学习者提交「作答记录」时,拿题库里的正确答案比对(大小写、首尾空白、
// 全角/半角标点与常见别名不计),写下判定;答错时把正确答案和详细解释一并写进记录 —— 请求原话
// 「若答案错误,系统显示正确答案和详细解释」。
import { domainDatabase } from './database';

type Row = { id: string } & Record<string, unknown>;
const rowsOf = (entity: string): Row[] => (domainDatabase
  .prepare('SELECT id, data FROM manus_records WHERE entity = ?')
  .all(entity) as { id: string; data: string }[])
  .map(row => ({ ...(JSON.parse(row.data) as Record<string, unknown>), id: row.id }));
const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');
const sameRecord = (reference: unknown, row: Row, primaryField: string): boolean =>
  reference === row.id || (typeof reference === 'string' && reference !== '' && reference === row[primaryField]);
const normalise = (value: string): string => value
  .toLowerCase()
  .replace(/[（）]/g, match => (match === '（' ? '(' : ')'))
  .replace(/[，,。.;；:：、\s'"`]+/g, '')
  .replace(/^(?:the|a|an)/u, '');
const matches = (given: string, expected: string): boolean => {
  const answers = expected.split(/\s*[|｜/]\s*/u).map(normalise).filter(Boolean);
  const mine = normalise(given);
  return mine !== '' && answers.some(answer => answer === mine);
};

export const businessRules: BusinessRules = {
  beforeCreate(input, context) {
    // 播种器不跑钩子,不需要「跳过播种」的守卫;而开发态的匿名访客会被映射成种子行的 owner 身份(id 以 system 开头),那样的守卫会把真人挡掉。
    if (context.entity !== 'Attempt') return;
    const question = rowsOf('Question').find(row => sameRecord(input.question, row, 'prompt'));
    if (!question) throw new DomainRepositoryError('BAD_REQUEST', '请先选择一道练习题。');
    const given = text(input.givenAnswer);
    if (!given) throw new DomainRepositoryError('BAD_REQUEST', '请输入你的答案再提交。');
    const correct = matches(given, text(question.answer));
    return {
      ...input,
      result: correct ? '正确' : '错误',
      correctAnswer: text(question.answer),
      explanation: text(question.explanation),
      feedback: correct
        ? `回答正确！${text(question.explanation).slice(0, 60)}${text(question.explanation).length > 60 ? '…' : ''}`
        : `回答错误。正确答案是「${text(question.answer)}」。${text(question.explanation)}`,
    };
  },
};
