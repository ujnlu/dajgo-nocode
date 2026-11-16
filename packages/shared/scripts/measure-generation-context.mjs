import { access, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

function measurement(text) {
  const bytes = Buffer.byteLength(text);
  return { bytes, estimatedTokens: Math.ceil(bytes / 4) };
}

function optionalMeasurement(text) {
  return text ? { available: true, ...measurement(text) } : { available: false, bytes: 0, estimatedTokens: 0 };
}

async function optionalRead(filePath) {
  try {
    await access(filePath);
    return await readFile(filePath, 'utf8');
  } catch {
    return null;
  }
}

function sliceMeasurement(sliceText, fullText) {
  if (!sliceText) return { available: false };
  const slice = measurement(sliceText);
  const full = measurement(fullText);
  return {
    available: true,
    ...slice,
    savingsPercent: Math.max(0, Math.round((1 - slice.bytes / full.bytes) * 100)),
  };
}

export async function measureGenerationContext(root) {
  const industryRoot = path.join(root, 'industry');
  const componentApiText = await readFile(path.join(industryRoot, 'component-api.json'), 'utf8');
  const componentSliceText = await optionalRead(
    path.join(industryRoot, 'current-component-api.json'),
  );
  const componentIntegrationText = await readFile(
    path.join(industryRoot, 'component-integration.json'),
    'utf8',
  );
  const componentIntegrationSliceText = await optionalRead(
    path.join(industryRoot, 'current-component-integration.json'),
  );
  // Generated apps no longer carry industry/knowledge.json; older app roots
  // still do, so it measures as 0 bytes rather than failing the whole report.
  const knowledgeText = (await optionalRead(path.join(industryRoot, 'knowledge.json'))) ?? '';
  const knowledgeSliceText = await optionalRead(
    path.join(industryRoot, 'current-knowledge-slice.json'),
  );
  const fullContractText = await readFile(
    path.join(industryRoot, 'final-app-definition.json'),
    'utf8',
  );
  const sliceText = await optionalRead(path.join(industryRoot, 'current-contract-slice.json'));
  const workflowReportText = await optionalRead(path.join(root, '.manus/workflow-report.json'));
  const currentDomainSliceText = await optionalRead(
    path.join(industryRoot, 'current-domain-slice.json'),
  );
  const databaseTargetText = await optionalRead(path.join(root, '.manus/database-target.json'));
  const databaseCapabilitiesText = await optionalRead(
    path.join(root, '.manus/database-capabilities.json'),
  );
  const componentApi = JSON.parse(componentApiText);
  const componentMeasurement = measurement(componentApiText);
  const componentDiscoveryContextText = JSON.stringify({
    readPolicy: 'search-complete-index-with-rg; read API cards only for the active View',
    selected: (componentApi.components ?? []).map(component => component.name),
  });
  const componentContextText =
    componentIntegrationSliceText ?? componentSliceText ?? componentDiscoveryContextText;
  const fullComponentPlanningText = `${componentIntegrationText}\n${componentApiText}`;
  const fullMeasurement = measurement(fullContractText);
  const componentCount = componentApi.components?.length ?? 0;
  let workflowReport = { available: false };
  if (workflowReportText) {
    const full = JSON.parse(workflowReportText);
    const summaryText = JSON.stringify({
      status: full.status,
      stages: Object.fromEntries(
        Object.entries(full.stages ?? {}).map(([name, stage]) => [name, stage?.status]),
      ),
      errors: full.errors ?? [],
    });
    workflowReport = {
      available: true,
      readPolicy: 'summary-only',
      full: measurement(workflowReportText),
      summary: measurement(summaryText),
    };
  }
  const databaseTarget = optionalMeasurement(databaseTargetText);
  const databaseCapabilities = optionalMeasurement(databaseCapabilitiesText);
  const currentDomainSlice = optionalMeasurement(currentDomainSliceText);
  const databaseModelFacingBytes =
    databaseTarget.bytes + databaseCapabilities.bytes + currentDomainSlice.bytes;
  const baselineFullModelFacingBytes =
    measurement(fullComponentPlanningText).bytes +
    measurement(knowledgeText).bytes +
    measurement(fullContractText).bytes;
  const totalModelFacingBytes =
    measurement(componentContextText).bytes +
    measurement(knowledgeSliceText ?? knowledgeText).bytes +
    measurement(sliceText ?? fullContractText).bytes +
    databaseModelFacingBytes;
  return {
    schemaVersion: 1,
    estimateMethod: 'ceil(UTF-8 bytes / 4); actual model tokenization varies',
    componentApi: {
      ...componentMeasurement,
      componentCount,
      modelFacingCardWindow: 6,
      progressiveCardReading: componentCount > 6,
      qualityLimit: false,
      budgetAppliesTo: 'model-context-window-only; required app capabilities are never capped',
    },
    componentDiscoveryContext: measurement(componentDiscoveryContextText),
    componentSlice: sliceMeasurement(componentSliceText, componentApiText),
    fullComponentIntegration: measurement(componentIntegrationText),
    fullComponentPlanning: measurement(fullComponentPlanningText),
    componentIntegrationSlice: sliceMeasurement(
      componentIntegrationSliceText,
      fullComponentPlanningText,
    ),
    fullKnowledge: measurement(knowledgeText),
    knowledgeSlice: sliceMeasurement(knowledgeSliceText, knowledgeText),
    fullContract: fullMeasurement,
    contractSlice: sliceMeasurement(sliceText, fullContractText),
    databasePlanning: {
      target: databaseTarget,
      capabilities: databaseCapabilities,
      currentDomainSlice,
      modelFacingBytes: databaseModelFacingBytes,
      withinBudget: databaseModelFacingBytes <= 2_560,
    },
    baselineFullModelFacing: {
      bytes: baselineFullModelFacingBytes,
      estimatedTokens: Math.ceil(baselineFullModelFacingBytes / 4),
    },
    totalModelFacing: {
      bytes: totalModelFacingBytes,
      estimatedTokens: Math.ceil(totalModelFacingBytes / 4),
      withinBaseline: totalModelFacingBytes <= baselineFullModelFacingBytes,
      contextMode:
        knowledgeSliceText && sliceText ? 'progressive-slices' : 'full-fallback',
    },
    workflowReport,
  };
}

async function main() {
  const root = process.argv[2];
  if (!root) throw new Error('Usage: measure-generation-context.mjs <generated-app-root>');
  process.stdout.write(
    `${JSON.stringify(await measureGenerationContext(path.resolve(root)), null, 2)}\n`,
  );
}

const invokedScript = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (invokedScript === fileURLToPath(import.meta.url)) await main();
