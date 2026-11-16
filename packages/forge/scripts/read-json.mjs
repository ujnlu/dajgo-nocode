// Read a JSON file, or `null` if it is missing or malformed.
//
// Five scripts had grown a byte-identical private copy of this. The hazard is not the
// fifteen lines -- it is that the contract is *`null` on failure*, and every caller is
// written around that. One copy that threw instead, or that let a parse error through,
// would turn a "the pack does not carry this yet" branch into a stack trace at a stage
// whose whole job is answering with a coded blocker.
import { readFile } from 'node:fs/promises';

export async function readJson(target) {
  return readFile(target, 'utf8').then(text => JSON.parse(text)).catch(() => null);
}
