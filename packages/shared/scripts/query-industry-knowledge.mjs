import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

function normalize(value) {
  return String(value ?? '').normalize('NFKC').toLocaleLowerCase('en');
}

function collectFacts(value, semanticPath = [], facts = []) {
  if (Array.isArray(value)) {
    for (const item of value) collectFacts(item, semanticPath, facts);
    return facts;
  }
  if (!value || typeof value !== 'object') return facts;
  if (typeof value.text === 'string') {
    facts.push({
      ...(typeof value.id === 'string' ? { id: value.id } : {}),
      path: semanticPath.join('.'),
      text: value.text,
    });
    return facts;
  }
  for (const [key, item] of Object.entries(value)) {
    collectFacts(item, [...semanticPath, key], facts);
  }
  return facts;
}

export function queryIndustryKnowledge({ knowledge, query, limit = 12 }) {
  const queryTerms = normalize(query).split(/\s+/u).filter(Boolean);
  if (queryTerms.length === 0) throw new Error('Knowledge query must not be empty.');
  const allFacts = collectFacts(knowledge);
  const matchingFacts = allFacts
    .map((fact, order) => {
      const path = normalize(fact.path);
      const text = normalize(fact.text);
      const matchedTerms = queryTerms.filter(term => path.includes(term) || text.includes(term));
      return {
        ...fact,
        matchedTerms,
        order,
        score: matchedTerms.reduce(
          (total, term) => total + (text.includes(term) ? 20 : 0) + (path.includes(term) ? 8 : 0),
          0,
        ),
      };
    })
    .filter(fact => fact.matchedTerms.length > 0)
    .sort(
      (left, right) =>
        right.matchedTerms.length - left.matchedTerms.length ||
        right.score - left.score ||
        left.order - right.order,
    );
  const facts = matchingFacts
    .slice(0, Math.max(1, limit))
    .map(({ order: _order, score: _score, ...fact }) => fact);
  const matchedTerms = queryTerms.filter(term =>
    matchingFacts.some(fact => fact.matchedTerms.includes(term)),
  );
  return {
    schemaVersion: 1,
    query,
    coverage: {
      totalFacts: allFacts.length,
      matchedFacts: matchingFacts.length,
      returnedFacts: facts.length,
      matchedTerms,
      unmatchedTerms: queryTerms.filter(term => !matchedTerms.includes(term)),
      truncated: facts.length < matchingFacts.length,
    },
    facts,
  };
}

async function main() {
  const args = process.argv.slice(2);
  const value = flag => {
    const index = args.indexOf(flag);
    return index >= 0 ? args[index + 1] : undefined;
  };
  const knowledgePath = args.find(arg => !arg.startsWith('--'));
  const query = value('--query');
  if (!knowledgePath || !query) {
    throw new Error(
      'Usage: query-industry-knowledge.mjs <knowledge.json> --query <terms> [--limit 12] [--output facts.json]',
    );
  }
  const knowledge = JSON.parse(await readFile(path.resolve(knowledgePath), 'utf8'));
  const result = queryIndustryKnowledge({
    knowledge,
    query,
    limit: value('--limit') ? Number(value('--limit')) : 12,
  });
  const output = `${JSON.stringify(result)}\n`;
  const outputPath = value('--output');
  if (outputPath) await writeFile(path.resolve(outputPath), output);
  else process.stdout.write(output);
}

const invokedScript = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (invokedScript === fileURLToPath(import.meta.url)) await main();
