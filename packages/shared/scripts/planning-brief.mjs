import { fixtureIdentityField } from './generation-governance.mjs';

function fieldBrief(field) {
  return Object.fromEntries(
    [
      ['name', field?.name],
      ['label', field?.label],
      ['type', field?.type],
      ['required', field?.required],
      ['sensitive', field?.sensitive],
      ['relationEntity', field?.relationEntity],
      ['options', field?.options],
    ].filter(([, value]) => value !== undefined),
  );
}

function temporalFormat(type) {
  if (type === 'date') return 'YYYY-MM-DD';
  if (type === 'datetime') return 'YYYY-MM-DDTHH:mm:ss.sssZ';
  return undefined;
}

function compactRequirement(requirement) {
  return {
    id: requirement.id,
    text: requirement.text,
    contractKeys: requirement.contractKeys ?? [],
  };
}

function requirementTouchesPending(requirement, pendingViewIds, pendingEntityNames) {
  const keys = requirement?.contractKeys ?? [];
  if (keys.length === 0) return true;
  return keys.some(key =>
    pendingViewIds.some(viewId => key === `view:${viewId}`)
    || pendingEntityNames.some(entity =>
      key === `entity:${entity}` || key.startsWith(`field:${entity}.`),
    ),
  );
}

function createBusinessContext({
  appDefinition,
  promptBusinessContract,
  pendingViewIds,
  pendingEntityNames,
}) {
  const app = appDefinition?.app ?? {};
  const prompt = promptBusinessContract?.prompt ?? {};
  const acceptedRequirements = (promptBusinessContract?.requirements ?? [])
    .filter(requirement => requirement?.decision === 'accepted')
    .filter(requirement => requirement?.source === 'user')
    .filter(requirement =>
      requirementTouchesPending(requirement, pendingViewIds, pendingEntityNames),
    )
    .map(compactRequirement);

  return Object.fromEntries(
    [
      ['complete', true],
      ['audience', prompt.audience ?? appDefinition?.audience],
      ['generationLocale', prompt.generationLocale ?? app.locale],
      ['appName', app.name],
      ['subtitle', app.subtitle],
      ['productDescription', appDefinition?.description],
      ['primaryGoals', appDefinition?.primaryGoals],
      ['acceptedRequirements', acceptedRequirements],
    ].filter(([, value]) => value !== undefined),
  );
}

export function createPlanningBrief({
  appDefinition,
  pageFamilyPlan,
  fixturePlan,
  promptBusinessContract,
  referenceDate = new Date().toISOString().slice(0, 10),
}) {
  const pendingViewIds = pageFamilyPlan?.pendingViewIds ?? [];
  const pendingEntityNames = fixturePlan?.pendingEntityNames ?? [];
  const entitiesByName = new Map(
    (appDefinition?.app?.entities ?? []).map(entity => [entity.name, entity]),
  );
  const fixtureByName = new Map(
    (fixturePlan?.entities ?? []).map(entity => [entity.entity, entity]),
  );

  return {
    schemaVersion: 1,
    phase: 'planning',
    businessContext: createBusinessContext({
      appDefinition,
      promptBusinessContract,
      pendingViewIds,
      pendingEntityNames,
    }),
    pageFamilies: pendingViewIds.length === 0
      ? {
          status: 'complete',
          familyCount: pageFamilyPlan?.families?.length ?? 0,
          assignmentCount: pageFamilyPlan?.assignments?.length ?? 0,
        }
      : {
          status: 'pending',
          writeTarget: 'industry/planning-response.json',
          template: pageFamilyPlan,
        },
    fixtures: pendingEntityNames.length === 0
      ? {
          status: 'complete',
          entityCount: fixturePlan?.entities?.length ?? 0,
        }
      : {
          status: 'pending',
          writeTarget: 'industry/planning-response.json',
          referenceDate,
          qualityRules: [
            'Use valid ISO dates and keep current operational records near referenceDate unless the entity is explicitly historical.',
            'Use distinct media for distinct records; do not repeat one image URL across a gallery or catalog.',
            'An `image` field is a photograph of the thing, so fill it with a real one: an https URL on images.unsplash.com or images.pexels.com, one per record, chosen for what the record actually is. Browser QA tolerates those two hosts being unreachable, so a sandbox without DNS degrades the picture instead of blocking the release. A drawn SVG is the fallback for a surface with nothing to photograph, not the content of a photograph slot -- a menu of geometric plates is what that produces.',
            'Keep relationships, quantities, totals, capacities, states, and timestamps mutually consistent.',
          ],
          template: {
            schemaVersion: fixturePlan?.schemaVersion ?? 1,
            mode: fixturePlan?.mode ?? 'ai-authored-data',
            entities: pendingEntityNames.map(name => fixtureByName.get(name)).filter(Boolean),
            relationships: fixturePlan?.relationships ?? [],
            pendingEntityNames,
          },
          pendingEntities: pendingEntityNames.map(name => {
            const planEntity = fixtureByName.get(name);
            const contractEntity = entitiesByName.get(name);
            return {
              entity: name,
              ...(contractEntity?.label ? { label: contractEntity.label } : {}),
              identityField: planEntity?.identityField ?? fixtureIdentityField(contractEntity),
              stateField: planEntity?.stateField ?? null,
              expectedStates: planEntity?.expectedStates ?? [],
              fields: (contractEntity?.fields ?? []).map(field => ({
                ...fieldBrief(field),
                ...(temporalFormat(field?.type) ? { format: temporalFormat(field.type) } : {}),
              })),
            };
          }),
        },
    instructions: [
      'This brief contains the complete business context needed for the pending decisions.',
      'Read only this brief. Do not read selection.json, selection.*.json, requirements/user-prompt.md, industry/page-family-plan.json, fixture-plan.json, visual-adoption.json, or style-architecture.json.',
      'Write only industry/planning-response.json with the pending pageFamilies and fixtures sections shown here.',
      'Do not modify completed sections; the workflow preserves them mechanically.',
      'For fixtures, replace pending mode with initial-data plus distinct records, or empty-state plus a concrete reason where policy requires it.',
    ],
  };
}

function responseEntities(response) {
  return new Map(
    (response?.fixtures?.entities ?? []).map(entity => [entity?.entity, entity]),
  );
}

export function applyPlanningResponse({ pageFamilyPlan, fixturePlan }, response) {
  const pendingViewIds = pageFamilyPlan?.pendingViewIds ?? [];
  const pageResponse = response?.pageFamilies;
  const nextPageFamilyPlan = pendingViewIds.length > 0 && pageResponse
    ? {
        ...pageFamilyPlan,
        families: pageResponse.families ?? [],
        assignments: pageResponse.assignments ?? [],
        pendingViewIds: [],
      }
    : pageFamilyPlan;

  const replacements = responseEntities(response);
  const pendingEntityNames = fixturePlan?.pendingEntityNames ?? [];
  const nextEntities = (fixturePlan?.entities ?? []).map(entity =>
    pendingEntityNames.includes(entity.entity) && replacements.has(entity.entity)
      ? { ...entity, ...replacements.get(entity.entity) }
      : entity,
  );
  const resolvedNames = new Set(
    nextEntities
      .filter(entity => entity.mode && entity.mode !== 'pending')
      .map(entity => entity.entity),
  );
  const relationshipReplacements = new Map(
    (response?.fixtures?.relationships ?? []).map(relation => [relation?.key, relation]),
  );
  const nextFixturePlan = {
    ...fixturePlan,
    entities: nextEntities,
    relationships: (fixturePlan?.relationships ?? []).map(relation =>
      relationshipReplacements.has(relation.key)
        ? { ...relation, ...relationshipReplacements.get(relation.key) }
        : relation,
    ),
    pendingEntityNames: pendingEntityNames.filter(name => !resolvedNames.has(name)),
  };

  return { pageFamilyPlan: nextPageFamilyPlan, fixturePlan: nextFixturePlan };
}
