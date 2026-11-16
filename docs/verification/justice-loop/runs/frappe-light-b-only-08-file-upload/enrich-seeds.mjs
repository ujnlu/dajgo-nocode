// 演示种子的派生列(存储路径/大小/类型/摄入结果)由服务端在真实上传时算出,播种器不填 ——
// 于是演示行印着「—」。这里按种子行的文件名补齐,并把对应的演示文件真的写进 data/uploads/,
// 让「按路径摄入」对种子也成立。只动 system-initial-data 播的行。
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
const [dbPath, appRoot] = process.argv.slice(2);
const db = new DatabaseSync(dbPath);
const uploads = path.join(appRoot, 'data', 'uploads'); mkdirSync(uploads, { recursive: true });
const rows = db.prepare("SELECT id, data FROM manus_records WHERE entity = 'UploadedFile' AND owner_id = 'system-initial-data'").all();
const originalNames = new Map(rows.map(r => [r.id, JSON.parse(r.data).fileName]));
const update = db.prepare('UPDATE manus_records SET data = ? WHERE entity = ? AND id = ?');
const samples = [
  ['季度运营报告.md', 'text/markdown', '# 季度运营报告\n\n本季度共处理 128 个上传请求，摄入成功率 97%。\n\n## 亮点\n\n- 文件夹批量上传上线\n- 重名文件自动加后缀\n'],
  ['客户名单.csv', 'text/csv', 'name,phone,city\n张伟,13800000001,北京\n李娜,13800000002,上海\n王强,13800000003,深圳\n'],
  ['产品需求说明.txt', 'text/plain', '文件上传系统需求说明\n\n1. 支持多文件与文件夹上传\n2. 保存到 data/uploads 并摄入语义内存\n3. 返回存储路径\n'],
  ['会议纪要-0905.md', 'text/markdown', '# 会议纪要 2026-09-05\n\n- 确认上传端点保留 /api/ingest\n- 数字后缀策略：-1、-2 递增\n'],
];
let n = 0;
for (const [index, row] of rows.entries()) {
  const data = JSON.parse(row.data);
  const [name, mime, body] = samples[index % samples.length];
  const leaf = index >= samples.length ? name.replace(/(\.[a-z]+)$/u, `-${Math.floor(index / samples.length)}$1`) : name;
  writeFileSync(path.join(uploads, leaf), body);
  Object.assign(data, {
    fileName: leaf, storedPath: `data/uploads/${leaf}`, sizeBytes: Buffer.byteLength(body), mimeType: mime,
    source: data.source || '网页上传', status: data.status === '摄入失败' ? '摄入失败' : '已摄入',
    ingestMessage: data.status === '摄入失败' ? `保存到 data/uploads/${leaf} 成功，但 ingest_file 报错：编码无法识别。` : `已保存到 data/uploads/${leaf}（${Buffer.byteLength(body)} 字节）；ingest_file(user_initiated=True)：文本切成 ${data.chunkCount || 2} 块，已写入语义内存。`,
  });
  update.run(JSON.stringify(data), 'UploadedFile', row.id); n += 1;
}
const chunks = db.prepare("SELECT id, data FROM manus_records WHERE entity = 'IngestChunk' AND owner_id = 'system-initial-data'").all();
const files = db.prepare("SELECT id, data FROM manus_records WHERE entity = 'UploadedFile'").all().map(r => ({ id: r.id, ...JSON.parse(r.data) }));
let c = 0;
for (const row of chunks) {
  const data = JSON.parse(row.data); const owner = files.find(f => f.id === data.file || f.fileName === data.file || originalNames.get(f.id) === data.file);
  if (owner) { data.sourcePath = owner.storedPath; data.chunkKey = `${owner.fileName}#${data.chunkIndex ?? 1}`; data.memoryKey = `mem:${owner.fileName}:${data.chunkIndex ?? 1}`; update.run(JSON.stringify(data), 'IngestChunk', row.id); c += 1; }
}
const requests = db.prepare("SELECT id, data FROM manus_records WHERE entity = 'PathIngestRequest' AND owner_id = 'system-initial-data'").all();
let p = 0;
for (const [index, row] of requests.entries()) {
  const data = JSON.parse(row.data); const owner = files[index % files.length];
  const ok = data.status !== '失败';
  Object.assign(data, { path: ok ? owner.storedPath : `data/uploads/missing-${index}.pdf`, storedPath: ok ? owner.storedPath : null, chunkCount: ok ? (owner.chunkCount || 2) : 0,
    requestedBy: data.requestedBy || 'agent 工具', message: ok ? `200：已摄入 ${owner.storedPath}（${owner.sizeBytes} 字节）；ingest_file(user_initiated=${data.userInitiated ? 'True' : 'False'})。` : `404：找不到文件 data/uploads/missing-${index}.pdf。` });
  update.run(JSON.stringify(data), 'PathIngestRequest', row.id); p += 1;
}
console.log(`enriched files=${n} chunks=${c} requests=${p}`);
