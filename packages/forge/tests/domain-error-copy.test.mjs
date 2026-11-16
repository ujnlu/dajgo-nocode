import test from 'node:test';
import assert from 'node:assert/strict';
import {domainErrorCopy} from '../templates/web-db-user/client/src/business/domain-error-copy.ts';
test('Arabic errors identify the localized missing field and recovery action',()=>{
 assert.equal(domainErrorCopy(new Error('Incident.location is required'),'ar-SA',{location:'الموقع'}),'أكمل الحقل المطلوب: الموقع');
 assert.match(domainErrorCopy(new Error('Record version conflict'),'ar-SA'),/حدّث الصفحة/);
 assert.equal(domainErrorCopy(new Error('Role is not allowed to read Incident'),'ar-SA').includes('Incident'),false);
});
test('English errors stay explanatory and custom business text is preserved',()=>{assert.match(domainErrorCopy(new Error('Record version conflict'),'en-US'),/Refresh/);assert.equal(domainErrorCopy(new Error('البلاغ يحتاج إلى موافقة'),'ar-SA'),'البلاغ يحتاج إلى موافقة');});
