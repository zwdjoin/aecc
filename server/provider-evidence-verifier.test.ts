import { CoreDatabase, ProjectRepository } from './core-database.js';
import { EvidenceRegistryRepository } from './evidence-registry.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { verifyProviderEvidence } from './provider-evidence-verifier.js';
import type { CoreBootstrap } from './core-bootstrap.js';

test('provider verification checks original streams and refuses modified or unrelated evidence', async () => {
  const dir = await mkdtemp(join(tmpdir(),'aecc-provider-evidence-'));
  const old = process.env.AECC_DATA_DIR;
  process.env.AECC_DATA_DIR = dir;
  try {
    const directory = join(dir,'provider-artifacts'); await mkdir(directory,{mode:0o700});
    const runId = '11111111-1111-1111-1111-111111111111', attemptId = '22222222-2222-2222-2222-222222222222';
    const output = Buffer.from('{"type":"thread.started","thread_id":"session"}\n{"type":"turn.started"}\n{"type":"turn.completed"}\n');
    const metadata = async (stream: string, bytes: Buffer) => {
      const name = attemptId + '.' + stream;
      await writeFile(join(directory,name),bytes,{mode:0o600});
      const sha256 = createHash('sha256').update(bytes).digest('hex');
      return {name, bytes:bytes.length, storedBytes:bytes.length, truncated:false,sha256,storedSha256:sha256};
    };
    const artifacts = {stdout:await metadata('stdout',output),stderr:await metadata('stderr',Buffer.alloc(0))};
    const source = {sourceKind:'provider',sourceRef:`aecc:run:${runId}:attempt:${attemptId}`,sourceVersion:'4'};
    const db = new CoreDatabase(join(dir, 'fixture.sqlite'));
    const project = new ProjectRepository(db).create('Fixture', 'project');
    const repo = new EvidenceRegistryRepository(db);
    const evidence = repo.createEvidence(project.id, {claim:'Codex execution recorded with Attempt status succeeded; this record does not attest tests or acceptance.',
      sources:[source as any], subjects:[{subjectType:'task',subjectId:'task',relation:'execution'}]},
      {actor:{type:'principal',id:'fixture'},correlationId:'fixture'});
    let attemptVersion = 4;
    const core = {planningApi:{evidence:{getEvidence:()=>evidence},executionRuns:{
      getRun:()=>({id:runId,taskId:'task'}),getAttempt:()=>({id:attemptId,status:'succeeded',aggregateVersion:attemptVersion,
        result:{exitCode:0,event:'turn.completed',sessionId:'session',artifacts}})}}} as unknown as CoreBootstrap;
    assert.equal((await verifyProviderEvidence(core,'project','evidence')).method,'aecc-provider-stream-sha256-v1');
    attemptVersion = 3;
    await assert.rejects(verifyProviderEvidence(core,'project','evidence'),/does not match/);
    attemptVersion = 4;
    await writeFile(join(directory,artifacts.stdout.name),Buffer.alloc(output.length,65));
    await assert.rejects(verifyProviderEvidence(core,'project','evidence'),/integrity/);
    db.close();
  } finally {
    if (old === undefined) delete process.env.AECC_DATA_DIR; else process.env.AECC_DATA_DIR = old;
    await rm(dir,{recursive:true,force:true});
  }
});
