import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp,writeFile,rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { CoreDatabase,ProjectRepository } from './core-database.js';
import { PlanningRepository } from './planning-repository.js';
import { EvidenceRegistryRepository } from './evidence-registry.js';
import { AcceptanceEngineRepository } from './acceptance-engine.js';
import { EvidenceRegistryService,AcceptanceEngineService } from './planning-application.js';

test('evaluation and evidence expiry serialize; reopening preserves the evaluated version',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'aecc-evidence-flow-'));
  const path=join(dir,'core.sqlite'), gate=join(dir,'go');
  let db=new CoreDatabase(path);
  try {
    const projects=new ProjectRepository(db),project=projects.create('Flow','flow');
    const planning=new PlanningRepository(db);
    const event={actor:{type:'principal' as const,id:'reviewer'},correlationId:'flow'};
    const context={projectId:project.id,principalId:'reviewer',principalKind:'human_user' as const};
    const goal=planning.createGoal({projectId:project.id,kind:'capability',version:{title:'Goal',description:'Flow',
      acceptance:{schema_version:1,criteria:[{id:'AC',text:'Check'}]},assumptions:{schema_version:1},
      entryCriteria:{schema_version:1},exitCriteria:{schema_version:1},plannedWindow:{schema_version:1}}});
    const evidence=new EvidenceRegistryRepository(db);
    const record=evidence.createEvidence(project.id,{claim:'Check passed',sources:[{sourceKind:'test_report',sourceRef:'report',sourceVersion:'1'}],
      subjects:[{subjectType:'goal_version',subjectId:goal.id,subjectVersion:'1',relation:'supports'}]},
      {...event,actor:{type:'principal',id:'producer'}});
    const auth={assertAllowed(){}};
    new EvidenceRegistryService(projects,planning,auth,evidence).attest(context,record.id,{
      expectedVersion:1,contentHash:record.current.contentHash,goalId:goal.id,goalVersion:1,basis:'Reviewed report',confirm:true});
    const acceptance=new AcceptanceEngineRepository(db);
    const snapshot=acceptance.ensureCriteriaSnapshot(project.id,goal.id,1,event);
    const script=`import {existsSync} from 'node:fs';
import {CoreDatabase,ProjectRepository} from './server/core-database.ts';
import {PlanningRepository} from './server/planning-repository.ts';
import {EvidenceRegistryRepository} from './server/evidence-registry.ts';
import {AcceptanceEngineRepository} from './server/acceptance-engine.ts';
import {EvidenceRegistryService,AcceptanceEngineService} from './server/planning-application.ts';
const db=new CoreDatabase(${JSON.stringify(path)}), p=new ProjectRepository(db), planning=new PlanningRepository(db);
const context={projectId:'flow',principalId:'reviewer',principalKind:'human_user'}, auth={assertAllowed(){}};
const registry=new EvidenceRegistryService(p,planning,auth,new EvidenceRegistryRepository(db));
const acceptance=new AcceptanceEngineService(p,planning,auth,new AcceptanceEngineRepository(db));
process.stdout.write('ready\\n');
while(!existsSync(${JSON.stringify(gate)})) await new Promise(r=>setTimeout(r,2));
try {
 if(process.argv[1]==='expire') {registry.verify(context,${JSON.stringify(record.id)},2,'expired','expiry','Expired','2026-12-01T00:01:00Z');console.log('expired');}
 else {const result=acceptance.evaluate(context,${JSON.stringify({goalId:goal.id,goalVersionNo:1,criteriaSnapshotId:snapshot.id,
 idempotencyKey:'evaluation',method:'review',summary:'Checked',evaluatedAt:'2026-12-01T00:00:00Z',
 results:[{criterionId:'AC',outcome:'satisfied',rationale:'Reviewed',evidence:[{evidenceId:record.id,versionNo:2}]}]})});console.log(JSON.stringify(result));}
} finally {db.close();}`;
    let ready=0,release!:()=>void;
    const waiting=new Promise<void>(r=>{release=r});
    const jobs=['expire','evaluate'].map(op=>{
      const child=spawn(process.execPath,['--import','tsx','--input-type=module','-e',script,op],{cwd:process.cwd()});
      let output='',err='',announced=false;
      child.stdout.on('data',b=>{output+=b;if(!announced&&output.includes('ready\n')){announced=true;if(++ready===2)release()}});
      child.stderr.on('data',b=>err+=b);
      return new Promise<string>((resolve,reject)=>{child.on('error',reject);child.on('close',code=>code===0?resolve(output):reject(Error(err)));});
    });
    await waiting; await writeFile(gate,'go');
    const [,evaluationOutput]=await Promise.all(jobs);
    const evaluation=JSON.parse(evaluationOutput!.split('\n').find(line=>line.startsWith('{'))!);
    assert.ok(['satisfied','inconclusive'].includes(evaluation.outcome));
    db.close();db=new CoreDatabase(path);
    const reopened=new EvidenceRegistryRepository(db);
    assert.equal(reopened.getEvidence(project.id,record.id)?.current.verificationStatus,'expired');
    const restored=new AcceptanceEngineRepository(db);
    assert.deepEqual(restored.getEvaluation(project.id,evaluation.id),evaluation);
    const service=new AcceptanceEngineService(new ProjectRepository(db),new PlanningRepository(db),auth,restored);
    assert.throws(()=>service.decide(context,{goalId:goal.id,goalVersionNo:1,evaluationId:evaluation.id,
      idempotencyKey:'decision',expectedDecisionVersion:0,outcome:'accepted',reason:'Review',decidedAt:'2026-12-01T00:02:00Z'}));
  } finally {db.close();await rm(dir,{recursive:true,force:true});}
});
