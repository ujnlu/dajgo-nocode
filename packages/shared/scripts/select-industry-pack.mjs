import { readFile } from "node:fs/promises";
import path from "node:path";

// knowledge.json is a maintainer source for the shipped knowledge index, not a
// runtime asset. Every fact in it carries an `origin`/`sourceIds` back-pointer
// into app-definition.json or visual-recommendation.json -- it is a prose
// restatement of those two, and nothing ever read the object this loader handed
// back. Selecting it only copied a dead ~33 KiB file into every generated app.
// Searching those facts goes through indexes/manus-knowledge-index.jsonl.gz.
const ASSETS = {
  pack: "pack.json",
  appDefinition: "app-definition.json",
  visualRecommendation: "visual-recommendation.json",
};

function assertPackId(packId) {
  if (!/^(?:toc|tob)\/[a-z0-9][a-z0-9-]*$/u.test(packId)) {
    throw new Error(`Invalid industry pack id: ${packId}`);
  }
}

export async function selectIndustryPack({ industryPacksRoot, packId }) {
  assertPackId(packId);
  const packRoot = path.resolve(industryPacksRoot, packId);
  const selected = { id: packId, root: packRoot };
  for (const [key, fileName] of Object.entries(ASSETS)) {
    try {
      selected[key] = JSON.parse(await readFile(path.join(packRoot, fileName), "utf8"));
    } catch (error) {
      throw new Error(`Missing industry pack asset: ${packId}/${fileName}`, { cause: error });
    }
  }
  return selected;
}

export const industryPackAssetNames = Object.freeze({ ...ASSETS });
