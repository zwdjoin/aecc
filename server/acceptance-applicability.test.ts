import { spawn } from 'node:child_process';
import { mkdtemp, writeFile, rm, readdir, copyFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import test from 'node:test';
import assert from 'node:assert/strict';
import { CoreDatabase, ProjectRepository } from './core-database.js';
import { PlanningRepository } from './planning-repository.js';
import { AcceptanceEngineRepository } from './acceptance-engine.js';
import { EvidenceRegistryRepository } from './evidence-registry.js';
import { AcceptanceEngineService } from './planning-application.js';
import { attestFixture } from './evidence-test-helpers.js';

test('applicability requires scoped approval, preserves history and is rechecked after revocation', () => {
  const db = new CoreDatabase(':memory:');
  try {
    const projects = new ProjectRepository(db);
    const project = projects.create('Applicability fixture', 'applicability');
    const planning = new PlanningRepository(db);
    const goal = planning.createGoal({projectId:project.id, kind:'capability', version:{
      title:'Goal', description:'Fixture', acceptance:{schema_version:1,criteria:[
        {id:'required',text:'Required check'}, {id:'optional',text:'Optional check',mandatory:false},
        {id:'exception',text:'Special environment check'}]},
      assumptions:{schema_version:1},entryCriteria:{schema_version:1},exitCriteria:{schema_version:1},plannedWindow:{schema_version:1}
    }});
    const repo = new AcceptanceEngineRepository(db);
    const service = new AcceptanceEngineService(projects, planning, {assertAllowed(context, permission) {
      if (context.principalId === 'evaluator' && permission === 'acceptance:decide') throw Error('Permission denied');
    }}, repo);
    const context = {projectId:project.id,principalId:'approver',principalKind:'human_user' as const};
    const event = {actor:{type:'principal' as const,id:'approver'},correlationId:'test'};
    const snapshot = repo.ensureCriteriaSnapshot(project.id,goal.id,1,event);
    const evidence = new EvidenceRegistryRepository(db);
    const record = evidence.createEvidence(project.id,{claim:'Required check passed',
      sources:[{sourceKind:'test_report',sourceRef:'report',sourceVersion:'1'}],
      subjects:[{subjectType:'goal_version',subjectId:goal.id,subjectVersion:'1',relation:'supports'}]},event);
    attestFixture(evidence,project.id,record.id,event,`goal:${goal.id}:version:1`);
    const input = {goalId:goal.id,goalVersionNo:1,criteriaSnapshotId:snapshot.id,idempotencyKey:'approved',
      method:'review',summary:'Scoped review',evaluatedAt:'2026-12-01T00:00:00Z',results:[
        {criterionId:'required',outcome:'satisfied' as const,rationale:'Report checked',evidence:[{evidenceId:record.id,versionNo:2}]},
        {criterionId:'optional',outcome:'not_applicable' as const,rationale:'Optional environment absent',evidence:[]},
        {criterionId:'exception',outcome:'not_applicable' as const,rationale:'Environment not in this Goal Version',evidence:[]}
      ]};
    assert.throws(() => service.evaluate({...context,principalId:'evaluator'},input), /Permission denied/);
    const unapproved = repo.createEvaluation(project.id,{...input,idempotencyKey:'unapproved'},event);
    assert.equal(unapproved.outcome,'inconclusive');
    assert.equal(unapproved.results.find(r=>r.criterionId==='optional')?.applicabilityApproval,null);
    const missing = service.evaluate(context,{...input,idempotencyKey:'missing-reason',results:input.results.map(r=>
      r.criterionId === 'exception' ? {...r,rationale:''} : r)});
    assert.equal(missing.outcome,'inconclusive');
    const approved = service.evaluate(context,input);
    assert.equal(approved.outcome,'satisfied');
    assert.equal(approved.results.find(r=>r.criterionId==='exception')?.applicabilityApproval?.goalVersionNo,1);
    assert.deepEqual(service.evaluate(context,input),approved);
    assert.throws(() => service.revokeApplicability({...context,principalId:'evaluator'},goal.id,1,approved.id,'exception','Changed'), /Permission denied/);
    assert.throws(() => service.revokeApplicability(context,goal.id,2,approved.id,'exception','Wrong scope'), /not found/);
    const decision = {goalId:goal.id,goalVersionNo:1,evaluationId:approved.id,idempotencyKey:'decision',
      expectedDecisionVersion:0,outcome:'accepted' as const,reason:'Reviewed',decidedAt:'2026-12-01T00:01:00Z'};
    service.revokeApplicability(context,goal.id,1,approved.id,'exception','Environment changed');
    assert.throws(() => service.revokeApplicability(context,goal.id,1,approved.id,'exception','Repeat'), /conflicts/);
    assert.throws(() => service.decide(context,decision), /conflicts/);
    assert.deepEqual(repo.getEvaluation(project.id,approved.id),approved);
    assert.throws(() => db.transaction(sql=>sql.prepare('UPDATE planning_acceptance_applicability_approvals SET reason=?').run('changed')), /immutable/);
    const fresh = service.evaluate(context,{...input,idempotencyKey:'new-review'});
    assert.equal(service.decide(context,{...decision,evaluationId:fresh.id})?.outcome,'accepted');
  } finally { db.close(); }
});

test('decision and applicability revocation serialize without accepting a revoked approval', async () => {
  const dir = await mkdtemp(join(tmpdir(),'aecc-applicability-race-'));
  const path = join(dir,'core.sqlite');
  const gate = join(dir,'start');
  const db = new CoreDatabase(path);
  try {
    const projects = new ProjectRepository(db);
    const project = projects.create('Race fixture','race-fixture');
    const planning = new PlanningRepository(db);
    const goal = planning.createGoal({projectId:project.id,kind:'capability',version:{
      title:'Goal',description:'Race fixture',acceptance:{schema_version:1,criteria:[{id:'AC',text:'Criterion'}]},
      assumptions:{schema_version:1},entryCriteria:{schema_version:1},exitCriteria:{schema_version:1},plannedWindow:{schema_version:1}}});
    const repo = new AcceptanceEngineRepository(db);
    const service = new AcceptanceEngineService(projects,planning,{assertAllowed() {}},repo);
    const context = {projectId:project.id,principalId:'reviewer'};
    const event = {actor:{type:'principal' as const,id:'reviewer'},correlationId:'race'};
    const snapshot = repo.ensureCriteriaSnapshot(project.id,goal.id,1,event);
    const evaluation = service.evaluate(context,{goalId:goal.id,goalVersionNo:1,criteriaSnapshotId:snapshot.id,
      idempotencyKey:'approval',method:'review',summary:'Fixture',evaluatedAt:'2026-12-01T00:00:00Z',
      results:[{criterionId:'AC',outcome:'not_applicable',rationale:'Outside scope',evidence:[]}]});
    const script = `import { existsSync } from 'node:fs';
import { CoreDatabase, ProjectRepository } from './server/core-database.ts';
import { PlanningRepository } from './server/planning-repository.ts';
import { AcceptanceEngineRepository } from './server/acceptance-engine.ts';
import { AcceptanceEngineService } from './server/planning-application.ts';
const db=new CoreDatabase(${JSON.stringify(path)});
const repo=new AcceptanceEngineRepository(db);
const service=new AcceptanceEngineService(new ProjectRepository(db),new PlanningRepository(db),{assertAllowed(){}},repo);
const context={projectId:${JSON.stringify(project.id)},principalId:'reviewer'};
process.stdout.write('ready\\n');
while(!existsSync(${JSON.stringify(gate)})) await new Promise(r=>setTimeout(r,2));
try {
 if(process.argv[1]==='revoke') service.revokeApplicability(context,${JSON.stringify(goal.id)},1,${JSON.stringify(evaluation.id)},'AC','Scope changed');
 else service.decide(context,{goalId:${JSON.stringify(goal.id)},goalVersionNo:1,evaluationId:${JSON.stringify(evaluation.id)},
   idempotencyKey:'decision',expectedDecisionVersion:0,outcome:'accepted',reason:'Review',decidedAt:'2026-12-01T00:01:00Z'});
 console.log('completed');
} catch(e) { console.log('rejected:' + e.message); }
finally {db.close();}`;
    let ready = 0;
    let bothReady!: () => void;
    const waiting = new Promise<void>(resolve=>{bothReady=resolve;});
    const workers = ['revoke','decide'].map(operation=>{
      const child=spawn(process.execPath,['--import','tsx','--input-type=module','-e',script,operation],{cwd:process.cwd()});
      let output=''; let error=''; let announced=false;
      child.stdout.on('data',chunk=>{output+=chunk;if(!announced && output.includes('ready\n')){announced=true;if(++ready===2)bothReady();}});
      child.stderr.on('data',chunk=>error+=chunk);
      const done=new Promise<string>((resolve,reject)=>{
        child.once('error',reject);child.once('close',code=>code===0?resolve(output):reject(Error(error)));
      });
      return done;
    });
    await waiting;
    await writeFile(gate,'go');
    const [revoked,decided]=await Promise.all(workers);
    assert.match(revoked!,/completed/);
    assert.match(decided!,/completed|rejected/);
    const order=db.read(sql=>sql.prepare(`SELECT aggregate_type AS type FROM integration_domain_events
      WHERE project_id=? AND aggregate_type IN ('AcceptanceDecision','AcceptanceApplicabilityRevocation') ORDER BY rowid`)
      .all(project.id) as Array<{type:string}>).map(x=>x.type);
    assert.ok(JSON.stringify(order)===JSON.stringify(['AcceptanceApplicabilityRevocation']) ||
      JSON.stringify(order)===JSON.stringify(['AcceptanceDecision','AcceptanceApplicabilityRevocation']));
  } finally {db.close(); await rm(dir,{recursive:true,force:true});}
});

test('v22 historical exceptions survive migration without acquiring retroactive approval', async () => {
  const dir=await mkdtemp(join(tmpdir(),'aecc-applicability-migration-'));
  const migrations=join(dir,'migrations');
  const path=join(dir,'core.sqlite');
  let db: CoreDatabase | undefined;
  try {
    await mkdir(migrations);
    const source=join(process.cwd(),'server/migrations');
    for(const name of await readdir(source)) {
      if (Number(name.slice(0,4)) >= 1 && Number(name.slice(0,4)) <= 22) await copyFile(join(source,name),join(migrations,name));
    }
    db=new CoreDatabase(path,migrations);
    const projects=new ProjectRepository(db);
    const project=projects.create('Legacy fixture','legacy-fixture');
    const planning=new PlanningRepository(db);
    const goal=planning.createGoal({projectId:project.id,kind:'capability',version:{
      title:'Goal',description:'Historical fixture',acceptance:{schema_version:1,criteria:[{id:'AC',text:'Criterion'}]},
      assumptions:{schema_version:1},entryCriteria:{schema_version:1},exitCriteria:{schema_version:1},plannedWindow:{schema_version:1}}});
    const event={actor:{type:'principal' as const,id:'legacy-reviewer'},correlationId:'legacy'};
    const snapshot=new AcceptanceEngineRepository(db).ensureCriteriaSnapshot(project.id,goal.id,1,event);
    const now='2026-12-01T00:00:00.000Z';
    // Seed a v22-format historical evaluation, without a v23 approval.
    db.transaction(sql=>{
      sql.prepare("INSERT INTO planning_acceptance_command_ids (command_id,project_id,command_type,created_at) VALUES ('legacy-command',?,'evaluation',?)").run(project.id,now);
      sql.prepare(`INSERT INTO planning_acceptance_evaluations
        (id,project_id,goal_id,goal_version_no,criteria_snapshot_id,command_id,idempotency_key,request_hash,
         evaluator_id,method,summary,outcome,evaluated_at,created_at)
        VALUES ('legacy-evaluation',?,?,1,?,'legacy-command','legacy-key',?,'legacy-reviewer','review','Legacy','satisfied',?,?)`)
        .run(project.id,goal.id,snapshot.id,'a'.repeat(64),now,now);
      sql.prepare(`INSERT INTO planning_acceptance_criterion_results
        (project_id,evaluation_id,criterion_id,criterion_text,outcome,rationale,not_applicable_approved_by_id)
        VALUES (?,'legacy-evaluation','AC','Criterion','not_applicable','Legacy exception','legacy-reviewer')`).run(project.id);
    });
    db.close();db=undefined;
    db=new CoreDatabase(path);
    const repo=new AcceptanceEngineRepository(db);
    const historical=repo.getEvaluation(project.id,'legacy-evaluation')!;
    assert.equal(historical.outcome,'satisfied');
    assert.equal(historical.results[0]?.applicabilityApproval,null);
    assert.throws(()=>repo.createAcceptanceDecision(project.id,{goalId:goal.id,goalVersionNo:1,evaluationId:historical.id,
      idempotencyKey:'legacy-decision',expectedDecisionVersion:0,outcome:'accepted',reason:'Review',decidedAt:now},event),
      /active applicability approval/);
    assert.deepEqual(repo.getEvaluation(project.id,'legacy-evaluation'),historical);
  } finally {db?.close();await rm(dir,{recursive:true,force:true});}
});
