// `forge scaffold <root>` creates `generated-app` inside the workspace root; every
// command after that accepts either. Same rule, same reason forge.mjs states it:
// nine call sites once grew their own copy of this and the tenth quietly diverged.
import { existsSync } from 'node:fs';
import path from 'node:path';

export function resolveAppRoot(root) {
  const nested = path.join(root, 'generated-app');
  return existsSync(nested) ? nested : root;
}
