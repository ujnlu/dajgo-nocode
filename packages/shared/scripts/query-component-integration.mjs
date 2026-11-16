import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function queryComponentIntegration({ manifest, componentApi, viewIds }) {
  if (!Array.isArray(viewIds) || viewIds.length === 0) {
    throw new Error('At least one View id is required');
  }
  const requested = [...new Set(viewIds)];
  const byView = new Map((manifest?.mappings ?? []).map(mapping => [mapping.viewId, mapping]));
  const mappings = requested.map(viewId => {
    const mapping = byView.get(viewId);
    if (!mapping) throw new Error(`Unknown View: ${viewId}`);
    return mapping;
  });
  const names = new Set(mappings.map(mapping => mapping.component));
  const components = (componentApi?.components ?? []).filter(component => names.has(component.name));
  if (components.length !== names.size) {
    throw new Error('Component integration mappings and API cards disagree');
  }
  return { schemaVersion: 1, mappings, components };
}

function parseArguments(argv) {
  const viewIds = [];
  let output;
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === '--view') viewIds.push(...String(argv[++index] ?? '').split(',').filter(Boolean));
    else if (argv[index] === '--output') output = argv[++index];
    else throw new Error(`Unknown argument: ${argv[index]}`);
  }
  return { viewIds, output };
}

async function main() {
  const root = path.resolve(process.argv[2] ?? '.');
  const { viewIds, output } = parseArguments(process.argv.slice(3));
  const result = queryComponentIntegration({
    manifest: JSON.parse(await readFile(path.join(root, 'industry/component-integration.json'), 'utf8')),
    componentApi: JSON.parse(await readFile(path.join(root, 'industry/component-api.json'), 'utf8')),
    viewIds,
  });
  const serialized = `${JSON.stringify(result, null, 2)}\n`;
  if (output) await writeFile(path.resolve(root, output), serialized);
  else process.stdout.write(serialized);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
