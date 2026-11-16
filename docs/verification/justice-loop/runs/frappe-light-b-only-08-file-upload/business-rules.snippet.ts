// ── 文件上传与摄入系统的规则 ─────────────────────────────────────────────────
//
// 契约表达不了的三件事在这里：把上传的字节真正写到 data/uploads/（重名加数字后缀）、
// 对保存的文件跑摄入（切块进语义内存 = IngestChunk 行）、按路径摄入时到磁盘上找文件。
// 存储值的形状来自 upload-values.ts：`data:<mime>;name=<urlencoded>;sha256=<hex>;base64,<…>`。
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { domainDatabase } from './database';

type Row = { id: string } & Record<string, unknown>;
const UPLOAD_DIR = path.resolve(process.cwd(), 'data', 'uploads');
// 「确认 data/uploads 目录在启动时创建」—— 模块加载即建目录。
try { mkdirSync(UPLOAD_DIR, { recursive: true }); } catch { /* 只读文件系统时由写入处报错 */ }

const rowsOf = (entity: string): Row[] => (domainDatabase
  .prepare('SELECT id, data FROM manus_records WHERE entity = ?')
  .all(entity) as { id: string; data: string }[])
  .map(row => ({ ...(JSON.parse(row.data) as Record<string, unknown>), id: row.id }));
const insertRow = domainDatabase.prepare(
  'INSERT INTO manus_records (entity, id, owner_id, tenant_id, version, data, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?, ?)',
);
function addRow(entity: string, data: Record<string, unknown>, actor: DomainActor): string {
  const id = randomUUID();
  const now = Date.now();
  insertRow.run(entity, id, actor.id, actor.tenantId ?? null, JSON.stringify(data), now, now);
  return id;
}
const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

type Parsed = { bytes: Buffer; mime: string; name: string };
function parseUpload(value: unknown): Parsed | null {
  if (typeof value !== 'string') return null;
  const marker = ';base64,';
  const cut = value.indexOf(marker);
  if (!value.startsWith('data:') || cut < 0) return null;
  const [mime = '', ...params] = value.slice(5, cut).split(';');
  const values = Object.fromEntries(params.map(item => {
    const at = item.indexOf('=');
    return at < 0 ? [item, ''] : [item.slice(0, at), item.slice(at + 1)];
  }));
  let name = '';
  try { name = decodeURIComponent(values.name ?? ''); } catch { name = ''; }
  return { bytes: Buffer.from(value.slice(cut + marker.length), 'base64'), mime: mime.toLowerCase(), name };
}

const TEXT_LIKE = /^(text\/|application\/(json|xml|x-yaml|yaml|javascript|typescript|x-python|sql|csv))/u;
const isTextLike = (mime: string, name: string): boolean =>
  TEXT_LIKE.test(mime) || /\.(txt|md|markdown|csv|json|xml|yaml|yml|py|js|ts|tsx|html|css|log|sql|ini|toml|cfg)$/iu.test(name);

/** 与现有路径摄入同一套切块逻辑：约 800 字一块，按段落断开；二进制只登记一块摘要。 */
function chunkText(content: string, limit = 800): string[] {
  const chunks: string[] = [];
  let current = '';
  for (const paragraph of content.split(/\r?\n\s*\r?\n/u)) {
    const piece = paragraph.trim();
    if (!piece) continue;
    if (current && current.length + piece.length + 1 > limit) { chunks.push(current); current = ''; }
    if (piece.length > limit) {
      for (let at = 0; at < piece.length; at += limit) chunks.push(piece.slice(at, at + limit));
      continue;
    }
    current = current ? `${current}\n${piece}` : piece;
  }
  if (current) chunks.push(current);
  return chunks;
}
const tokenEstimate = (piece: string): number => Math.max(1, Math.ceil(piece.length / 2));

function safeLeaf(name: string): string {
  const leaf = name.split(/[\\/]/u).at(-1) ?? '';
  return leaf.replace(/[\x00-\x1f]/gu, '').trim() || 'upload.bin';
}
/** data/uploads/<原始文件名>；已存在则加数字后缀（磁盘与已登记记录都算已存在）。 */
function uniqueStoredPath(leaf: string): string {
  const taken = new Set(rowsOf('UploadedFile').map(row => text(row.storedPath)));
  const dot = leaf.lastIndexOf('.');
  const base = dot > 0 ? leaf.slice(0, dot) : leaf;
  const ext = dot > 0 ? leaf.slice(dot) : '';
  let candidate = `data/uploads/${leaf}`;
  for (let n = 1; taken.has(candidate) || existsSync(path.join(UPLOAD_DIR, path.basename(candidate))); n += 1) {
    candidate = `data/uploads/${base}-${n}${ext}`;
  }
  return candidate;
}
function ingest(bytes: Buffer, mime: string, name: string): { chunks: string[]; note: string } {
  if (!isTextLike(mime, name)) {
    return { chunks: [`[二进制文件] ${name}，${mime || '未知类型'}，${bytes.length} 字节，已登记到语义内存。`], note: '二进制文件按元数据登记为 1 块' };
  }
  const chunks = chunkText(bytes.toString('utf8'));
  return { chunks: chunks.length ? chunks : [`[空文件] ${name}`], note: `文本切成 ${chunks.length || 1} 块` };
}
function storeChunks(fileId: string | null, sourcePath: string, chunks: string[], actor: DomainActor): void {
  const stem = path.basename(sourcePath);
  chunks.forEach((piece, index) => addRow('IngestChunk', {
    chunkKey: `${stem}#${index + 1}`,
    file: fileId,
    sourcePath,
    chunkIndex: index + 1,
    text: piece,
    tokenCount: tokenEstimate(piece),
    memoryKey: `mem:${stem}:${index + 1}`,
  }, actor));
}

const pendingIngest = new Map<string, string[]>();

export const businessRules: BusinessRules = {
  beforeCreate(input, context) {
    if (context.entity === 'UploadedFile') {
      const parsed = parseUpload(input.content);
      if (!parsed) throw new DomainRepositoryError('BAD_REQUEST', '上传失败：没有收到文件内容（需要浏览器通过 FormData 发送文件字节，不是文件名）。');
      // 「使用原始文件名保存」:文件自己带的名字优先,表单里敲的名字只在上传没有名字时用。
      const leaf = safeLeaf(parsed.name || text(input.fileName));
      // 文件夹上传时 name= 带相对路径(webkitRelativePath):目录部分记为 folderPath。
      const relativeDir = parsed.name.includes("/") ? parsed.name.split("/").slice(0, -1).join("/") : "";
      const storedPath = uniqueStoredPath(leaf);
      try {
        writeFileSync(path.join(UPLOAD_DIR, path.basename(storedPath)), parsed.bytes);
      } catch (error) {
        throw new DomainRepositoryError('INTERNAL_SERVER_ERROR', `保存到 ${storedPath} 失败：${error instanceof Error ? error.message : String(error)}`);
      }
      const { chunks, note } = ingest(parsed.bytes, parsed.mime, leaf);
      pendingIngest.set(storedPath, chunks);
      return {
        ...input,
        fileName: leaf,
        folderPath: text(input.folderPath) || relativeDir || null,
        storedPath,
        sizeBytes: parsed.bytes.length,
        mimeType: parsed.mime || 'application/octet-stream',
        source: text(input.source) || '网页上传',
        status: '已摄入',
        ingestMessage: `已保存到 ${storedPath}（${parsed.bytes.length} 字节）；ingest_file(user_initiated=True)：${note}，已写入语义内存。`,
      };
    }
    if (context.entity === 'PathIngestRequest') {
      const requested = text(input.path);
      if (!requested) throw new DomainRepositoryError('BAD_REQUEST', '路径摄入失败：path 不能为空。');
      const leaf = path.basename(requested);
      const onDisk = path.join(UPLOAD_DIR, leaf);
      const registered = rowsOf('UploadedFile').find(row => text(row.storedPath) === requested || text(row.storedPath) === `data/uploads/${leaf}`);
      const userInitiated = input.userInitiated === true;
      if (!existsSync(onDisk) && !registered) {
        return { ...input, status: '失败', storedPath: null, chunkCount: 0,
          message: `404：找不到文件 ${requested}（data/uploads/ 下没有 ${leaf}）。请先通过网页上传或检查路径。` };
      }
      const bytes = existsSync(onDisk) ? readFileSync(onDisk) : Buffer.from(text(registered?.ingestMessage), 'utf8');
      const storedPath = registered ? text(registered.storedPath) : `data/uploads/${leaf}`;
      const { chunks, note } = ingest(bytes, existsSync(onDisk) ? '' : text(registered?.mimeType), leaf);
      pendingIngest.set(`path:${storedPath}:${context.actor.id}`, chunks);
      return { ...input, status: '已摄入', storedPath, chunkCount: chunks.length,
        requestedBy: text(input.requestedBy) || 'agent 工具',
        message: `200：已摄入 ${storedPath}（${existsSync(onDisk) ? statSync(onDisk).size : bytes.length} 字节）；ingest_file(user_initiated=${userInitiated ? 'True' : 'False'})：${note}。` };
    }
    return undefined;
  },
  afterCreate(record, context) {
    if (context.entity === 'UploadedFile') {
      const storedPath = text(record.storedPath);
      const chunks = pendingIngest.get(storedPath);
      if (!chunks) return;
      pendingIngest.delete(storedPath);
      storeChunks(record.id, storedPath, chunks, context.actor);
    }
    if (context.entity === 'PathIngestRequest' && text(record.status) === '已摄入') {
      const storedPath = text(record.storedPath);
      const key = `path:${storedPath}:${context.actor.id}`;
      const chunks = pendingIngest.get(key);
      if (!chunks) return;
      pendingIngest.delete(key);
      const owner = rowsOf('UploadedFile').find(row => text(row.storedPath) === storedPath);
      storeChunks(owner?.id ?? null, storedPath, chunks, context.actor);
    }
  },
};
