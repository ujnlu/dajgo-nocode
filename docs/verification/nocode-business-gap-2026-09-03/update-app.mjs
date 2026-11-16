// Update an existing generated application without replaying or replacing its database.
// Usage: node update-app.mjs <repository> <run-root>
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { repairLabDeclaration } from './application-repairs.mjs';
const [repository, runRoot] = process.argv.slice(2).map(value => path.resolve(value));
if (!repository || !runRoot) throw new Error('Pass repository and run root.');
const app = path.join(runRoot, 'generated-app');
const { recompileFromContract } = await import(pathToFileURL(path.join(repository, 'new-sKills/scripts/extend-contract.mjs')));
const { renderApp } = await import(pathToFileURL(path.join(repository, 'no-code/dajgo-nocode/scripts/render-app.mjs')));
for (const relative of ['domain.json', 'local-packs/tob/authored-domain/app-definition.json', 'generated-app/industry/final-app-definition.json']) {
  const file = path.join(runRoot, relative);
  const data = JSON.parse(await fs.readFile(file, 'utf8'));
  repairLabDeclaration(data.app ?? data);
  await fs.writeFile(file, JSON.stringify(data, null, 2) + '\n');
}
for (const file of ['router.ts', 'types.ts', 'upload-values.ts', 'field-translation.ts', 'arabic-name.ts', 'repository.ts', 'field-values.ts']) {
  await fs.copyFile(path.join(repository, 'assets/manus-web-dev/ProviderAdapters/local-sqlite/server/manus-domain', file), path.join(app, 'server/manus-domain', file));
}
// Refresh hook type declarations while preserving this application's own rules.
const rulesFile = path.join(app, 'server/manus-domain/business-rules.ts');
const rules = await fs.readFile(rulesFile, 'utf8');
const ruleTypes = await fs.readFile(path.join(repository, 'assets/manus-web-dev/ProviderAdapters/local-sqlite/server/manus-domain/business-rules.ts'), 'utf8');
if (!rules.includes('function prepare(')) throw new Error('Application rule shape changed; review before updating.');
await fs.writeFile(rulesFile, ruleTypes.slice(0, ruleTypes.indexOf('export const businessRules')) + rules.slice(rules.indexOf('function prepare(')));
for (const file of ['types.ts', 'declared-state.ts', 'transition-receipt.ts']) {
  await fs.copyFile(path.join(repository, 'new-sKills/templates/web-db-user/client/src/business', file), path.join(app, 'client/src/business', file));
}
const contract = JSON.parse(await fs.readFile(path.join(app, 'industry/final-app-definition.json'), 'utf8'));
await recompileFromContract(app, contract);
await renderApp(app);
console.log('Updated declarations and shared runtime. Existing database retained.');
