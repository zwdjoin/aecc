import test from 'node:test';
import assert from 'node:assert/strict';
import { CoreDatabase, ProjectRepository } from './core-database.js';
import { PlanningRepository, type TaskVersionInput } from './planning-repository.js';
import { DomainEventRepository } from './domain-events.js';
import { ExecutionRunRepository } from './execution-runs.js';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('project activity resolves task, requirement and run scope before pagination',()=>{
  const db=new CoreDatabase(':memory:');
  try {
    const projects=new ProjectRepository(db);
    const project=projects.create('Activity','activity');
    const foreign=projects.create('Foreign','foreign');
    const planning=new PlanningRepository(db);
    const event={actor:{type:'principal' as const,id:'owner'},correlationId:'activity'};
    const req=planning.createRequirementReference(project.id,'fixture','REQ-1',{schema_version:1},event);
    const taskInput:TaskVersionInput={title:'Task',description:'Work',workType:'engineering',priority:'normal',
      scope:{schema_version:1},definitionOfDone:{schema_version:1},acceptanceCriteria:{schema_version:1,criteria:[]},
      requirementLinks:[{requirementReferenceId:req.id,relation:'implements'}]};
    const task=planning.createTask(project.id,taskInput,event);
    const other=planning.createTask(foreign.id,{...taskInput,requirementLinks:[]},event);
    const runs=new ExecutionRunRepository(db);
    const plan=runs.createPlan(project.id,{taskId:task.id,taskVersionId:task.currentVersionId,sourceBaseSha:'a'.repeat(40),
      permissions:{schema_version:1,scopes:[]},budget:{schema_version:1},context:{schema_version:1},idempotencyKey:'plan'},event);
    const run=runs.createRun(project.id,plan.id,'run',event);
    const events=new DomainEventRepository(db);
    const byTask=events.listProject(project.id,{taskId:task.id});
    assert.ok(byTask.events.some(e=>e.aggregateId===task.id));
    assert.ok(byTask.events.some(e=>e.aggregateId===run.id));
    const byReq=events.listProject(project.id,{requirementId:req.id});
    assert.ok(byReq.events.some(e=>e.aggregateId===req.id));
    assert.ok(byReq.events.some(e=>e.aggregateId===run.id));
    const byRun=events.listProject(project.id,{runId:run.id,limit:1});
    assert.equal(byRun.total,2);
    const olderPage=events.listProject(project.id,{runId:run.id,limit:1,offset:1});
    assert.deepEqual(new Set([...byRun.events,...olderPage.events].map(e=>e.aggregateId)),new Set([run.id,plan.id]));
    assert.notEqual(byRun.events[0]?.eventId,olderPage.events[0]?.eventId);
    assert.equal(events.listProject(project.id,{taskId:other.id}).total,0);
    assert.equal(events.listProject(foreign.id,{runId:run.id}).total,0);
    assert.equal(events.listProject(project.id,{taskId:task.id,requirementId:req.id,limit:1}).events.length,1);
  } finally {db.close();}
});

test('recorded planning and execution activity survives reopening without inventing Git commits',()=>{
  const dir=mkdtempSync(join(tmpdir(),'aecc-activity-'));
  const path=join(dir,'core.sqlite');
  let db=new CoreDatabase(path);
  try {
    const project=new ProjectRepository(db).create('Timeline','timeline');
    const planning=new PlanningRepository(db);
    const event={actor:{type:'principal' as const,id:'owner'},correlationId:'timeline'};
    const vision=planning.createVision(project.id,{schema_version:1,statement:'Deliver'},'candidate',null,event);
    assert.equal(planning.reviseVision(vision.id,1,{schema_version:1,statement:'Deliver safely'},null,event),true);
    const goal=planning.createGoal({projectId:project.id,visionId:vision.id,kind:'capability',eventContext:event,
      version:{title:'Goal',description:'Deliver',acceptance:{schema_version:1,criteria:[]},
        assumptions:{schema_version:1},entryCriteria:{schema_version:1},exitCriteria:{schema_version:1},plannedWindow:{schema_version:1}}});
    const req=planning.createRequirementReference(project.id,'fixture','REQ',{schema_version:1},event);
    planning.updateRequirementMetadata(project.id,req.id,1,{schema_version:1,updated:true},event);
    let task=planning.createTask(project.id,{title:'Task',description:'Work',workType:'engineering',priority:'normal',
      scope:{schema_version:1},definitionOfDone:{schema_version:1},acceptanceCriteria:{schema_version:1},
      goalLinks:[{goalId:goal.id,relation:'supports'}],requirementLinks:[{requirementReferenceId:req.id,relation:'implements'}]},event);
    planning.reviseTask(project.id,task.id,1,{title:'Revised',description:'Work',workType:'engineering',priority:'normal',
      scope:{schema_version:1},definitionOfDone:{schema_version:1},acceptanceCriteria:{schema_version:1},
      goalLinks:[{goalId:goal.id,relation:'supports'}],requirementLinks:[{requirementReferenceId:req.id,relation:'implements'}]},event);
    task=planning.getTask(project.id,task.id)!;
    const runs=new ExecutionRunRepository(db);
    const plan=runs.createPlan(project.id,{taskId:task.id,taskVersionId:task.currentVersionId,sourceBaseSha:'a'.repeat(40),
      permissions:{schema_version:1,scopes:[]},budget:{schema_version:1},context:{schema_version:1},idempotencyKey:'plan'},event);
    const run=runs.createRun(project.id,plan.id,'run',event);
    runs.prepareRun(project.id,run.id,1,{baseSha:'a'.repeat(40),context:{schema_version:1}},'prepare',event);
    const attempt=runs.startAttempt(project.id,run.id,2,'start',event);
    runs.observeAttempt(project.id,run.id,attempt.id,1,{status:'failed',failure:{schema_version:1,code:'fixture'}},'failure',event);
    const before=new DomainEventRepository(db).listProject(project.id,{limit:100});
    for(const type of ['VisionCreated','VisionVersionCreated','GoalCreated','RequirementReferenceCreated',
      'RequirementReferenceMetadataUpdated','TaskCreated','TaskVersionCreated','ExecutionPlanCreated','RunCreated',
      'RunPrepared','RunAttemptStarted','RunAttemptStatusChanged']) assert.ok(before.events.some(e=>e.eventType===type),type);
    assert.ok(before.events.every(e=>e.projectId===project.id && e.source==='aecc' && Number.isFinite(Date.parse(e.recordedAt))));
    assert.ok(!before.events.some(e=>e.eventType==='GitCommitted'));
    db.close(); db=new CoreDatabase(path);
    assert.deepEqual(new DomainEventRepository(db).listProject(project.id,{limit:100}),before);
    const runActivity=new DomainEventRepository(db).listProject(project.id,{runId:run.id}).events;
    assert.ok(runActivity.some(e=>e.aggregateId===run.id));
    assert.ok(runActivity.every(e=>e.aggregateId===run.id || e.aggregateId===plan.id));
  } finally {db.close();rmSync(dir,{recursive:true,force:true});}
});
