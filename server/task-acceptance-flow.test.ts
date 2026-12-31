import test from 'node:test';
import assert from 'node:assert/strict';
import { CoreDatabase, ProjectRepository } from './core-database.js';
import { PlanningRepository } from './planning-repository.js';
import { EvidenceRegistryRepository } from './evidence-registry.js';
import { AcceptanceEngineRepository } from './acceptance-engine.js';
import { TaskService, EvidenceRegistryService, AcceptanceEngineService } from './planning-application.js';

test('task completion requires current accepted decision and exact task criterion evidence',()=>{
  const db=new CoreDatabase(':memory:');
  try {
    const projects=new ProjectRepository(db);const project=projects.create('Delivery','delivery');
    const planning=new PlanningRepository(db);
    const event={actor:{type:'principal' as const,id:'reviewer'},correlationId:'delivery'};
    const context={projectId:project.id,principalId:'reviewer',principalKind:'human_user' as const};
    const auth={assertAllowed(){}};
    const goal=planning.createGoal({projectId:project.id,kind:'capability',version:{title:'Goal',description:'Deliver',
      acceptance:{schema_version:1,criteria:[{id:'G',text:'Goal check'}]},assumptions:{schema_version:1},
      entryCriteria:{schema_version:1},exitCriteria:{schema_version:1},plannedWindow:{schema_version:1}}});
    const req=planning.createRequirementReference(project.id,'fixture','REQ',{schema_version:1},event);
    planning.linkGoalRequirement(goal.id,req.id,'supports',event);
    const tasks=new TaskService(projects,planning,auth);
    let task=tasks.create(context,{title:'Task',description:'Work',workType:'engineering',priority:'normal',
      scope:{schema_version:1},definitionOfDone:{schema_version:1},acceptanceCriteria:{schema_version:1,criteria:[{id:'T',text:'Task check'}]},
      goalLinks:[{goalId:goal.id,relation:'supports'}],requirementLinks:[{requirementReferenceId:req.id,relation:'implements'}]});
    for(const status of ['approved','ready','queued','in_progress','reviewing'] as const) task=tasks.changeStatus(context,task.id,task.aggregateVersion,status,'Reviewed transition');
    const evidence=new EvidenceRegistryRepository(db);
    const registry=new EvidenceRegistryService(projects,planning,auth,evidence);
    const record=evidence.createEvidence(project.id,{claim:'Task and Goal checks passed',
      sources:[{sourceKind:'test_report',sourceRef:'report',sourceVersion:'1'}],
      subjects:[{subjectType:'goal_version',subjectId:goal.id,subjectVersion:'1',relation:'supports'},
        {subjectType:'task',subjectId:task.id,subjectVersion:task.currentVersionId,relation:'supports'}]},
      {...event,actor:{type:'principal',id:'producer'}});
    const verified=registry.attest(context,record.id,{expectedVersion:1,contentHash:record.current.contentHash,
      goalId:goal.id,goalVersion:1,basis:'Reviewed report for task and goal',confirm:true});
    const acceptance=new AcceptanceEngineRepository(db);
    const service=new AcceptanceEngineService(projects,planning,auth,acceptance);
    const snapshot=service.ensureSnapshot(context,goal.id,1);
    const evaluation=service.evaluate(context,{goalId:goal.id,goalVersionNo:1,criteriaSnapshotId:snapshot.id,
      idempotencyKey:'eval',method:'review',summary:'Verified',evaluatedAt:'2026-12-01T00:00:00Z',
      results:[{criterionId:'G',outcome:'satisfied',rationale:'Reviewed',evidence:[{evidenceId:record.id,versionNo:2}]}]});
    const decision=service.decide(context,{goalId:goal.id,goalVersionNo:1,evaluationId:evaluation.id,idempotencyKey:'decision',
      expectedDecisionVersion:0,outcome:'accepted',reason:'Reviewed',decidedAt:'2026-12-01T00:01:00Z'})!;
    assert.throws(()=>tasks.complete(context,task.id,task.aggregateVersion,decision.id,[],'Missing mapping'));
    const done=tasks.complete(context,task.id,task.aggregateVersion,decision.id,
      [{criterionId:'T',evidenceId:record.id,versionNo:verified.currentVersionNo}],'Task criteria reviewed');
    assert.equal(done.status,'completed');
    assert.throws(()=>tasks.complete(context,task.id,task.aggregateVersion,decision.id,
      [{criterionId:'T',evidenceId:record.id,versionNo:2}],'Stale retry'));
  } finally {db.close();}
});
