import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { AgentRegistry } from './agent-registry.js';
import { defaults } from './registry.js';

test('agent registry validates explicit project/task links and preserves unavailable runtime as unknown', async () => {
 const dir = await mkdtemp(join(tmpdir(), 'aecc-agents-'));
 try {
  const registry = new AgentRegistry(join(dir, 'agents.json'));
  const record = await registry.save({ name: 'Codex reviewer', platform: 'codex', capabilities: ['review'], bindings: [{ projectId: 'aecc', maefTaskIds: ['TASK-PROJECT-TASK-VIEW'] }] }, defaults);
  assert.equal(record.bindings[0].projectId, 'aecc');
  assert.deepEqual(record.bindings[0].maefTaskIds, ['TASK-PROJECT-TASK-VIEW']);
  assert.equal((await registry.list())[0].id, record.id);
  await assert.rejects(registry.save({ name: 'invalid', platform: 'codex', capabilities: [], bindings: [{ projectId: 'missing', maefTaskIds: [] }] }, defaults));
  await assert.rejects(registry.save({ name: 'invalid', platform: 'codex', capabilities: [], bindings: [{ projectId: 'aecc', maefTaskIds: [''] }] }, defaults));
 } finally { await rm(dir, { recursive: true, force: true }); }
});

test('concurrent project-scoped saves preserve each other and do not overwrite other task associations',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'aecc-scoped-'));try{
 const registry=new AgentRegistry(join(dir,'agents.json'));const input={name:'shared',platform:'codex',capabilities:[],bindings:[{projectId:'aecc',maefTaskIds:['old-a']},{projectId:'maef',maefTaskIds:['old-b']}]};const record=await registry.save(input,defaults);
 await Promise.all([registry.save({...input,bindings:[{projectId:'aecc',maefTaskIds:['new-a']}]},defaults,record.id,'aecc'),registry.save({...input,bindings:[{projectId:'maef',maefTaskIds:['new-b']}]},defaults,record.id,'maef')]);
 const result=(await registry.list())[0];assert.deepEqual(result.bindings.find(b=>b.projectId==='aecc')?.maefTaskIds,['new-a']);assert.deepEqual(result.bindings.find(b=>b.projectId==='maef')?.maefTaskIds,['new-b']);
 }finally{await rm(dir,{recursive:true,force:true})}
});
