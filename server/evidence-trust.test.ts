import test from 'node:test';
import assert from 'node:assert/strict';
import { CoreDatabase, ProjectRepository } from './core-database.js';
import { PlanningRepository } from './planning-repository.js';
import { EvidenceRegistryRepository, evidenceVersionIntegrity } from './evidence-registry.js';
import { EvidenceRegistryService, type ProjectContext } from './planning-application.js';
import { AcceptanceEngineRepository } from './acceptance-engine.js';

test('only scoped human attestations or provider verification can support acceptance', () => {
  const db = new CoreDatabase(':memory:');
  try {
    const projects = new ProjectRepository(db);
    const project = projects.create('Trust fixture', 'trust-fixture');
    const planning = new PlanningRepository(db);
    const goal = planning.createGoal({projectId: project.id, kind: 'capability', version: {
      title:'Goal', description:'Fixture', acceptance:{schema_version:1,criteria:[{id:'AC',text:'Criterion'}]},
      assumptions:{schema_version:1},entryCriteria:{schema_version:1},exitCriteria:{schema_version:1},plannedWindow:{schema_version:1}
    }});
    const repo = new EvidenceRegistryRepository(db);
    const service = new EvidenceRegistryService(projects, planning, {assertAllowed() {}}, repo);
    const human: ProjectContext = {projectId:project.id, principalId:'reviewer', principalKind:'human_user'};
    const agent: ProjectContext = {...human, principalId:'agent', principalKind:'agent'};
    const input = {claim:'Report covers the criterion', sources:[{sourceKind:'test_report' as const,sourceRef:'report',sourceVersion:'v1'}],
      subjects:[{subjectType:'goal_version' as const,subjectId:goal.id,subjectVersion:'1',relation:'supports'}]};
    const evidence = service.create(agent, input);
    const confirm = {expectedVersion:1,contentHash:evidence.current.contentHash,goalId:goal.id,goalVersion:1,basis:'Read report v1 for this Goal',confirm:true};
    assert.equal(evidence.current.verificationStatus, 'unverified');
    assert.throws(() => service.verify(agent,evidence.id,1,'verified','caller assertion','claimed','2026-12-01T00:00:00Z'), /trusted verifier/);
    assert.throws(() => service.attest(agent,evidence.id,confirm), /human confirmation/);
    assert.throws(() => service.attest(human,evidence.id,{...confirm,confirm:false}), /human confirmation/);
    assert.throws(() => service.attest(human,evidence.id,{...confirm,contentHash:'0'.repeat(64)}), /stale/);
    assert.throws(() => service.attest(human,evidence.id,{...confirm,goalId:'other'}), /exact Goal Version/);
    for (const sourceKind of ['other','provider'] as const) {
      const unknown = service.create(agent,{...input,sources:[{sourceKind,sourceRef:'claimed',sourceVersion:'v1'}]});
      assert.throws(() => service.attest(human,unknown.id,{...confirm,contentHash:unknown.current.contentHash}), /versioned known sources/);
    }
    assert.throws(() => service.attest({...human,principalId:'agent'},evidence.id,confirm), /creator cannot attest/);
    const modified = service.create(agent,input);
    db.transaction(sql => sql.prepare("INSERT INTO planning_evidence_subjects (project_id,evidence_id,evidence_version_no,subject_type,subject_id,relation) VALUES (?,?,1,'task','extra','supports')")
      .run(project.id,modified.id));
    assert.throws(() => service.attest(human,modified.id,{...confirm,contentHash:modified.current.contentHash}), /Planning input is invalid/);
    const verified = service.attest(human,evidence.id,confirm);
    assert.equal(verified.current.verificationStatus,'verified');
    assert.ok(evidenceVersionIntegrity(verified.current));
    assert.throws(() => service.attest(human,evidence.id,confirm), /stale/);
    assert.throws(() => service.attest(human,evidence.id,{...confirm,expectedVersion:2,contentHash:verified.current.contentHash}), /conflicts/);
    assert.throws(() => db.transaction(sql => sql.prepare(`INSERT INTO planning_evidence_subjects
      (project_id,evidence_id,evidence_version_no,subject_type,subject_id,relation) VALUES (?,?,2,'task','fake','supports')`)
      .run(project.id,evidence.id)), /immutable/);
    assert.throws(() => db.transaction(sql => sql.prepare(`INSERT INTO planning_evidence_attestations
      (project_id,evidence_id,version_no,content_hash,kind,verifier_id,verified_at,scope,basis)
      SELECT project_id,evidence_id,version_no,content_hash,'human',verifier_id,created_at,'scope','claim'
      FROM planning_evidence_versions WHERE evidence_id=? AND version_no=2`).run(evidence.id)), /Trusted Evidence verifier required/);
    assert.throws(() => db.transaction(sql => sql.prepare('UPDATE planning_evidence_attestations SET basis=? WHERE evidence_id=?')
      .run('changed',evidence.id)), /immutable/);
    const acceptance = new AcceptanceEngineRepository(db);
    const snapshot = acceptance.ensureCriteriaSnapshot(project.id,goal.id,1,{actor:{type:'principal',id:'reviewer'},correlationId:'fixture'});
    const event = {actor:{type:'principal' as const,id:'reviewer'},correlationId:'fixture'};
    const evaluate = (id: string, versionNo: number, key: string, outcome: 'satisfied'|'not_satisfied'|'unknown' = 'satisfied') =>
      acceptance.createEvaluation(project.id,{goalId:goal.id,goalVersionNo:1,criteriaSnapshotId:snapshot.id,
        idempotencyKey:key,method:'review',summary:'Fixture',evaluatedAt:'2026-12-01T00:00:00Z',
        results:[{criterionId:'AC',outcome,rationale:'Review result',evidence:[{evidenceId:id,versionNo}]}]},event);
    assert.equal(evaluate(evidence.id,1,'unverified').outcome,'inconclusive');
    assert.equal(evaluate('missing',1,'missing').outcome,'inconclusive');
    assert.equal(evaluate(evidence.id,2,'pass').outcome,'satisfied');
    assert.equal(evaluate(evidence.id,2,'fail','not_satisfied').outcome,'not_satisfied');
    const past = evaluate(evidence.id,2,'snapshot');
    service.verify(human,evidence.id,2,'disputed','review','Report challenged','2026-12-01T00:01:00Z');
    assert.equal(evaluate(evidence.id,2,'expired').outcome,'inconclusive');
    assert.deepEqual(acceptance.getEvaluation(project.id,past.id),past);
    assert.throws(() => acceptance.createAcceptanceDecision(project.id,{goalId:goal.id,goalVersionNo:1,evaluationId:past.id,
      idempotencyKey:'stale',expectedDecisionVersion:0,outcome:'accepted',reason:'Attempt',decidedAt:'2026-12-01T00:02:00Z'},event), /changed/);

    // Simulate a pre-migration verified row without a trusted attestation.
    const legacy = service.create(agent,input);
    db.transaction(sql => {
      sql.prepare(`INSERT INTO planning_evidence_versions
        (id,project_id,evidence_id,version_no,claim,verification_status,produced_at,observed_at,verifier_id,
         verification_method,verification_result,content_hash,created_at)
        SELECT 'legacy-version',project_id,evidence_id,2,claim,'verified',produced_at,observed_at,'caller',
          'assertion','claimed',content_hash,created_at FROM planning_evidence_versions WHERE evidence_id=? AND version_no=1`).run(legacy.id);
      sql.prepare(`INSERT INTO planning_evidence_subjects
        (project_id,evidence_id,evidence_version_no,subject_type,subject_id,subject_version,relation)
        SELECT project_id,evidence_id,2,subject_type,subject_id,subject_version,relation FROM planning_evidence_subjects
        WHERE evidence_id=? AND evidence_version_no=1`).run(legacy.id);
      sql.prepare('UPDATE planning_evidence SET aggregate_version=2,current_version_no=2 WHERE id=?').run(legacy.id);
    });
    assert.equal(evaluate(legacy.id,2,'legacy').outcome,'inconclusive');
  } finally { db.close(); }
});
