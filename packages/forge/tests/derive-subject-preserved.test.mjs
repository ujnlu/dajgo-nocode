import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { deriveDomain } from '../scripts/derive-domain.mjs';
test('authored subject metadata survives derive and is not replaced by inference', async () => {
 const root = await mkdtemp(path.join(os.tmpdir(), 'subject-preserved-'));
 const subject = { entity: 'Operator', roleField: 'level', tenantField: 'branch', activeWhen: { field: 'status', values: ['active'] }, protectLastActive: true };
 const result = await deriveDomain(root, {name:'Operations',audience:'tob',locale:'en-US',entities:[{name:'Operator',label:'Operator',primaryField:'name',fields:[{name:'name',label:'Name',type:'text'},{name:'level',label:'Level',type:'text'}]}],roles:{manager:{subject,entities:{Operator:{read:true,create:true,update:true,delete:true}}}}});
 const fs = await import('node:fs/promises');
 const find = async dir => { for (const e of await fs.readdir(dir,{withFileTypes:true})) {const p=path.join(dir,e.name);if(e.isDirectory()){const v=await find(p);if(v)return v;}else if(e.name==='app-definition.json'){const d=JSON.parse(await fs.readFile(p,'utf8'));if(d.app?.roles?.roles?.manager)return d.app.roles.roles.manager;}} };
 const role = await find(root);
 assert.deepEqual(role?.subject, subject, JSON.stringify({result}).slice(0,300));
});
