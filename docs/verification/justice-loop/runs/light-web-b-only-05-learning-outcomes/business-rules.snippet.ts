// ── 课程描述学习成果提取的规则 ───────────────────────────────────────────────
//
// 契约表达不了的那件事:把一段课程描述变成结构化学习成果。规则是确定性的:
//   1) 描述按行切分,以「科目：」「科目:」「模块：」或「N. 」开头的行是一个科目,其后直到下一个科目的行是它的描述;
//      第一个科目之前的文字是课程整体描述;
//   2) 从每段文字里抽主题短语(按标点切句,取 2–14 字的短语,去重);
//   3) 课程层面:知识 3 条、技能 3 条、价值观与责任 3 条(主题轮转);
//      每个科目:恰好 3 条,知识/技能/价值观与责任各 1 条(总数不超过 3 且三类都覆盖)。
// 重新提取:课程走「重新提取」边或改了描述,旧成果与科目删掉重建。
import { randomUUID } from 'node:crypto';
import { domainDatabase } from './database';

type Row = { id: string } & Record<string, unknown>;
const rowsOf = (entity: string): Row[] => (domainDatabase
  .prepare('SELECT id, data FROM manus_records WHERE entity = ?')
  .all(entity) as { id: string; data: string }[])
  .map(row => ({ ...(JSON.parse(row.data) as Record<string, unknown>), id: row.id }));
const insertRow = domainDatabase.prepare('INSERT INTO manus_records (entity, id, owner_id, tenant_id, version, data, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?, ?)');
const deleteRow = domainDatabase.prepare('DELETE FROM manus_records WHERE entity = ? AND id = ?');
const writeRow = domainDatabase.prepare('UPDATE manus_records SET data = ?, version = version + 1, updated_at = ? WHERE entity = ? AND id = ?');
function addRow(entity: string, data: Record<string, unknown>, actor: DomainActor): string {
  const id = randomUUID(); const now = Date.now();
  insertRow.run(entity, id, actor.id, actor.tenantId ?? null, JSON.stringify(data), now, now); return id;
}
function saveRow(entity: string, row: Row): void { const { id, ...data } = row; writeRow.run(JSON.stringify(data), Date.now(), entity, id); }
const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');
const sameRecord = (reference: unknown, row: Row, primaryField: string): boolean =>
  reference === row.id || (typeof reference === 'string' && reference !== '' && reference === row[primaryField]);

const SUBJECT_LINE = /^\s*(?:科目|模块|单元|课程模块|Subject|Module)\s*[：:]\s*(.+)$|^\s*(?:\d+|[一二三四五六七八九十]+)[.、．)]\s*(?:科目\s*[：:]\s*)?(.+)$/u;
type Section = { name: string; body: string };
function splitSections(description: string): { overview: string; subjects: Section[] } {
  const lines = description.replace(/\r/g, '').split('\n');
  const subjects: Section[] = []; const overview: string[] = [];
  let current: Section | null = null;
  for (const raw of lines) {
    const line = raw.trim(); if (!line) continue;
    const match = SUBJECT_LINE.exec(line);
    if (match) {
      const title = (match[1] ?? match[2] ?? '').trim();
      // 「科目：数据结构 —— 介绍……」这类同一行既有名字又有描述,在破折号/冒号处分开。
      const [name, ...rest] = title.split(/\s*(?:——|—|-|:|：)\s*/u);
      current = { name: name.trim(), body: rest.join(' ').trim() };
      subjects.push(current);
    } else if (current) current.body = `${current.body} ${line}`.trim();
    else overview.push(line);
  }
  return { overview: overview.join(' '), subjects: subjects.filter(section => section.name) };
}
function topicsOf(body: string, fallback: string): string[] {
  const phrases = body
    .replace(/[（(][^）)]*[）)]/g, ' ')
    .split(/[，,。．.；;：:！!？?、\s]+/u)
    .map(piece => piece
      // 去掉句首的说明性动词/副词短语(「系统介绍」「全面讲解」「帮助学生建立」),剩下的才是主题。
      .replace(/^(?:本课程|本科目|本模块|课程|科目|学生|学习者|学员|将|能够|能|会|通过|系统|全面|深入|重点|主要|旨在|着重|侧重|介绍|讲授|讲解|涵盖|包括|包含|了解|掌握|学习|学会|培养|建立|帮助|使|让|以及|和|与|及|等)+/u, '')
      .replace(/(?:的能力|的态度|的方法)$/u, '')
      .trim())
    .filter(piece => piece.length >= 2 && piece.length <= 14);
  const unique = [...new Set(phrases)];
  return unique.length > 0 ? unique : [fallback];
}
const TEMPLATES: Record<string, string[]> = {
  知识: ['理解{topic}的基本概念、原理与术语', '描述{topic}的核心要素及其相互关系', '解释{topic}在课程情境中的作用与适用范围'],
  技能: ['运用{topic}的方法分析并解决实际问题', '按照规范完成与{topic}相关的实践任务并给出结果', '评估{topic}的不同方案并提出改进建议'],
  价值观与责任: ['在{topic}相关的学习与实践中遵守学术诚信与职业伦理', '以负责任的态度对待{topic}相关决策及其对他人与社会的影响', '在{topic}相关的团队协作中尊重多元观点并主动承担责任'],
};
const CATEGORIES = ['知识', '技能', '价值观与责任'];
function statements(category: string, topics: string[], count: number, offset = 0): { statement: string; topic: string }[] {
  const out: { statement: string; topic: string }[] = [];
  for (let index = 0; index < count; index += 1) {
    const topic = topics[(index + offset) % topics.length];
    const template = TEMPLATES[category][index % TEMPLATES[category].length];
    out.push({ statement: template.replace('{topic}', topic), topic });
  }
  return out;
}
function clearExtraction(courseId: string): void {
  for (const row of rowsOf('LearningOutcome')) if (row.course === courseId) deleteRow.run('LearningOutcome', row.id);
  for (const row of rowsOf('Subject')) if (row.course === courseId) deleteRow.run('Subject', row.id);
}
function extract(course: Row, actor: DomainActor): string {
  clearExtraction(course.id);
  const { overview, subjects } = splitSections(text(course.description));
  const courseTopics = topicsOf(overview || text(course.description), text(course.name) || '本课程');
  let sequence = 0; let made = 0;
  for (const category of CATEGORIES) {
    for (const item of statements(category, courseTopics, 3, CATEGORIES.indexOf(category) * 3)) {
      sequence += 1; made += 1;
      addRow('LearningOutcome', { statement: item.statement, course: course.id, subject: null, level: '课程层面', category, topic: item.topic, sequence }, actor);
    }
  }
  const notes: string[] = [`课程层面：知识 3 条、技能 3 条、价值观与责任 3 条（主题：${courseTopics.slice(0, 4).join('、')}${courseTopics.length > 4 ? '…' : ''}）`];
  for (const section of subjects) {
    const subjectId = addRow('Subject', { name: section.name, course: course.id, description: section.body }, actor);
    const topics = topicsOf(section.body, section.name);
    let subjectSequence = 0;
    for (const category of CATEGORIES) {
      const [item] = statements(category, topics, 1, CATEGORIES.indexOf(category));
      subjectSequence += 1; made += 1;
      addRow('LearningOutcome', { statement: item.statement, course: course.id, subject: subjectId, level: '科目层面', category, topic: item.topic, sequence: subjectSequence }, actor);
    }
    notes.push(`科目「${section.name}」：3 条（知识/技能/价值观与责任各 1）`);
  }
  if (subjects.length === 0) notes.push('未识别到科目：请让每个科目另起一行并以「科目：」开头');
  return `${new Date().toISOString().slice(0, 16).replace('T', ' ')} 提取完成，共 ${made} 条。${notes.join('；')}。`;
}

export const businessRules: BusinessRules = {
  beforeCreate(input, context) {
    if (context.entity !== 'Course' || String(context.actor.id).startsWith('system')) return;
    if (!text(input.description)) throw new DomainRepositoryError('BAD_REQUEST', '请先输入课程描述，再提取学习成果。');
    return { ...input, status: '待提取' };
  },
  afterCreate(record, context) {
    if (context.entity !== 'Course' || String(context.actor.id).startsWith('system')) return;
    const note = extract(record as Row, context.actor);
    saveRow('Course', { ...(record as Row), status: '已提取', extractionNote: note });
  },
  afterUpdate(record, context) {
    if (context.entity !== 'Course') return undefined;
    if (text(record.description) === text(context.record?.description)) return undefined;
    const note = extract(record as Row, context.actor);
    saveRow('Course', { ...(record as Row), status: '已提取', extractionNote: note });
    return undefined;
  },
  // 删课程即删它提取出来的科目与成果:钩子跑在引用检查之前,删掉的行不再被计数。
  beforeRemove(record, context) {
    if (context.entity === 'Course') clearExtraction(String(record.id));
    if (context.entity === 'Subject') for (const row of rowsOf('LearningOutcome')) if (row.subject === record.id) deleteRow.run('LearningOutcome', row.id);
  },
  afterTransition(record, context) {
    if (context.entity !== 'Course' || text(record.status) !== '待提取') return;
    const note = extract(record as Row, context.actor);
    saveRow('Course', { ...(record as Row), status: '已提取', extractionNote: note });
  },
};
