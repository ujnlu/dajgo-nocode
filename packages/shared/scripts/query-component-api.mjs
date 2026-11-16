import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function queryComponentApi({ manifest, componentNames }) {
  const names = [...new Set(componentNames ?? [])];
  if (names.length === 0) throw new Error('Provide at least one component API name.');
  const byName = new Map((manifest.components ?? []).map(component => [component.name, component]));
  const unknown = names.filter(name => !byName.has(name));
  if (unknown.length > 0) throw new Error(`Unknown component API cards: ${unknown.join(', ')}`);
  return {
    schemaVersion: manifest.schemaVersion ?? 1,
    sourceReadPolicy: manifest.sourceReadPolicy,
    components: names.map(name => byName.get(name)),
  };
}

async function main() {
  const args = process.argv.slice(2);
  const value = flag => {
    const index = args.indexOf(flag);
    return index >= 0 ? args[index + 1] : undefined;
  };
  const manifestPath = args.find(arg => !arg.startsWith('--'));
  const componentNames = value('--component')?.split(',').map(name => name.trim()).filter(Boolean);
  if (!manifestPath || !componentNames?.length) {
    throw new Error(
      'Usage: query-component-api.mjs <component-api.json> --component <name,name> [--output cards.json]',
    );
  }
  const manifest = JSON.parse(await readFile(path.resolve(manifestPath), 'utf8'));
  const output = `${JSON.stringify(queryComponentApi({ manifest, componentNames }))}\n`;
  const outputPath = value('--output');
  if (outputPath) await writeFile(path.resolve(outputPath), output);
  else process.stdout.write(output);
}

const invokedScript = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (invokedScript === fileURLToPath(import.meta.url)) await main();
