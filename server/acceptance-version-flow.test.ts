import test from 'node:test';
import assert from 'node:assert/strict';
import { CoreDatabase, ProjectRepository } from './core-database.js';
import { PlanningRepository, type GoalVersionInput } from './planning-repository.js';
import { EvidenceRegistryRepository } from './evidence-registry.js';
import { AcceptanceEngineRepository } from './acceptance-engine.js';
import { AcceptanceEngineService, EvidenceRegistryService } from './planning-application.js';
import { attestFixture } from './evidence-test-helpers.js';

test('versioned acceptance keeps historical decisions and requires current scoped support', () => {
  const db=new CoreDatabase(':memory:');
  try {
    const projects=new ProjectRepository(db);
    const project=projects.create('Version flow','version-flow');
    const planning=new PlanningRepository(db);
    const version: GoalVersionInput ={title:'Goal A',description:'Version A',acceptance:{schema_version:1,criteria:[{id:'AC',text:'Check A'}]},
      assumptions:{schema_version:1},entryCriteria:{schema_version:1},exitCriteria:{schema_version:1},plannedWindow:{schema_version:1}};
    const goal=planning.createGoal({projectId:project.id,kind:'capability',version});
    const event={actor:{type:'principal' as const,id:'reviewer'},correlationId:'version-flow'};
    const context={projectId:project.id,principalId:'reviewer',principalKind:'human_user' as const};
    const evidence=new EvidenceRegistryRepository(db);
    const acceptance=new AcceptanceEngineRepository(db);
    const service=new AcceptanceEngineService(projects,planning,{assertAllowed(){}},acceptance);
    const registry=new EvidenceRegistryService(projects,planning,{assertAllowed(){}},evidence);
    const a=evidence.createEvidence(project.id,{claim:'A result',sources:[{sourceKind:'test_report',sourceRef:'report-A',sourceVersion:'1'}],
      subjects:[{subjectType:'goal_version',subjectId:goal.id,subjectVersion:'1',relation:'supports'}]},event);
    attestFixture(evidence,project.id,a.id,event,`goal:${goal.id}:version:1`);
    const snapA=acceptance.ensureCriteriaSnapshot(project.id,goal.id,1,event);
    const evaluate=(goalVersionNo:number,criteriaSnapshotId:string,key:string,evidenceId:string,versionNo:number)=>
      service.evaluate(context,{goalId:goal.id,goalVersionNo,criteriaSnapshotId,idempotencyKey:key,method:'review',
        summary:'Version review',evaluatedAt:'2026-12-01T00:00:00Z',
        results:[{criterionId:'AC',outcome:'satisfied',rationale:'Checked',evidence:[{evidenceId,versionNo}]}]});
    const evalA=evaluate(1,snapA.id,'eval-A',a.id,2);
    assert.equal(evalA.outcome,'satisfied');
    const decisionA=service.decide(context,{goalId:goal.id,goalVersionNo:1,evaluationId:evalA.id,
      idempotencyKey:'decision-A',expectedDecisionVersion:0,outcome:'accepted',reason:'Reviewed',decidedAt:'2026-12-01T00:01:00Z'});
    assert.equal(decisionA?.outcome,'accepted');
    assert.ok(planning.reviseGoal(goal.id,1,{...version,title:'Goal B',description:'Version B',
      acceptance:{schema_version:1,criteria:[{id:'AC',text:'Check B'}]}},event));
    const snapB=acceptance.ensureCriteriaSnapshot(project.id,goal.id,2,event);
    assert.throws(()=>evaluate(2,snapA.id,'wrong-snapshot',a.id,2),/not found/i);
    const mismatch=evaluate(2,snapB.id,'wrong-evidence',a.id,2);
    assert.equal(mismatch.outcome,'inconclusive');
    assert.throws(()=>service.decide(context,{goalId:goal.id,goalVersionNo:2,evaluationId:mismatch.id,
      idempotencyKey:'bad-decision',expectedDecisionVersion:0,outcome:'accepted',reason:'Attempt',decidedAt:'2026-12-01T00:02:00Z'}));
    assert.throws(()=>service.decide(context,{goalId:goal.id,goalVersionNo:2,evaluationId:evalA.id,
      idempotencyKey:'wrong-evaluation',expectedDecisionVersion:0,outcome:'accepted',reason:'Attempt',decidedAt:'2026-12-01T00:02:00Z'}));
    assert.throws(()=>registry.attest(context,a.id,{expectedVersion:2,contentHash:evidence.getEvidence(project.id,a.id)!.current.contentHash,
      goalId:goal.id,goalVersion:2,basis:'Wrong scope',confirm:true}));
    const b=evidence.createEvidence(project.id,{claim:'B result',sources:[{sourceKind:'test_report',sourceRef:'report-B',sourceVersion:'1'}],
      subjects:[{subjectType:'goal_version',subjectId:goal.id,subjectVersion:'2',relation:'supports'}]},event);
    attestFixture(evidence,project.id,b.id,event,`goal:${goal.id}:version:2`);
    assert.equal(evaluate(1,snapA.id,'wrong-B',b.id,2).outcome,'inconclusive');
    const otherRequirement=planning.createRequirementReference(project.id,'fixture','other-requirement',{schema_version:1},event);
    const requirementEvidence=evidence.createEvidence(project.id,{claim:'Other requirement result',
      sources:[{sourceKind:'test_report',sourceRef:'other-report',sourceVersion:'1'}],
      subjects:[{subjectType:'requirement_reference',subjectId:otherRequirement.id,relation:'supports'}]},event);
    attestFixture(evidence,project.id,requirementEvidence.id,event,`goal:${goal.id}:version:2`);
    assert.equal(evaluate(2,snapB.id,'other-requirement',requirementEvidence.id,2).outcome,'inconclusive');
    const evalB=evaluate(2,snapB.id,'eval-B',b.id,2);
    assert.equal(evalB.outcome,'satisfied');
    assert.equal(service.decide(context,{goalId:goal.id,goalVersionNo:2,evaluationId:evalB.id,idempotencyKey:'decision-B',
      expectedDecisionVersion:0,outcome:'accepted',reason:'Reviewed B',decidedAt:'2026-12-01T00:03:00Z'})?.outcome,'accepted');
    assert.deepEqual(acceptance.getEvaluation(project.id,evalA.id),evalA);
    assert.equal(acceptance.getCurrentAcceptanceDecision(project.id,goal.id,1)?.current.id,decisionA?.id);
  } finally {db.close();}
});
