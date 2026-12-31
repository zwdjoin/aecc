import test from 'node:test';
import assert from 'node:assert/strict';
import { CoreDatabase, ProjectRepository } from './core-database.js';
import { PlanningRepository, type TaskVersionInput } from './planning-repository.js';
import { DomainEventRepository } from './domain-events.js';
import { ExecutionRunRepository } from './execution-runs.js';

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
    assert.equal(byRun.events[0]?.aggregateId,run.id);
    assert.equal(events.listProject(project.id,{taskId:other.id}).total,0);
    assert.equal(events.listProject(foreign.id,{runId:run.id}).total,0);
    assert.equal(events.listProject(project.id,{taskId:task.id,requirementId:req.id,limit:1}).events.length,1);
  } finally {db.close();}
});
