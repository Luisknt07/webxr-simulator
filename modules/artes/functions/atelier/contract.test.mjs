import {test} from 'node:test';
import assert from 'node:assert/strict';
import {activity} from './schema.js';
import {activities} from './ui.js';

test('Only declared exercises select a workshop tool',()=>{
  for(const item of activities) assert.equal(activity({id:item.id,tool:'unknown'}),item);
  assert.throws(()=>activity({id:'__proto__'}));
});
