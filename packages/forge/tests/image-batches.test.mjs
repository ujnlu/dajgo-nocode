import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { register } from 'node:module';
import test from 'node:test';
import { compileDomainPlan } from '../../shared/scripts/domain-plan.mjs';
import { projectContract } from '../scripts/open-shell.mjs';
let repository;
const actor = {id:'photographer',role:'member'};
const dataUrl = bytes => `data:image/png;name=photo.png;sha256=${createHash('sha256').update(bytes).digest('hex')};base64,${bytes.toString('base64')}`;
const image = dataUrl(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64'));
test.before(async () => {
  process.env.VITEST='1';
  register('./adapter-resolver.mjs',import.meta.url);
  const {domainPlan}=await import('../../shared/ProviderAdapters/local-sqlite/server/manus-domain/plan.ts');
  domainPlan.entities.find(entity=>entity.name==='Task').fields.find(field=>field.name==='photo').batchUpload=true;
  ({domainRepository:repository}=await import('../../shared/ProviderAdapters/local-sqlite/server/manus-domain/repository.ts'));
});
test('batch images remain separate gallery records and a bad image rolls back the whole batch', () => {
  const rows=repository.createImageBatch('Task',{title:'Photos',status:'pending',photo:[image,image]},actor);
  assert.equal(rows.length,2); assert.notEqual(rows[0].id,rows[1].id);
  // 附件的值现在是 `/api/files/<id>`(`file-storage.ts` 在写入点把字节挪进存储);批量里每一张
  // 各自一行文件记录,所以两条记录拿到的是两个不同的定位符而不是同一串 data URL。
  const located = String(repository.get('Task',rows[1].id,actor).photo);
  assert.match(located,/^\/api\/files\/[a-f0-9]{32}$/u);
  assert.notEqual(String(repository.get('Task',rows[0].id,actor).photo),'');
  const before=repository.list('Task',actor).length;
  assert.throws(()=>repository.createImageBatch('Task',{title:'Bad batch',status:'pending',photo:[image,dataUrl(Buffer.from('not an image'))]},actor));
  assert.equal(repository.list('Task',actor).length,before);
  assert.throws(()=>repository.createImageBatch('Task',{title:'Too many',photo:Array(9).fill(image)},actor));
  assert.throws(()=>repository.createImageBatch('Task',{title:'Denied',photo:[image]}, {id:'outsider',role:'unknown'}));
});
test('batch upload is declared consistently for the image field', () => {
  const contract={app:{entities:[{name:'Photo',fields:[{name:'image',type:'image',batchUpload:true}]}],roles:{defaultRole:'admin',roles:{admin:{access:'*'}}}}};
  assert.equal(compileDomainPlan(contract).entities[0].fields[0].batchUpload,true);
  assert.equal(projectContract(contract).entities[0].fields[0].batchUpload,true);
});
