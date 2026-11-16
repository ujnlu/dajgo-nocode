import assert from 'node:assert/strict';
import test from 'node:test';
import { projectContract } from '../scripts/open-shell.mjs';

test('explicit public reading options and all-time totals survive compilation', () => {
  const landing = { entity: 'Person', browseView: 'people', ctaLabel: 'Enter', collections: [{ id:'latest', entity:'Person', title:'Latest', sortField:'createdAt', limit:6 }] };
  const result = projectContract({ app: {
    entities:[{name:'Person',primaryFieldRepeats:true,fields:[{name:'name',type:'text'}]}],
    roles:{defaultRole:'visitor',roles:{visitor:{access:'*'}}},
    views:[{id:'home',type:'Dashboard',landing,timeScope:'all'}, {id:'people',entity:'Person',type:'EntityDetail',shareTargets:['whatsapp','facebook','copy']}],
  }});
  assert.deepEqual(result.views[0].landing, landing);
  assert.equal(result.views[0].timeScope, 'all');
  assert.equal(result.entities[0].primaryFieldRepeats, true);
  assert.deepEqual(result.views[1].shareTargets,['whatsapp','facebook','copy']);
});
