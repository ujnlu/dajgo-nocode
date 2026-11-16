import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';

// Index files ship gzipped to keep the installed Skill small; a plain .jsonl
// alongside (or instead) still wins so local editing keeps working.
export async function readIndexText(root, filename) {
  const plainPath = path.join(root, filename);
  try {
    return await readFile(plainPath, 'utf8');
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
  }
  try {
    return gunzipSync(await readFile(`${plainPath}.gz`)).toString('utf8');
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
    const missing = new Error(`Index not found: ${plainPath}[.gz]`);
    missing.code = 'ENOENT';
    throw missing;
  }
}

export async function readIndexLines(root, filename) {
  const text = await readIndexText(root, filename);
  return text.split(/\r?\n/u).filter(Boolean).map(line => JSON.parse(line));
}
