import {test,expect,type Page} from '@playwright/test';
const projects=['alpha','beta','gamma','delta'].map(id=>({id,name:id.toUpperCase(),repository:`fixture/${id}`,statusLabels:{blocked:'已阻塞'},priorityLabels:{urgent:'P0'}}));
function snapshot(id:string,repository=`fixture/${id}`,prefix=id){return {projectId:id,repository,source:'github',fetchedAt:new Date().toISOString(),attemptedAt:new Date().toISOString(),expiresAt:new Date(Date.now()+60000).toISOString(),stale:false,errors:[],resourceUpdatedAt:{issues:'2026-12-12T00:00:00Z'},issues:[{id:1,number:1,title:`${prefix} 独立任务`,body:`${prefix} 详情正文`,state:'open',labels:[{name:'blocked'},{name:'urgent'}],milestone:{number:1,title:'V0.1'},html_url:`https://github.com/${repository}/issues/1`,updated_at:'2026-12-12T00:00:00Z'},{id:2,number:2,title:`${prefix} 已关闭任务`,body:'关闭不代表验收',state:'closed',labels:[],milestone:null,html_url:`https://github.com/${repository}/issues/2`,updated_at:'2026-12-12T00:00:00Z'}],pulls:[{id:31,number:31,title:`${prefix} 待评审变更`,state:'open',draft:false,html_url:`https://github.com/${repository}/pull/31`,updated_at:'2026-12-12T01:00:00Z'},{id:32,number:32,title:`${prefix} 已合并变更`,state:'closed',merged_at:'2026-12-12T00:00:00Z',html_url:`https://github.com/${repository}/pull/32`,updated_at:'2026-12-12T01:00:00Z'}],runs:[{id:41,name:`${prefix} build`,status:'completed',conclusion:'success',html_url:`https://github.com/${repository}/actions/runs/41`,updated_at:'2026-12-12T02:00:00Z'}],milestones:[{id:51,number:1,title:'V0.1',state:'open',open_issues:1,closed_issues:2,due_on:'2027-01-15T00:00:00Z',html_url:`https://github.com/${repository}/milestone/1`,updated_at:'2026-12-12T03:00:00Z'},{id:52,number:2,title:'V0.2',state:'closed',open_issues:0,closed_issues:3,html_url:`https://github.com/${repository}/milestone/2`,updated_at:'2026-12-12T03:00:00Z'}]};}
function recovery(id:string,repository:string,status:string){return {adapterStatus:'available',projectId:id,repository,workspace:`/fixtures/${id}`,fetchedAt:'2026-12-12T00:00:00Z',maefVersion:'0.3.25',nativeExitCode:0,diagnostics:[],native:{status,task_stages:{},task_recovery:{},task_verification:{},task_revisions:{},test_evidence:[],test_results:{},issues:[],handover:{},formal_acceptance:{status:'UNKNOWN_NOT_INFERRED',references:[]}}};}
function routeRunHistory(page:Page,runId:string,attempts:any[]=[],events:Record<string,any[]>={},transitions:any[]=[]){const root=`**/api/v1/projects/beta/runs/${runId}`;page.route(`${root}/transitions*`,route=>route.fulfill({json:{items:transitions,total:transitions.length,offset:0,limit:50,nextOffset:null}}));page.route(`${root}/attempts*`,route=>route.fulfill({json:{items:attempts,total:attempts.length,offset:0,limit:50,nextOffset:null}}));page.route(`${root}/attempts/*/events*`,route=>{const url=new URL(route.request().url()),match=url.pathname.match(/\/attempts\/([^/]+)\/events$/);const items=match?events[match[1]]||[]:[],offset=Number(url.searchParams.get('offset')||0),limit=Number(url.searchParams.get('limit')||50),pageItems=items.slice(offset,offset+limit);return route.fulfill({json:{items:pageItems,total:items.length,offset,limit,nextOffset:offset+pageItems.length<items.length?offset+pageItems.length:null}})})}
function taskQuery(id:string,repository=`fixture/${id}`,status='OK'){const evidence=(taskId:string)=>[{test_id:`${id}-test`,result:'PASS',applicability_status:'CURRENT',applicability_reason:'inputs match',task_ids:[taskId],commit:'abc123',artifact:{path:'test.log'}},{test_id:`${id}-unlinked`,result:'PASS',applicability_status:'CURRENT',task_ids:[],commit:'abc123'}];return {adapterStatus:status==='OK'?'available':'diagnostic',projectId:id,repository,workspace:`/fixtures/${id}`,fetchedAt:'2026-12-12T00:00:00Z',maefVersion:'0.3.28',nativeExitCode:status==='OK'?0:1,diagnostics:status==='OK'?[]:['原生任务诊断'],querySchemaVersion:1,options:{limit:50,offset:0,evidenceLimit:50,maxBytes:1048576},native:{query_schema_version:1,status,exit_code:status==='OK'?0:1,ledger_schema_version:3,ledger_revision:7,ledger_validation:{status:'VALID_WITH_HISTORICAL_WARNINGS',historical_evidence_warnings:[{record:'OLD-TEST',message:'historical digest warning'}]},diagnostics:['native warning'],pagination:{offset:0,limit:50,total:2,returned:2,next_offset:null},tasks:[{task_id:'task1',title:`${repository.split('/').at(-1)} task one`,description:{value:`${id} description`,state:'PRESENT'},stage:'IN_PROGRESS',stage_source:'DECLARED_TASK_RECORD',owner:'owner-a',dependencies:['task0'],requirement_references:[{requirement_id:'REQ-1'}],change_references:[{change_id:'CHG-1'}],implementation_commit:{value:'abc123',state:'PRESENT'},pull_requests:{value:[{repository:'fixture/aecc',number:9}],state:'PRESENT'},verification_inputs:{value:['src/main.tsx'],state:'PRESENT'},required_test_ids:['test-1'],test_evidence:evidence('task1'),test_evidence_truncated:0,source_record:{path:'.maef/tasks.json#/task',ledger_schema_version:3,ledger_revision:7,task_revision:4}},{task_id:'task2',title:`${repository.split('/').at(-1)} task two`,description:{value:null,state:'NOT_PROVIDED_BY_LEDGER_SCHEMA'},stage:'DONE',dependencies:[],test_evidence:evidence('task2'),source_record:{ledger_schema_version:3,task_revision:2}}]}};}
test.beforeEach(async({page})=>{
 await page.route('**/api/projects',route=>route.fulfill({json:projects}));
 await page.route('**/api/projects/*/maef-recovery',async route=>{const id=route.request().url().split('/projects/')[1].split('/')[0];await route.fulfill({json:{...recovery(id,`fixture/${id}`,'NEEDS_REVALIDATION'),adapterStatus:'diagnostic',nativeExitCode:1,diagnostics:['原生诊断状态','任务标题与描述不在原生字段中'],native:{status:'NEEDS_REVALIDATION',progress_ledger:{status:'VALID'},schema_version:3,current_branch:id,current_head:'abcdef123456',task_stages:{task1:'IN_PROGRESS',task2:'DONE'},task_revisions:{task1:'r2'},task_recovery:{task1:{local_status:'STALE',input_applicability:'UNKNOWN_NEEDS_REVIEW',blockers:['checkpoint stale'],required_tests:[{test_id:'unit-check',status:'REQUIRED_UNKNOWN'},{test_id:'integration-check',status:'PASS'}]},task2:{local_status:'CURRENT',input_applicability:'CURRENT'}},task_verification:{task1:{status:'STALE'},task2:{status:'CURRENT'}},test_evidence:[{test_id:`${id}-test`,result:'PASS',applicability_status:'STALE',task_ids:['task1'],commit:'oldcommit',artifact:{path:'test.log'}},{test_id:`${id}-unlinked`,result:'PASS',applicability_status:'CURRENT',task_ids:[],commit:'newcommit'},{test_id:`${id}-string-linked`,result:'PASS',applicability_status:'CURRENT',task_ids:'task1',commit:'wrong-shape'}],test_results:{},handover:{latest:{summary:`${id} handover`},consistency:{status:'STALE',conflicts:['checkpoint stale']},authorization_refs:[{change_id:'CHG-1',status:'REFERENCED',authenticated:false}],formal_acceptance_references:[]},checkpoint:{consistency:'STALE',recorded_at:'2025-01-01T00:00:00Z'},issues:['needs review'],ready_to_resume:true,revalidation_required:true,formal_acceptance:{status:'UNKNOWN_NOT_INFERRED',references:[]},next_action:`Review ${id}`,warnings:['old evidence'],omitted_detail_sections:['details']}}});});
 await page.route('**/api/projects/*/maef-tasks*',async route=>{const url=new URL(route.request().url());const id=url.pathname.split('/projects/')[1].split('/')[0];await route.fulfill({json:taskQuery(id,`fixture/${id}`,id==='alpha'?'OK_WITH_VALIDATION_ISSUES':'OK')});});
 await page.route('**/api/projects/*/snapshot*',async route=>{const id=route.request().url().split('/projects/')[1].split('/')[0];if(id==='alpha')await new Promise(r=>setTimeout(r,350));await route.fulfill({json:snapshot(id)}).catch(()=>{});});
});
test('first launch explains fail-closed identity state without claiming a user or Owner',async({page})=>{
 await page.route('**/api/bootstrap/status',route=>route.fulfill({json:{initialized:false,providerAvailable:false}}));
 await page.route('**/api/projects',route=>route.fulfill({status:401,json:{error:'需要可信用户身份'}}));
 await page.goto('/');
 await expect(page.getByRole('heading',{name:'欢迎使用 AECC'})).toBeVisible();
 await expect(page.getByText('初始化状态：尚未完成')).toBeVisible();
 await expect(page.getByText('可信宿主身份：未配置')).toBeVisible();
 await expect(page.getByText('当前用户、项目角色和权限：尚未认证，无法读取。')).toBeVisible();
 await expect(page.getByRole('alert')).toContainText('AECC 已拒绝初始化和项目访问');
});
test('four independent project routes isolate delayed responses, filters and details',async({page})=>{
 await page.goto('/projects/alpha');
 await page.getByRole('button',{name:/BETA/}).first().click();
 await expect(page).toHaveURL(/projects\/beta/);
 await expect(page.getByText('beta 独立任务',{exact:true})).toBeVisible();
 await page.waitForTimeout(500);
 await expect(page.getByText('alpha 独立任务',{exact:true})).toHaveCount(0);
 await page.getByLabel('搜索任务').fill('beta 独立');
 await page.getByLabel('原生状态',{exact:true}).selectOption('open');
 await page.getByLabel('研发状态',{exact:true}).selectOption('已阻塞');
 await page.getByLabel('优先级',{exact:true}).selectOption('P0');
 await page.getByLabel('里程碑筛选',{exact:true}).selectOption('1');
 await page.getByText('beta 独立任务',{exact:true}).click();
 await expect(page.getByText('beta 详情正文',{exact:true})).toBeVisible();
 await expect(page.getByRole('dialog').getByText('里程碑：V0.1',{exact:true})).toBeVisible();
 for(const id of ['gamma','delta','alpha']){
  await page.evaluate(id=>{history.pushState(null,'',`/projects/${id}`);dispatchEvent(new PopStateEvent('popstate'));},id);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByLabel('搜索任务')).toHaveValue('');
  for(const label of ['原生状态','研发状态','优先级','里程碑筛选'])await expect(page.getByLabel(label,{exact:true})).toHaveValue('');
  await expect(page.getByText(`${id} 独立任务`,{exact:true})).toBeVisible();
  await expect(page.getByText(`${id} 已关闭任务`,{exact:true})).toBeVisible();
  await expect(page.getByText('beta 详情正文',{exact:true})).toHaveCount(0);
 }
});
test('failed project data is unknown in overview and excluded from known counts',async({page})=>{
 await page.route('**/api/projects/beta/snapshot*',route=>route.fulfill({status:500,json:{error:'fixture failure'}}));
 await page.goto('/');
 const failed=page.locator('.project-card').filter({has:page.getByRole('button',{name:'BETA',exact:true})});
 await expect(failed.getByText('读取失败',{exact:true})).toBeVisible();
 await expect(failed.locator('.card-counts strong')).toHaveText(['未知','未知','未知']);
 await expect(page.locator('.metrics .metric').nth(1).locator('strong')).toHaveText('3');
 await expect(page.locator('.metrics .metric').nth(1).locator('small')).toHaveText('1 个项目未知');
});
test('filters, board, empty state and milestone filtering',async({page})=>{
 await page.goto('/projects/beta');
 await expect(page.getByText('beta 独立任务',{exact:true})).toBeVisible();
 await page.getByLabel('原生状态',{exact:true}).selectOption('closed');
 await expect(page.getByText('beta 已关闭任务',{exact:true})).toBeVisible();
 await expect(page.getByText('beta 独立任务',{exact:true})).toHaveCount(0);
 await page.getByLabel('原生状态',{exact:true}).selectOption('open');
 await page.getByLabel('研发状态',{exact:true}).selectOption('已阻塞');
 await page.getByLabel('优先级',{exact:true}).selectOption('P0');
 await page.getByLabel('里程碑筛选',{exact:true}).selectOption('2');
 await expect(page.getByText('没有符合条件的任务',{exact:true})).toBeVisible();
 await page.getByLabel('里程碑筛选',{exact:true}).selectOption('1');
 await page.getByRole('button',{name:'看板视图'}).click();
 await expect(page.getByText('beta 独立任务',{exact:true})).toBeVisible();
 await page.getByLabel('搜索任务').fill('absent');
 await expect(page.getByText('没有符合条件的任务',{exact:true})).toBeVisible();
});
test('milestone, PR and CI resources display actual fixture states and source links',async({page})=>{
 await page.goto('/projects/beta');
 await page.getByRole('button',{name:/里程碑2/}).click();
 const first=page.locator('.activity-list article').filter({has:page.getByRole('heading',{name:'V0.1',exact:true})});
 await expect(first.getByText('open · Open 1 / Closed 2',{exact:true})).toBeVisible();
 await expect(first.getByText(/截止.*2027/)).toBeVisible();
 await expect(first.getByRole('link',{name:'查看来源'})).toHaveAttribute('href','https://github.com/fixture/beta/milestone/1');
 await expect(page.locator('.activity-list article').nth(1).getByText('closed · Open 0 / Closed 3',{exact:true})).toBeVisible();
 await page.getByRole('button',{name:/Pull Requests2/}).click();
 const pr=page.locator('.activity-list article').filter({has:page.getByRole('heading',{name:'beta 待评审变更'})});
 await expect(pr.getByText('open',{exact:true})).toBeVisible();
 await expect(pr.getByRole('link',{name:'查看来源'})).toHaveAttribute('href','https://github.com/fixture/beta/pull/31');
 await expect(page.getByText('已合并',{exact:true})).toBeVisible();
 await expect(page.getByText('正式验收：未知',{exact:true})).toBeVisible();
 await page.getByRole('button',{name:/CI 检查1/}).click();
 await expect(page.getByRole('heading',{name:'beta build'})).toBeVisible();
 await expect(page.getByText('completed · success',{exact:true})).toBeVisible();
 await expect(page.locator('.activity-list').getByRole('link',{name:'查看来源'})).toHaveAttribute('href','https://github.com/fixture/beta/actions/runs/41');
});
test('repository edit accepts new identity and clears old data, details and filters',async({page})=>{
 let changed=false;
 await page.route('**/api/projects/beta',async route=>{changed=true;await route.fulfill({json:{...projects[1],name:'Changed',repository:'fixture/changed'}})});
 await page.route('**/api/projects/beta/snapshot*',async route=>route.fulfill({json:changed?snapshot('beta','fixture/changed','changed'):snapshot('beta')}));
 await page.goto('/projects/beta');
 await page.getByLabel('搜索任务').fill('beta 独立');
 await page.getByLabel('原生状态',{exact:true}).selectOption('open');
 await page.getByText('beta 独立任务',{exact:true}).click();
 await expect(page.getByRole('dialog')).toBeVisible();
 await page.getByRole('button',{name:'关闭',exact:true}).click();
 await page.getByRole('button',{name:'配置',exact:true}).click();
 await page.getByLabel('GitHub 仓库',{exact:true}).fill('fixture/changed');
 await page.getByRole('button',{name:'保存配置',exact:true}).click();
 await expect(page.getByText('fixture/changed',{exact:true})).toBeVisible();
 await expect(page.getByRole('dialog')).toHaveCount(0);
 await expect(page.getByLabel('搜索任务')).toHaveValue('');
 await expect(page.getByLabel('原生状态',{exact:true})).toHaveValue('');
 await expect(page.getByText('changed 独立任务',{exact:true})).toBeVisible();
 await expect(page.getByText('beta 独立任务',{exact:true})).toHaveCount(0);
 await page.getByText('changed 独立任务',{exact:true}).click();
 await expect(page.getByText('changed 详情正文',{exact:true})).toBeVisible();
 await expect(page.getByRole('link',{name:'在 GitHub 查看原始任务'})).toHaveAttribute('href','https://github.com/fixture/changed/issues/1');
});
test('mismatched snapshot identity is rejected rather than displayed',async({page})=>{
 await page.route('**/api/projects/beta/snapshot*',route=>route.fulfill({json:snapshot('alpha')}));
 await page.goto('/projects/beta');
 await expect(page.getByText(/响应项目身份不匹配，数据已隔离/)).toBeVisible();
 await expect(page.getByText('alpha 独立任务',{exact:true})).toHaveCount(0);
});
test('MAEF recovery panel preserves native task evidence, staleness and unknown acceptance per project',async({page})=>{
 await page.goto('/projects/alpha');
 await page.getByRole('button',{name:/MAEF 恢复/}).click();
 await expect(page.getByText('NEEDS_REVALIDATION')).toBeVisible();
 await expect(page.getByText('alpha handover')).toBeVisible();
 await expect(page.getByText(/STALE/).first()).toBeVisible();
 await expect(page.getByText(/authenticated=false/)).toBeVisible();
 await expect(page.getByText('正式验收：UNKNOWN_NOT_INFERRED')).toBeVisible();
 await page.evaluate(()=>{history.pushState(null,'','/projects/beta');dispatchEvent(new PopStateEvent('popstate'));});
 await page.getByRole('button',{name:/MAEF 恢复/}).click();
 await expect(page.getByText('beta handover')).toBeVisible();
 await expect(page.getByText('alpha handover')).toHaveCount(0);
 await expect(page.getByText(/Review beta/)).toBeVisible();
});
test('repository edits invalidate old asynchronous MAEF recovery responses',async({page})=>{
 let recoveryRequests=0;
 await page.route('**/api/projects/beta/maef-recovery',async route=>{recoveryRequests++;const request=recoveryRequests;if(request===1)await new Promise(r=>setTimeout(r,1200));await route.fulfill({json:recovery('beta',request===1?'fixture/beta':'fixture/changed',request===1?'OLD_REPOSITORY_STATUS':'NEW_REPOSITORY_STATUS')});});
 await page.route('**/api/projects/beta',async route=>route.fulfill({json:{...projects[1],name:'Changed',repository:'fixture/changed'}}));
 await page.goto('/projects/beta');await expect.poll(()=>recoveryRequests).toBe(1);
 await page.getByRole('button',{name:'配置',exact:true}).click();await page.getByLabel('GitHub 仓库',{exact:true}).fill('fixture/changed');await page.getByRole('button',{name:'保存配置',exact:true}).click();
 await expect.poll(()=>recoveryRequests).toBe(2);await page.getByRole('button',{name:/MAEF 恢复/}).click();
 await expect(page.getByText('NEW_REPOSITORY_STATUS')).toBeVisible();await page.waitForTimeout(1300);
 await expect(page.getByText('OLD_REPOSITORY_STATUS')).toHaveCount(0);
});

test('MAEF task workspace uses structured task records, preserves diagnostics and keeps task recovery separate',async({page})=>{
 await page.goto('/projects/alpha');
 await page.getByRole('button',{name:/MAEF 任务/}).click();
 await expect(page.getByText(/适配状态：diagnostic · 原生状态：OK_WITH_VALIDATION_ISSUES/)).toBeVisible();
 await expect(page.getByText('MAEF 历史证据警告：historical digest warning')).toBeVisible();
 await expect(page.getByRole('button',{name:/task1 · IN_PROGRESS/})).toBeVisible();
 const row1=page.locator('.task-list .task').filter({hasText:'task1'});const row2=page.locator('.task-list .task').filter({hasText:'task2'});
 await expect(row1).toContainText('alpha task one');await expect(row1).toContainText('负责人：owner-a');await expect(row2).toContainText('alpha task two');
 await expect(page.getByText('alpha 独立任务',{exact:true})).toHaveCount(0);
 await page.getByLabel('MAEF 原生阶段筛选').selectOption('DONE');
 await expect(page.getByRole('button',{name:/task2 · DONE/})).toBeVisible();
 await expect(page.getByRole('button',{name:/task1 · IN_PROGRESS/})).toHaveCount(0);
 await page.getByLabel('MAEF 原生阶段筛选').selectOption('');
 await page.getByRole('button',{name:'看板视图'}).click();
 await expect(page.locator('.column').filter({hasText:'IN_PROGRESS'}).getByText('task1')).toBeVisible();
 await page.getByRole('button',{name:'列表视图'}).click();
 await row1.click();
 await expect(page.getByRole('dialog',{name:'MAEF 任务 task1 详情'})).toBeVisible();
 await expect(page.getByText('alpha description',{exact:true})).toBeVisible();
 await expect(page.getByText('task0',{exact:false})).toBeVisible();
 await expect(page.getByText('[{"requirement_id":"REQ-1"}]',{exact:true})).toBeVisible();
 await expect(page.getByText(/alpha-test.*PASS/)).toBeVisible();
 await expect(page.getByText('alpha-unlinked · PASS')).toHaveCount(0);
 await expect(page.getByText(/正式验收不由任务查询推断/)).toBeVisible();
});

test('MAEF task view paginates and performs native exact task ID lookup',async({page})=>{
 const tasks=Array.from({length:55},(_,i)=>({task_id:`PAGE-${i}`,title:`Paged task ${i}`,stage:'READY',dependencies:[],source_record:{ledger_schema_version:3,task_revision:i+1}}));const calls:string[]=[];
 await page.route('**/api/projects/alpha/maef-tasks*',async route=>{const url=new URL(route.request().url());calls.push(url.search);const offset=Number(url.searchParams.get('offset')??0);const taskId=url.searchParams.get('task_id');const selected=taskId?tasks.filter(task=>task.task_id===taskId):tasks;const items=selected.slice(offset,offset+50);await route.fulfill({json:{adapterStatus:'available',projectId:'alpha',repository:'fixture/alpha',workspace:'/fixtures/alpha',fetchedAt:'2026-12-12T00:00:00Z',maefVersion:'0.3.28',nativeExitCode:0,native:{query_schema_version:1,status:items.length?'OK':taskId?'NO_MATCHES':'EMPTY_PAGE',exit_code:items.length?0:1,tasks:items,pagination:{offset,limit:50,total:selected.length,returned:items.length,next_offset:offset+items.length<selected.length?offset+items.length:null}},querySchemaVersion:1,options:{limit:50,offset,evidenceLimit:50,maxBytes:1048576,...taskId?{taskId}:{}},diagnostics:[]}})});
 await page.goto('/projects/alpha');await page.getByRole('button',{name:/MAEF 任务/}).click();await expect(page.locator('.task-list .task')).toHaveCount(50);await page.getByRole('button',{name:'下一页'}).click();await expect(page.getByRole('button',{name:/PAGE-50 · READY/})).toBeVisible();await expect(page.getByRole('button',{name:/PAGE-0 · READY/})).toHaveCount(0);
 await page.getByLabel('搜索 MAEF 任务标题或 ID').fill('PAGE-54');await page.getByRole('button',{name:'按任务 ID 精确查询'}).click();await expect(page.getByRole('button',{name:/PAGE-54 · READY/})).toBeVisible();await expect.poll(()=>calls.at(-1)).toContain('task_id=PAGE-54');
});


test('editing repository clears MAEF selection, query, badge cache and GitHub errors',async({page})=>{
 let recoveryCalls=0,snapshotCalls=0;let releaseRecovery!:()=>void;let releaseSnapshot!:()=>void;const recoveryGate=new Promise<void>(resolve=>releaseRecovery=resolve);const snapshotGate=new Promise<void>(resolve=>releaseSnapshot=resolve);
 let taskCalls=0,releaseOldTask!:()=>void;const oldTaskGate=new Promise<void>(resolve=>releaseOldTask=resolve);
 await page.route('**/api/projects/alpha/maef-tasks*',async route=>{taskCalls++;if(taskCalls===2){await oldTaskGate;await route.fulfill({json:taskQuery('alpha','fixture/alpha')});return;}await route.fulfill({json:taskQuery('alpha',taskCalls===1?'fixture/alpha':'fixture/changed')});});
 await page.route('**/api/projects/alpha/maef-recovery',async route=>{
  recoveryCalls++;
  if(recoveryCalls>1)await recoveryGate;
  await route.fulfill({json:{...recovery('alpha',recoveryCalls===1?'fixture/alpha':'fixture/changed','NEEDS_REVALIDATION'),native:{status:'NEEDS_REVALIDATION',task_stages:{task1:recoveryCalls===1?'IN_PROGRESS':'READY'},task_recovery:{task1:{local_status:recoveryCalls===1?'OLD':'NEW',required_tests:[]}},task_verification:{},task_revisions:{},test_evidence:[],test_results:{},formal_acceptance:{status:'UNKNOWN_NOT_INFERRED'}}}});
 });
 await page.route('**/api/projects/alpha/snapshot*',async route=>{
  snapshotCalls++;
  if(snapshotCalls===1)return route.fulfill({status:500,json:{error:'OLD_REPO_ERROR'}});
  await snapshotGate;
  await route.fulfill({json:snapshot('alpha','fixture/changed','changed')});
 });
 await page.route('**/api/projects/alpha',route=>route.fulfill({json:{...projects[0],name:'Changed',repository:'fixture/changed'}}));
 await page.goto('/projects/alpha');
 await expect(page.getByText(/OLD_REPO_ERROR/)).toBeVisible();
 await page.getByRole('button',{name:/MAEF 任务/}).click();
 await expect(page.getByRole('button',{name:/task1 · IN_PROGRESS/})).toBeVisible();
 await page.getByLabel('搜索 MAEF 任务标题或 ID').fill('task1');
 await page.getByRole('button',{name:/task1 · IN_PROGRESS/}).click();
 await expect(page.getByRole('dialog',{name:'MAEF 任务 task1 详情'})).toBeVisible();
 await page.getByRole('button',{name:'关闭',exact:true}).click();
 await page.getByRole('button',{name:'重新读取'}).click();await expect.poll(()=>taskCalls).toBe(2);
 const config=page.getByRole('button',{name:'配置',exact:true});await config.focus();await page.keyboard.press('Enter');
 await page.getByLabel('GitHub 仓库',{exact:true}).fill('fixture/changed');
 await page.getByRole('button',{name:'保存配置',exact:true}).click();
 await expect(page.getByText(/OLD_REPO_ERROR/)).toHaveCount(0);
 await expect(page.getByRole('dialog')).toHaveCount(0);
 await expect.poll(()=>recoveryCalls).toBe(2);
 releaseRecovery();releaseSnapshot();releaseOldTask();
 await page.getByRole('button',{name:/MAEF 任务/}).click();
 await expect.poll(()=>taskCalls).toBe(3);
 await expect(page.getByLabel('搜索 MAEF 任务标题或 ID')).toHaveValue('');
 await expect(page.getByText('changed task one')).toBeVisible();
 await expect(page.getByRole('dialog')).toHaveCount(0);
 await page.getByRole('button',{name:/GitHub Issues/}).click();
 await expect(page.getByText('changed 独立任务',{exact:true})).toBeVisible();
});

test('MAEF task query loading and data stay isolated while switching projects',async({page})=>{
 let betaRequests=0;
 await page.route('**/api/projects/beta/maef-tasks*',async route=>{betaRequests++;await new Promise(r=>setTimeout(r,1200));await route.fulfill({json:taskQuery('beta')})});
 await page.goto('/projects/alpha');await page.getByRole('button',{name:/MAEF 任务/}).click();await expect(page.getByText('alpha task one')).toBeVisible();
 await page.evaluate(()=>{history.pushState(null,'','/projects/beta');dispatchEvent(new PopStateEvent('popstate'))});await page.getByRole('button',{name:/MAEF 任务/}).click();await expect.poll(()=>betaRequests).toBe(1);
 await expect(page.getByRole('button',{name:'重新读取'})).toBeDisabled();await expect(page.getByText('alpha task one')).toHaveCount(0);await expect(page.getByText('beta task one')).toBeVisible();
});

test('empty and unavailable structured task queries preserve native status and diagnostics',async({page})=>{
 await page.route('**/api/projects/alpha/maef-tasks*',route=>route.fulfill({json:{adapterStatus:'diagnostic',projectId:'alpha',repository:'fixture/alpha',workspace:'/fixtures/alpha',fetchedAt:'2026-12-12T00:00:00Z',maefVersion:'0.3.28',nativeExitCode:1,native:{query_schema_version:1,status:'EMPTY',exit_code:1,tasks:[],pagination:{offset:0,limit:50,total:0,returned:0,next_offset:null},notice:'Coordination records only'},querySchemaVersion:1,options:{limit:50,offset:0,evidenceLimit:50,maxBytes:1048576},diagnostics:['native empty state']}}));
 await page.goto('/projects/alpha');await page.getByRole('button',{name:/MAEF 任务/}).click();await expect(page.getByText(/MAEF 返回 EMPTY/)).toBeVisible();
 await page.route('**/api/projects/beta/maef-tasks*',route=>route.fulfill({json:{adapterStatus:'unavailable',projectId:'beta',repository:'fixture/beta',workspace:null,fetchedAt:'2026-12-12T00:00:00Z',maefVersion:null,nativeExitCode:null,native:null,querySchemaVersion:null,options:{},diagnostics:['固定 MAEF CLI 不可用']}}));
 await page.evaluate(()=>{history.pushState(null,'','/projects/beta');dispatchEvent(new PopStateEvent('popstate'))});await page.getByRole('button',{name:/MAEF 任务/}).click();await expect(page.getByText('适配状态：unavailable')).toBeVisible();await expect(page.getByText('固定 MAEF CLI 不可用')).toBeVisible();await expect(page.getByText(/不会把有效诊断 JSON 解释为空任务/)).toBeVisible();
});

test('global MAEF overview aggregates only native task summaries and preserves unknown projects',async({page})=>{
 const alpha={...recovery('alpha','fixture/alpha','NEEDS_REVALIDATION'),native:{status:'NEEDS_REVALIDATION',schema_version:3,revalidation_required:true,task_stages:{alphaDone:'DONE',alphaBlocked:'BLOCKED'},task_recovery:{alphaBlocked:{blockers:['native blocker']}}}};
 const beta={...recovery('beta','fixture/beta','RECOVERY_INFO_ONLY'),native:{status:'RECOVERY_INFO_ONLY'}};
 await page.route('**/api/projects/alpha/maef-recovery',route=>route.fulfill({json:alpha}));
 await page.route('**/api/projects/beta/maef-recovery',route=>route.fulfill({json:beta}));
 await page.goto('/');
 await expect(page.getByRole('heading',{name:'MAEF 原生研发概览'})).toBeVisible();
 await expect(page.locator('.maef-overview-card')).toHaveCount(4);
 const metrics=page.locator('.maef-overview-metrics .metric');
 await expect(metrics.nth(0).locator('strong')).toHaveText('6');
 await expect(metrics.nth(0).locator('small')).toContainText('1 个工作区任务摘要未知');
 await expect(metrics.nth(1).locator('strong')).toHaveText('1');
 await expect(metrics.nth(1).locator('small')).toContainText('1 个工作区阻塞状态未知');
 await expect(metrics.nth(2).locator('strong')).toHaveText('3');
 await expect(metrics.nth(2).locator('small')).toContainText('1 个工作区重新验证状态未知');
 const alphaCard=page.locator('.maef-overview-card').filter({hasText:'fixture/alpha'});
 await expect(alphaCard).toContainText('alphaBlocked');
 await expect(alphaCard).toContainText('native blocker');
 const betaCard=page.locator('.maef-overview-card').filter({hasText:'fixture/beta'});
 await expect(betaCard).toContainText('任务数未知');
 await expect(betaCard).toContainText('需重新验证未知');
 await expect(page.locator('.maef-overview')).toContainText('不代表正式验收');
});

test('Agent registry links projects and MAEF tasks explicitly while showing live telemetry unavailable',async({page})=>{
 const agents:any[]=[];const platforms=[{id:'codex',label:'Codex / Scheduled Tasks',status:'connector_only',runtimeStatus:'unavailable_in_app',details:'connector only'},{id:'claude-code',label:'Claude Code',status:'not_verified',runtimeStatus:'unavailable',details:'not verified'}];
 await page.route('**/api/agents*',async route=>{if(route.request().method()==='POST'){const payload=route.request().postDataJSON();agents.push({...payload,id:'agent-1',createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),runtime:{status:'unavailable',sourceStatus:'not_connected',observedAt:null,reason:'no live source'}});await route.fulfill({status:201,json:agents[0]});return;}const projectId=new URL(route.request().url()).searchParams.get('project_id');await route.fulfill({json:{agents:agents.filter(agent=>!projectId||agent.bindings.some((binding:any)=>binding.projectId===projectId)),platforms,queriedAt:new Date().toISOString()}})});
 await page.goto('/agents');await expect(page.getByRole('heading',{name:'Agent 运行'})).toBeVisible();await expect(page.getByText(/缺失 Token 用量显示未知/)).toBeVisible();
 await page.getByLabel('Agent 名称').fill('fixture Codex');await page.getByLabel('Session ID / 外部引用').fill('session-fixture-1');await page.getByRole('textbox',{name:'模型配置（手工记录）'}).fill('model-fixture');await expect(page.getByRole('checkbox')).toHaveCount(4);await page.getByRole('checkbox').first().check();await page.getByLabel('ALPHA MAEF 任务 ID').fill('TASK-ALPHA-1');await page.getByRole('button',{name:'注册 Agent'}).click();
 await expect(page.getByRole('heading',{name:/fixture Codex/})).toBeVisible();await expect(page.locator('.agent-card').filter({hasText:'fixture Codex'})).toContainText('当前可用状态：unavailable');await expect(page.locator('.agent-card').filter({hasText:'fixture Codex'})).toContainText('TASK-ALPHA-1');await expect(page.locator('.agent-card').filter({hasText:'fixture Codex'})).toContainText('session-fixture-1');
 await page.getByRole('button',{name:/ALPHA/}).click();await page.getByRole('button',{name:/Agent 运行/}).last().click();await expect(page.getByRole('heading',{name:'项目 Agent'})).toBeVisible();await expect(page.getByText('fixture Codex')).toBeVisible();
 await page.getByRole('button',{name:/BETA/}).first().click();await page.getByRole('button',{name:/Agent 运行/}).last().click();await expect(page.getByText('fixture Codex',{exact:true})).toHaveCount(0);await expect(page.getByText(/尚无注册 Agent/)).toBeVisible();
});

test('simulated Codex events preserve active, interrupted, unknown tokens and stale connection labels',async({page})=>{
 let state:any={status:'active',sourceStatus:'connected',nativeStatus:'active',turnStatus:'inProgress',dataKind:'simulated',protocolVersion:'0.166.0',compatibility:'baseline',observedAt:'2026-12-13T08:00:00Z',sourceAt:'2026-12-13T07:59:59Z',expiresAt:'2099-12-13T08:00:15Z',eventSource:'thread/status/changed',tokenUsage:null,reason:''};
 await page.route('**/api/agents*',route=>route.fulfill({json:{agents:[{id:'fixture',name:'simulated monitor',platform:'codex',capabilities:[],bindings:[],sessionReference:'fixture-session',runtime:state}],platforms:[]}}));
 await page.goto('/agents');const card=page.locator('.agent-card').filter({hasText:'simulated monitor'});
 await expect(card).toContainText('模拟事件（测试）');await expect(card).toContainText('原生会话状态：active');await expect(card).toContainText('Token 用量：未知');await expect(card).toContainText('来源时间：');
 state={...state,status:'idle',nativeStatus:'idle',turnStatus:'interrupted'};await page.getByRole('button',{name:'刷新',exact:true}).click();await expect(card).toContainText('中断（interrupted）');
 state={...state,status:'unknown',sourceStatus:'stale'};await page.getByRole('button',{name:'刷新',exact:true}).click();await expect(card).toContainText('连接：stale');
 state={...state,status:'unavailable',sourceStatus:'disconnected'};await page.getByRole('button',{name:'刷新',exact:true}).click();await expect(card).toContainText('连接：disconnected');await expect(card).toContainText('中断（interrupted）');
});

test('CLI resource snapshots are visibly distinct from native App Server state and show actual components',async({page})=>{
 await page.route('**/api/agents*',r=>r.fulfill({json:{agents:[{id:'cli-fixture',name:'CLI resource fixture',platform:'codex',capabilities:[],bindings:[],sessionReference:'cli-fixture',runtime:{source:'codex-cli-json',dataKind:'simulated',sourceStatus:'closed',status:'stopped',nativeStatus:null,turnStatus:'completed',eventSource:'turn.completed',observedAt:'2026-12-13T08:49:00Z',sourceAt:null,expiresAt:null,protocolVersion:'0.166.0',compatibility:'baseline',durationMs:2000,tokenUsage:{inputTokens:100,outputTokens:7,totalTokens:107,cachedInputTokens:0,cacheWriteInputTokens:null,reasoningOutputTokens:0}}}],platforms:[]}}));
 await page.goto('/agents');const card=page.locator('.agent-card').filter({hasText:'CLI resource fixture'});await expect(card).toContainText('Codex CLI JSON');await expect(card).toContainText('模拟事件（测试）');await expect(card).toContainText('原生会话状态：未知');await expect(card).toContainText('缓存读取：0');await expect(card).toContainText('缓存写入：未知');await expect(card).toContainText('Session 累计快照');await expect(card).toContainText('2000 ms');
});

test('resource center isolates global and project views, renders native fields and filters history',async({page})=>{
 const sample=(projectId:string)=>({sessionId:`session-${projectId}`,source:'codex-cli-json',interfaceVersion:'0.166.0',dataKind:'simulated',agentIds:['fixture-agent'],projectId,maefTaskIds:['TASK-RESOURCE'],observedAt:'2026-12-13T09:00:00Z',sourceAt:null,eventSource:'turn.completed',usageScope:'session_cumulative_snapshot',usage:{inputTokens:10,outputTokens:2,totalTokens:12,cachedInputTokens:0,cacheWriteInputTokens:null,reasoningOutputTokens:0},durationMs:1000,diagnostics:['simulated_data','optional_usage_missing'],stale:false,model:null,cost:null,recordId:projectId,decision:'accepted'});
 await page.route('**/api/resources*',async route=>{const q=new URL(route.request().url()).searchParams;const project=q.get('project_id')??'alpha';const rows=q.get('session_id')==='none'?[]:[sample(project)];await route.fulfill({json:{queriedAt:'2026-12-13T09:01:00Z',summary:{sessionCount:rows.length,knownSessionCount:0,unknownSessionCount:rows.length,inputTokens:null,outputTokens:null,totalTokens:null,cachedInputTokens:null,cacheWriteInputTokens:null,reasoningOutputTokens:null,coverage:'partial'},sessions:rows,history:rows,diagnostics:['partial_coverage']}})});
 await page.goto('/resources');await expect(page.getByRole('heading',{name:'已知累计快照合计'})).toBeVisible();await expect(page.locator('.resource-session')).toContainText('模拟数据（测试）');await page.getByRole('button',{name:'查看用量详情'}).click();await expect(page.locator('.resource-details')).toContainText('实际运行模型');await expect(page.locator('.resource-details')).toContainText('未知');await expect(page.locator('.resource-details')).toContainText('1,000 ms');await expect(page.locator('.resource-session')).toContainText('0');
 await page.getByLabel('Session ID',{exact:true}).fill('none');await page.getByRole('button',{name:'筛选资源'}).click();await expect(page.getByText('没有符合条件的资源记录。请确认 Session 已授权登记并已采集。')).toBeVisible();
 await page.goto('/projects/beta');await page.getByRole('button',{name:/资源统计/}).click();await expect(page.getByRole('heading',{name:'项目资源',exact:true})).toBeVisible();await expect(page.locator('.resource-session')).toContainText('session-beta');await expect(page.locator('.resource-session')).not.toContainText('session-alpha');
});

test('delegation preview requires explicit single confirmation and edits invalidate approval',async({page})=>{
 let launches=0;const agent={id:'exec-agent',name:'Codex fixture',platform:'codex',bindings:[{projectId:'alpha'}]};
 await page.route('**/api/delegations**',async route=>{const url=new URL(route.request().url());if(url.pathname.endsWith('/preview')){const b=route.request().postDataJSON();await route.fulfill({status:201,json:{id:'preview',confirmationToken:'fixture-token',state:'preview',preview:{...b,repository:'fixture/alpha',workspace:'/isolated/work',executor:'/fixed/codex',permission:'read-only',budgetEnforced:false,expiresAt:new Date(Date.now()+600000).toISOString()}}});return;}if(url.pathname.endsWith('/confirm')){launches++;await route.fulfill({json:{id:'preview',state:'running'}});return;}await route.fulfill({json:{runs:[],configuration:{enabled:true,executor:'/fixed/codex',permission:'read-only',budgetEnforced:false},projects,agents:[agent]}})});
 await page.goto('/delegations');await page.getByLabel('委派项目',{exact:true}).selectOption('alpha');await page.getByLabel('执行 Agent',{exact:true}).selectOption('exec-agent');await page.getByLabel('新执行目标名称').fill('模拟目标');await page.getByLabel('任务目标',{exact:true}).fill('模拟检查');await page.getByLabel('研发提示词',{exact:true}).fill('只读模拟');await page.getByRole('button',{name:'生成委派预览'}).click();const confirm=page.getByRole('button',{name:'确认授权并启动一次'});await expect(confirm).toBeDisabled();expect(launches).toBe(0);await page.getByRole('checkbox').check();await page.getByLabel('研发提示词',{exact:true}).fill('修改后的模拟');await expect(confirm).toHaveCount(0);await page.getByRole('button',{name:'生成委派预览'}).click();await expect(page.getByRole('checkbox')).not.toBeChecked();await page.getByRole('checkbox').check();await confirm.click();await expect.poll(()=>launches).toBe(1);await expect(confirm).toHaveCount(0);
});

test('Task / Run board shows project-scoped Core data and ignores stale refresh completion',async({page})=>{
 let taskCalls=0;let releaseOld:(()=>void)|undefined;let oldCompleted=false;
 await page.route('**/api/projects/beta/workspace-status',route=>route.fulfill({json:{status:'unavailable',projectId:'beta',repository:'fixture/beta',workspace:null,fetchedAt:'2026-12-28T00:00:00Z'}}));
 await page.route('**/api/v1/projects/beta/goal-tree/progress',route=>route.fulfill({json:{tree:[]}}));
 await page.route('**/api/v1/projects/beta/tasks*',async route=>{
  taskCalls++;const requestNo=taskCalls;const title=requestNo===1?'stale task':'current task';
  if(requestNo===1) await new Promise<void>(resolve=>{releaseOld=resolve});
  await route.fulfill({json:{tasks:[{id:`task-${requestNo}`,projectId:'beta',status:'in_progress',aggregateVersion:2,versionNo:1,title,description:'fixture',priority:'normal',goalLinks:[],requirementLinks:[],updatedAt:'2026-12-28T00:00:00Z'}],total:1,nextOffset:null}});
  if(requestNo===1)oldCompleted=true;
 });
 await page.route('**/api/v1/projects/beta/runs*',route=>route.fulfill({json:{runs:[{id:'run-current',projectId:'beta',taskId:'task-2',planId:'plan-2',status:'running',aggregateVersion:3,createdAt:'2026-12-28T00:00:00Z',updatedAt:'2026-12-28T00:00:01Z',transitions:[{aggregateVersion:2,fromStatus:'created',toStatus:'prepared',actorId:'principal-1',payload:{schema_version:1},createdAt:'2026-12-28T00:00:00Z'},{aggregateVersion:3,fromStatus:'prepared',toStatus:'running',actorId:'principal-1',payload:{schema_version:1},createdAt:'2026-12-28T00:00:01Z'}]}],total:1,nextOffset:null}}));
 routeRunHistory(page,'run-current',[],{},[{aggregateVersion:2,fromStatus:'created',toStatus:'prepared',actorId:'principal-1',payload:{schema_version:1},createdAt:'2026-12-28T00:00:00Z'},{aggregateVersion:3,fromStatus:'prepared',toStatus:'running',actorId:'principal-1',payload:{schema_version:1},createdAt:'2026-12-28T00:00:01Z'}]);
 await page.route('**/api/v1/projects/beta/execution-plans/plan-2',route=>route.fulfill({json:{id:'plan-2',projectId:'beta',taskId:'task-2',taskVersionId:'task-version-1',taskVersionNo:1,taskVersionHash:'abc',snapshot:{task:{acceptanceCriteria:{schema_version:1}},source:{baseSha:null},execution:{providerRef:null,profileRef:null,runtimeRef:null,workspaceRef:null,providerCapability:'unknown'},permissions:{schema_version:1},budget:{schema_version:1},context:{schema_version:1}},contentHash:'plan-hash',createdAt:'2026-12-28T00:00:00Z'}}));
 await page.route('**/api/v1/projects/beta/tasks/task-2',route=>route.fulfill({json:{id:'task-2',projectId:'beta',status:'in_progress',currentVersionId:'task-version-2',aggregateVersion:2,versionNo:2,title:'current task',description:'Task description',priority:'normal',scope:{area:'UI'},definitionOfDone:{items:['board shown']},acceptanceCriteria:{criteria:['read only']},goalLinks:[],requirementLinks:[],contentHash:'abc',updatedAt:'2026-12-28T00:00:00Z'}}));
 await page.route('**/api/v1/projects/beta/tasks/task-2/versions',route=>route.fulfill({json:{versions:[{id:'task-version-1',taskId:'task-2',versionNo:1,title:'Initial task title',description:'Initial description',workType:'engineering',priority:'normal',scope:{schema_version:1,area:'Core'},definitionOfDone:{schema_version:1,items:['initial']},acceptanceCriteria:{schema_version:1,criteria:['initial review']},goalLinks:[],requirementLinks:[],contentHash:'initial-hash',createdAt:'2026-12-27T00:00:00Z'},{id:'task-version-2',taskId:'task-2',versionNo:2,title:'current task',description:'Task description',workType:'engineering',priority:'high',scope:{schema_version:1,area:'UI'},definitionOfDone:{schema_version:1,items:['board shown']},acceptanceCriteria:{schema_version:1,criteria:['read only']},goalLinks:[],requirementLinks:[],contentHash:'abc',createdAt:'2026-12-28T00:00:00Z'}]}}));
 await page.route('**/api/v1/projects/beta/aggregates/Task/task-2/events*',route=>route.fulfill({json:{events:[{eventId:'task-event-2',projectId:'beta',aggregateType:'Task',aggregateId:'task-2',aggregateVersion:2,eventType:'TaskStatusChanged',actor:{type:'principal',id:'principal-1'},occurredAt:'2026-12-28T00:00:01.000Z',payload:{schema_version:1,from:'ready',to:'in_progress'}},{eventId:'task-event-1',projectId:'beta',aggregateType:'Task',aggregateId:'task-2',aggregateVersion:1,eventType:'TaskCreated',actor:{type:'principal',id:'principal-1'},occurredAt:'2026-12-28T00:00:00.000Z',payload:{schema_version:1}}],total:2,nextOffset:null}}));
 await page.route('**/api/v1/projects/beta/tasks/task-2/dependencies',route=>route.fulfill({json:{taskVersion:2,dependencies:[{id:'edge-1',projectId:'beta',prerequisiteTaskId:'task-prereq',condition:'ready',prerequisiteStatus:'approved',satisfied:true,createdAt:'2026-12-28T00:00:00Z'}]}}));
 await page.goto('/projects/beta');
 await page.getByRole('button',{name:/Task \/ Run/}).click();
 await expect(page.getByText('正在读取 Goal、Task 与 Run…')).toBeVisible();
 await page.getByRole('button',{name:'刷新',exact:true}).click();
 await expect(page.getByText('current task',{exact:true})).toHaveCount(2);
 await expect(page.getByText('running · Run run-current · version 3',{exact:true})).toBeVisible();
 releaseOld?.();
 await expect.poll(()=>taskCalls).toBe(2);
 await expect.poll(()=>oldCompleted).toBe(true);
 await expect(page.getByText('stale task',{exact:true})).toHaveCount(0);
 await expect(page.getByText('current task',{exact:true})).toHaveCount(2);
 await expect(page.getByText(/Task 状态不代表 Goal 已验收/)).toBeVisible();
 await page.getByRole('button',{name:/task-2/}).first().click();
 await expect(page.getByRole('dialog',{name:'Task 详情'})).toBeVisible();
 await expect(page.getByText('Task description',{exact:true})).toHaveCount(2);
 await expect(page.getByText(/版本 2 · 当前版本 · current task/)).toBeVisible();await expect(page.getByText(/版本 1 · Initial task title/)).toBeVisible();
 await expect(page.getByRole('heading',{name:'Task 活动历史'})).toBeVisible();await expect(page.getByText('TaskStatusChanged · v2',{exact:true})).toBeVisible();await expect(page.getByText('TaskCreated · v1',{exact:true})).toBeVisible();
 await expect(page.getByTestId('task-activity-list').locator('article').nth(0)).toContainText('TaskStatusChanged · v2');await expect(page.getByTestId('task-activity-list').locator('article').nth(1)).toContainText('TaskCreated · v1');
 await expect(page.getByText('ready · approved · 已满足',{exact:true})).toBeVisible();
 await page.getByRole('button',{name:'关闭'}).click();
 await page.getByRole('button',{name:/running · Run run-current/}).click();
 await expect(page.getByRole('dialog',{name:'Run 详情'})).toBeVisible();
 await expect(page.getByText('prepared → running',{exact:true})).toBeVisible();
});

test('Task / Run board distinguishes Core read failure from a confirmed empty result',async({page})=>{
 let taskCalls=0;
 await page.route('**/api/projects/beta/workspace-status',route=>route.fulfill({json:{status:'unavailable',projectId:'beta',repository:'fixture/beta',workspace:null,fetchedAt:'2026-12-28T00:00:00Z'}}));
 await page.route('**/api/v1/projects/beta/goal-tree/progress',route=>route.fulfill({json:{tree:[]}}));
 await page.route('**/api/v1/projects/beta/tasks*',async route=>{taskCalls++;if(taskCalls===1)await route.fulfill({status:503,json:{error:{message:'Core unavailable'}}});else await route.fulfill({json:{tasks:[],total:0,nextOffset:null}})});
 await page.route('**/api/v1/projects/beta/runs*',route=>route.fulfill({json:{runs:[],total:0,nextOffset:null}}));
 await page.goto('/projects/beta');await page.getByRole('button',{name:/Task \/ Run/}).click();
 await expect(page.getByRole('alert')).toContainText('Core unavailable');
 await page.getByRole('button',{name:'刷新',exact:true}).click();
 await expect(page.getByText('此项目还没有 AECC Goal、Task 或 Run 记录。',{exact:true})).toBeVisible();
});

test('Task detail rejects definition versions belonging to another Task',async({page})=>{
 await page.route('**/api/projects/beta/workspace-status',route=>route.fulfill({json:{status:'unavailable',projectId:'beta',repository:'fixture/beta',workspace:null,fetchedAt:'2026-12-28T00:00:00Z'}}));
 await page.route('**/api/v1/projects/beta/goal-tree/progress',route=>route.fulfill({json:{tree:[]}}));
 await page.route('**/api/v1/projects/beta/tasks*',route=>route.fulfill({json:{tasks:[{id:'task-history',projectId:'beta',status:'ready',currentVersionId:'version-current',aggregateVersion:1,versionNo:1,title:'Task history scope',description:'fixture',priority:'normal',scope:{},definitionOfDone:{},acceptanceCriteria:{},goalLinks:[],requirementLinks:[],contentHash:'current',updatedAt:'2026-12-28T00:00:00Z'}],total:1,nextOffset:null}}));
 await page.route('**/api/v1/projects/beta/runs*',route=>route.fulfill({json:{runs:[],total:0,nextOffset:null}}));
 await page.route('**/api/v1/projects/beta/tasks/task-history',route=>route.fulfill({json:{id:'task-history',projectId:'beta',status:'ready',currentVersionId:'version-current',aggregateVersion:1,versionNo:1,title:'Task history scope',description:'fixture',priority:'normal',scope:{},definitionOfDone:{},acceptanceCriteria:{},goalLinks:[],requirementLinks:[],contentHash:'current',updatedAt:'2026-12-28T00:00:00Z'}}));
 await page.route('**/api/v1/projects/beta/tasks/task-history/dependencies',route=>route.fulfill({json:{taskVersion:1,dependencies:[]}}));
 await page.route('**/api/v1/projects/beta/tasks/task-history/versions',route=>route.fulfill({json:{versions:[{id:'wrong-version',taskId:'other-task',versionNo:1,title:'Wrong task',description:'fixture',workType:'engineering',priority:'normal',scope:{},definitionOfDone:{},acceptanceCriteria:{},goalLinks:[],requirementLinks:[],contentHash:'wrong',createdAt:'2026-12-28T00:00:00Z'}]}}));
 await page.route('**/api/v1/projects/beta/aggregates/Task/task-history/events*',route=>route.fulfill({json:{events:[],total:0,nextOffset:null}}));
 await page.goto('/projects/beta');await page.getByRole('button',{name:/Task \/ Run/}).click();await page.getByRole('button',{name:/task-history/}).click();
 await expect(page.getByRole('alert')).toContainText('Task 详情项目、依赖、版本或活动历史范围不匹配');
});

test('Task detail rejects activity events outside its project and aggregate identity',async({page})=>{
 await page.route('**/api/projects/beta/workspace-status',route=>route.fulfill({json:{status:'unavailable',projectId:'beta',repository:'fixture/beta',workspace:null,fetchedAt:'2026-12-28T00:00:00Z'}}));
 await page.route('**/api/v1/projects/beta/goal-tree/progress',route=>route.fulfill({json:{tree:[]}}));
 const task={id:'task-events',projectId:'beta',status:'ready',currentVersionId:'version-events',aggregateVersion:1,versionNo:1,title:'Task event scope',description:'fixture',priority:'normal',scope:{},definitionOfDone:{},acceptanceCriteria:{},goalLinks:[],requirementLinks:[],contentHash:'current',updatedAt:'2026-12-28T00:00:00Z'};
 await page.route('**/api/v1/projects/beta/tasks*',route=>route.fulfill({json:{tasks:[task],total:1,nextOffset:null}}));
 await page.route('**/api/v1/projects/beta/runs*',route=>route.fulfill({json:{runs:[],total:0,nextOffset:null}}));
 await page.route('**/api/v1/projects/beta/tasks/task-events',route=>route.fulfill({json:task}));
 await page.route('**/api/v1/projects/beta/tasks/task-events/dependencies',route=>route.fulfill({json:{taskVersion:1,dependencies:[]}}));
 await page.route('**/api/v1/projects/beta/tasks/task-events/versions',route=>route.fulfill({json:{versions:[{id:'version-events',taskId:'task-events',versionNo:1,title:'Task event scope',description:'fixture',workType:'engineering',priority:'normal',scope:{},definitionOfDone:{},acceptanceCriteria:{},goalLinks:[],requirementLinks:[],contentHash:'current',createdAt:'2026-12-28T00:00:00Z'}]}}));
 await page.route('**/api/v1/projects/beta/aggregates/Task/task-events/events*',route=>route.fulfill({json:{events:[{eventId:'wrong-event',projectId:'beta',aggregateType:'Task',aggregateId:'other-task',aggregateVersion:1,eventType:'TaskCreated',actor:{type:'principal',id:'principal-1'},occurredAt:'2026-12-28T00:00:00Z',payload:{schema_version:1}}],total:1,nextOffset:null}}));
 await page.goto('/projects/beta');await page.getByRole('button',{name:/Task \/ Run/}).click();await page.getByRole('button',{name:/task-events/}).click();
 await expect(page.getByRole('alert')).toContainText('Task 详情项目、依赖、版本或活动历史范围不匹配');
});

test('Task detail summarizes unsatisfied dependencies and the recorded blocker reason',async({page})=>{
 await page.route('**/api/projects/beta/workspace-status',route=>route.fulfill({json:{status:'unavailable',projectId:'beta',repository:'fixture/beta',workspace:null,fetchedAt:'2026-12-28T00:00:00Z'}}));
 await page.route('**/api/v1/projects/beta/goal-tree/progress',route=>route.fulfill({json:{tree:[]}}));
 const task={id:'task-blocked',projectId:'beta',status:'blocked',currentVersionId:'version-blocked',aggregateVersion:3,versionNo:1,title:'Blocked task',description:'fixture',priority:'normal',scope:{},definitionOfDone:{},acceptanceCriteria:{},goalLinks:[],requirementLinks:[],contentHash:'current',updatedAt:'2026-12-28T00:00:00Z'};
 await page.route('**/api/v1/projects/beta/tasks*',route=>route.fulfill({json:{tasks:[task],total:1,nextOffset:null}}));
 await page.route('**/api/v1/projects/beta/runs*',route=>route.fulfill({json:{runs:[],total:0,nextOffset:null}}));
 await page.route('**/api/v1/projects/beta/tasks/task-blocked',route=>route.fulfill({json:task}));
 await page.route('**/api/v1/projects/beta/tasks/task-blocked/dependencies',route=>route.fulfill({json:{taskVersion:2,dependencies:[{id:'blocker-edge',projectId:'beta',prerequisiteTaskId:'task-prerequisite',condition:'approved',prerequisiteStatus:'proposed',satisfied:false,createdAt:'2026-12-28T00:00:00Z'}]}}));
 await page.route('**/api/v1/projects/beta/tasks/task-blocked/versions',route=>route.fulfill({json:{versions:[{id:'version-blocked',taskId:'task-blocked',versionNo:1,title:'Blocked task',description:'fixture',workType:'engineering',priority:'normal',scope:{},definitionOfDone:{},acceptanceCriteria:{},goalLinks:[],requirementLinks:[],contentHash:'current',createdAt:'2026-12-28T00:00:00Z'}]}}));
 await page.route('**/api/v1/projects/beta/aggregates/Task/task-blocked/events*',route=>route.fulfill({json:{events:[{eventId:'blocked-event-current',projectId:'beta',aggregateType:'Task',aggregateId:'task-blocked',aggregateVersion:3,eventType:'TaskStatusChanged',actor:{type:'principal',id:'principal-1'},occurredAt:'2026-12-28T00:00:02.000Z',payload:{schema_version:1,previousStatus:'ready',status:'blocked',reason:'Waiting for current approval'}},{eventId:'blocked-event-old',projectId:'beta',aggregateType:'Task',aggregateId:'task-blocked',aggregateVersion:2,eventType:'TaskStatusChanged',actor:{type:'principal',id:'principal-1'},occurredAt:'2026-12-28T00:00:01.000Z',payload:{schema_version:1,previousStatus:'ready',status:'blocked',reason:'Outdated blocker reason'}}],total:3,nextOffset:null}}));
 await page.goto('/projects/beta');await page.getByRole('button',{name:/Task \/ Run/}).click();await page.getByRole('button',{name:/task-blocked/}).click();
 await expect(page.getByRole('heading',{name:'Task Blockers'})).toBeVisible();await expect(page.getByText(/前置 Task：task-prerequisite · 当前状态 proposed · 要求 approved/)).toBeVisible();await expect(page.getByText('记录原因：Waiting for current approval')).toBeVisible();await expect(page.getByText('记录原因：Outdated blocker reason',{exact:true})).toHaveCount(0);
});

test('Task detail does not reuse an older blocker reason after a newer blocked event',async({page})=>{
 await page.route('**/api/projects/beta/workspace-status',route=>route.fulfill({json:{status:'unavailable',projectId:'beta',repository:'fixture/beta',workspace:null,fetchedAt:'2026-12-28T00:00:00Z'}}));
 await page.route('**/api/v1/projects/beta/goal-tree/progress',route=>route.fulfill({json:{tree:[]}}));
 const task={id:'task-blocked-no-reason',projectId:'beta',status:'blocked',currentVersionId:'version-no-reason',aggregateVersion:3,versionNo:1,title:'Blocked without reason',description:'fixture',priority:'normal',scope:{},definitionOfDone:{},acceptanceCriteria:{},goalLinks:[],requirementLinks:[],contentHash:'current',updatedAt:'2026-12-28T00:00:00Z'};
 await page.route('**/api/v1/projects/beta/tasks*',route=>route.fulfill({json:{tasks:[task],total:1,nextOffset:null}}));await page.route('**/api/v1/projects/beta/runs*',route=>route.fulfill({json:{runs:[],total:0,nextOffset:null}}));
 await page.route('**/api/v1/projects/beta/tasks/task-blocked-no-reason',route=>route.fulfill({json:task}));await page.route('**/api/v1/projects/beta/tasks/task-blocked-no-reason/dependencies',route=>route.fulfill({json:{taskVersion:3,dependencies:[]}}));
 await page.route('**/api/v1/projects/beta/tasks/task-blocked-no-reason/versions',route=>route.fulfill({json:{versions:[{id:'version-no-reason',taskId:'task-blocked-no-reason',versionNo:1,title:'Blocked without reason',description:'fixture',workType:'engineering',priority:'normal',scope:{},definitionOfDone:{},acceptanceCriteria:{},goalLinks:[],requirementLinks:[],contentHash:'current',createdAt:'2026-12-28T00:00:00Z'}]}}));
 await page.route('**/api/v1/projects/beta/aggregates/Task/task-blocked-no-reason/events*',route=>route.fulfill({json:{events:[{eventId:'blocked-current',projectId:'beta',aggregateType:'Task',aggregateId:'task-blocked-no-reason',aggregateVersion:3,eventType:'TaskStatusChanged',actor:{type:'principal',id:'principal-1'},occurredAt:'2026-12-28T00:00:02.000Z',payload:{schema_version:1,previousStatus:'ready',status:'blocked'}},{eventId:'blocked-old',projectId:'beta',aggregateType:'Task',aggregateId:'task-blocked-no-reason',aggregateVersion:2,eventType:'TaskStatusChanged',actor:{type:'principal',id:'principal-1'},occurredAt:'2026-12-28T00:00:01.000Z',payload:{schema_version:1,previousStatus:'ready',status:'blocked',reason:'Old reason'}}],total:3,nextOffset:null}}));
 await page.goto('/projects/beta');await page.getByRole('button',{name:/Task \/ Run/}).click();await page.getByRole('button',{name:/task-blocked-no-reason/}).click();
 await expect(page.getByText('Task 状态为 blocked，但没有记录具体阻塞原因。')).toBeVisible();await expect(page.getByText('记录原因：Old reason',{exact:true})).toHaveCount(0);
});

test('Task activity loads older event pages without duplicating or reordering history',async({page})=>{
 await page.route('**/api/projects/beta/workspace-status',route=>route.fulfill({json:{status:'unavailable',projectId:'beta',repository:'fixture/beta',workspace:null,fetchedAt:'2026-12-28T00:00:00Z'}}));
 await page.route('**/api/v1/projects/beta/goal-tree/progress',route=>route.fulfill({json:{tree:[]}}));
 const task={id:'task-paged-events',projectId:'beta',status:'ready',currentVersionId:'version-paged',aggregateVersion:101,versionNo:1,title:'Paged task history',description:'fixture',priority:'normal',scope:{},definitionOfDone:{},acceptanceCriteria:{},goalLinks:[],requirementLinks:[],contentHash:'current',updatedAt:'2026-12-28T00:00:00Z'};
 await page.route('**/api/v1/projects/beta/tasks*',route=>route.fulfill({json:{tasks:[task],total:1,nextOffset:null}}));await page.route('**/api/v1/projects/beta/runs*',route=>route.fulfill({json:{runs:[],total:0,nextOffset:null}}));
 await page.route('**/api/v1/projects/beta/tasks/task-paged-events',route=>route.fulfill({json:task}));await page.route('**/api/v1/projects/beta/tasks/task-paged-events/dependencies',route=>route.fulfill({json:{taskVersion:101,dependencies:[]}}));
 await page.route('**/api/v1/projects/beta/tasks/task-paged-events/versions',route=>route.fulfill({json:{versions:[{id:'version-paged',taskId:'task-paged-events',versionNo:1,title:'Paged task history',description:'fixture',workType:'engineering',priority:'normal',scope:{},definitionOfDone:{},acceptanceCriteria:{},goalLinks:[],requirementLinks:[],contentHash:'current',createdAt:'2026-12-28T00:00:00Z'}]}}));
 await page.route('**/api/v1/projects/beta/aggregates/Task/task-paged-events/events*',route=>{const offset=Number(new URL(route.request().url()).searchParams.get('offset')||0);return route.fulfill({json:offset===0?{events:[{eventId:'event-new',projectId:'beta',aggregateType:'Task',aggregateId:'task-paged-events',aggregateVersion:101,eventType:'TaskStatusChanged',actor:{type:'principal',id:'principal-1'},occurredAt:'2026-12-28T00:00:02.000Z',payload:{schema_version:1,status:'ready'}}],offset:0,total:102,nextOffset:100}:{events:[{eventId:'event-new',projectId:'beta',aggregateType:'Task',aggregateId:'task-paged-events',aggregateVersion:100,eventType:'DuplicateEvent',actor:{type:'principal',id:'principal-1'},occurredAt:'2026-12-28T00:00:01.000Z',payload:{schema_version:1}},{eventId:'event-old',projectId:'beta',aggregateType:'Task',aggregateId:'task-paged-events',aggregateVersion:1,eventType:'TaskCreated',actor:{type:'principal',id:'principal-1'},occurredAt:'2026-12-28T00:00:00.000Z',payload:{schema_version:1}}],offset:100,total:102,nextOffset:null}})});
 await page.goto('/projects/beta');await page.getByRole('button',{name:/Task \/ Run/}).click();await page.getByRole('button',{name:/task-paged-events/}).click();
 const history=page.getByTestId('task-activity-list');await expect(history.locator('article')).toHaveCount(1);await page.getByRole('button',{name:'加载更早事件'}).click();await expect(history.locator('article')).toHaveCount(2);await expect(history.locator('article').nth(0)).toContainText('TaskStatusChanged · v101');await expect(history.locator('article').nth(1)).toContainText('TaskCreated · v1');await expect(page.getByRole('button',{name:'加载更早事件'})).toHaveCount(0);
});

test('Task activity rejects an incorrect page offset and allows retry',async({page})=>{
 await page.route('**/api/projects/beta/workspace-status',route=>route.fulfill({json:{status:'unavailable',projectId:'beta',repository:'fixture/beta',workspace:null,fetchedAt:'2026-12-28T00:00:00Z'}}));await page.route('**/api/v1/projects/beta/goal-tree/progress',route=>route.fulfill({json:{tree:[]}}));
 const task={id:'task-offset-check',projectId:'beta',status:'ready',currentVersionId:'version-offset',aggregateVersion:2,versionNo:1,title:'Offset checked',description:'fixture',priority:'normal',scope:{},definitionOfDone:{},acceptanceCriteria:{},goalLinks:[],requirementLinks:[],contentHash:'current',updatedAt:'2026-12-28T00:00:00Z'};
 await page.route('**/api/v1/projects/beta/tasks*',route=>route.fulfill({json:{tasks:[task],total:1,nextOffset:null}}));await page.route('**/api/v1/projects/beta/runs*',route=>route.fulfill({json:{runs:[],total:0,nextOffset:null}}));await page.route('**/api/v1/projects/beta/tasks/task-offset-check',route=>route.fulfill({json:task}));
 await page.route('**/api/v1/projects/beta/tasks/task-offset-check/dependencies',route=>route.fulfill({json:{taskVersion:2,dependencies:[]}}));await page.route('**/api/v1/projects/beta/tasks/task-offset-check/versions',route=>route.fulfill({json:{versions:[{id:'version-offset',taskId:'task-offset-check',versionNo:1,title:'Offset checked',description:'fixture',workType:'engineering',priority:'normal',scope:{},definitionOfDone:{},acceptanceCriteria:{},goalLinks:[],requirementLinks:[],contentHash:'current',createdAt:'2026-12-28T00:00:00Z'}]}}));
 let olderCalls=0;await page.route('**/api/v1/projects/beta/aggregates/Task/task-offset-check/events*',route=>{const offset=Number(new URL(route.request().url()).searchParams.get('offset')||0);if(offset===0)return route.fulfill({json:{events:[{eventId:'offset-new',projectId:'beta',aggregateType:'Task',aggregateId:'task-offset-check',aggregateVersion:2,eventType:'TaskStatusChanged',actor:{type:'principal',id:'principal-1'},occurredAt:'2026-12-28T00:00:01.000Z',payload:{schema_version:1,status:'ready'}}],offset:0,total:2,nextOffset:1}});olderCalls++;return route.fulfill({json:{events:[{eventId:'offset-old',projectId:'beta',aggregateType:'Task',aggregateId:'task-offset-check',aggregateVersion:1,eventType:'TaskCreated',actor:{type:'principal',id:'principal-1'},occurredAt:'2026-12-28T00:00:00.000Z',payload:{schema_version:1}}],offset:olderCalls===1?2:1,total:2,nextOffset:null}})});
 await page.goto('/projects/beta');await page.getByRole('button',{name:/Task \/ Run/}).click();await page.getByRole('button',{name:/task-offset-check/}).click();await page.getByRole('button',{name:'加载更早事件'}).click();await expect(page.getByRole('alert')).toContainText('Task 活动历史分页范围不匹配');await expect(page.getByTestId('task-activity-list').locator('article')).toHaveCount(1);
 await page.getByRole('button',{name:'加载更早事件'}).click();await expect(page.getByTestId('task-activity-list').locator('article')).toHaveCount(2);await expect(page.getByRole('alert')).toHaveCount(0);
});

test('closing Task details fences a pending older activity page',async({page})=>{
 await page.route('**/api/projects/beta/workspace-status',route=>route.fulfill({json:{status:'unavailable',projectId:'beta',repository:'fixture/beta',workspace:null,fetchedAt:'2026-12-28T00:00:00Z'}}));await page.route('**/api/v1/projects/beta/goal-tree/progress',route=>route.fulfill({json:{tree:[]}}));
 const task={id:'task-stale-page',projectId:'beta',status:'ready',currentVersionId:'version-stale-page',aggregateVersion:2,versionNo:1,title:'Stale page',description:'fixture',priority:'normal',scope:{},definitionOfDone:{},acceptanceCriteria:{},goalLinks:[],requirementLinks:[],contentHash:'current',updatedAt:'2026-12-28T00:00:00Z'};
 await page.route('**/api/v1/projects/beta/tasks*',route=>route.fulfill({json:{tasks:[task],total:1,nextOffset:null}}));await page.route('**/api/v1/projects/beta/runs*',route=>route.fulfill({json:{runs:[],total:0,nextOffset:null}}));await page.route('**/api/v1/projects/beta/tasks/task-stale-page',route=>route.fulfill({json:task}));
 await page.route('**/api/v1/projects/beta/tasks/task-stale-page/dependencies',route=>route.fulfill({json:{taskVersion:2,dependencies:[]}}));await page.route('**/api/v1/projects/beta/tasks/task-stale-page/versions',route=>route.fulfill({json:{versions:[{id:'version-stale-page',taskId:'task-stale-page',versionNo:1,title:'Stale page',description:'fixture',workType:'engineering',priority:'normal',scope:{},definitionOfDone:{},acceptanceCriteria:{},goalLinks:[],requirementLinks:[],contentHash:'current',createdAt:'2026-12-28T00:00:00Z'}]}}));
 let releasePage:()=>void=()=>{};let pageStarted:()=>void=()=>{};const olderPageStarted=new Promise<void>(resolve=>{pageStarted=resolve});const releaseOlderPage=new Promise<void>(resolve=>{releasePage=resolve});
 await page.route('**/api/v1/projects/beta/aggregates/Task/task-stale-page/events*',async route=>{const offset=Number(new URL(route.request().url()).searchParams.get('offset')||0);if(offset===0)return route.fulfill({json:{events:[{eventId:'stale-new',projectId:'beta',aggregateType:'Task',aggregateId:'task-stale-page',aggregateVersion:2,eventType:'TaskStatusChanged',actor:{type:'principal',id:'principal-1'},occurredAt:'2026-12-28T00:00:01.000Z',payload:{schema_version:1,status:'ready'}}],offset:0,total:2,nextOffset:1}});pageStarted();await releaseOlderPage;await route.fulfill({json:{events:[{eventId:'stale-old',projectId:'beta',aggregateType:'Task',aggregateId:'task-stale-page',aggregateVersion:1,eventType:'TaskCreated',actor:{type:'principal',id:'principal-1'},occurredAt:'2026-12-28T00:00:00.000Z',payload:{schema_version:1}}],offset:1,total:2,nextOffset:null}})});
 await page.goto('/projects/beta');await page.getByRole('button',{name:/Task \/ Run/}).click();await page.getByRole('button',{name:/task-stale-page/}).click();await page.getByRole('button',{name:'加载更早事件'}).click();await olderPageStarted;await page.getByRole('button',{name:'关闭'}).click();releasePage();await expect(page.getByRole('dialog',{name:'Task 详情'})).toHaveCount(0);
});

test('Task / Run board loads additional project-scoped pages until Core reports no next offset',async({page})=>{
 const task=(id:string,title:string)=>({id,projectId:'beta',status:'ready',aggregateVersion:1,versionNo:1,title,description:'fixture',priority:'normal',scope:{},definitionOfDone:{},acceptanceCriteria:{},goalLinks:[],requirementLinks:[],contentHash:'fixture',updatedAt:'2026-12-28T00:00:00Z'});
 const run=(id:string,taskId:string)=>({id,projectId:'beta',taskId,planId:`plan-${id}`,status:'prepared',aggregateVersion:2,createdAt:'2026-12-28T00:00:00Z',updatedAt:'2026-12-28T00:00:01Z',transitions:[]});
 await page.route('**/api/projects/beta/workspace-status',route=>route.fulfill({json:{status:'unavailable',projectId:'beta',repository:'fixture/beta',workspace:null,fetchedAt:'2026-12-28T00:00:00Z'}}));
 await page.route('**/api/v1/projects/beta/goal-tree/progress',route=>route.fulfill({json:{tree:[]}}));
 await page.route('**/api/v1/projects/beta/tasks*',route=>{const offset=new URL(route.request().url()).searchParams.get('offset');return route.fulfill({json:{tasks:[task(offset==='100'?'task-2':'task-1',offset==='100'?'Second Task':'First Task')],total:101,nextOffset:offset==='100'?null:100}})});
 await page.route('**/api/v1/projects/beta/runs*',route=>{const offset=new URL(route.request().url()).searchParams.get('offset');return route.fulfill({json:{runs:[run(offset==='100'?'run-2':'run-1',offset==='100'?'task-2':'task-1')],total:101,nextOffset:offset==='100'?null:100}})});
 await page.goto('/projects/beta');await page.getByRole('button',{name:/Task \/ Run/}).click();
 await expect(page.getByRole('button',{name:/task-1 · ready First Task/})).toBeVisible();
 await page.getByRole('button',{name:'加载更多 Task'}).click();await expect(page.getByRole('button',{name:/task-2 · ready Second Task/})).toBeVisible();
 await expect(page.getByRole('button',{name:'加载更多 Task'})).toHaveCount(0);
 await expect(page.getByText(/Run 1 \/ 101 项/)).toBeVisible();await page.getByRole('button',{name:'加载更多 Run'}).click();
 await expect(page.getByText('Run run-2',{exact:false})).toBeVisible();await expect(page.getByRole('button',{name:'加载更多 Run'})).toHaveCount(0);
});

test('Task status filter applies to project Task pages and Goal tree items while preserving aggregate progress',async({page})=>{
 const progress={totalTasks:3,completedTasks:1,activeTasks:1,blockedTasks:1,failedTasks:0,reconciliationRequiredTasks:0,cancelledTasks:0,proposedTasks:0,blockingTaskIds:['task-blocked']};
 const goal={id:'goal-filter',projectId:'beta',parentGoalId:null,title:'Filter Goal',kind:'Stage',executionStatus:'in_progress',maturity:'developing',aggregateVersion:1,siblingOrder:0,children:[],progress:{direct:progress,subtree:progress}};
 const tasks=[
  {id:'task-ready',projectId:'beta',status:'ready',aggregateVersion:1,versionNo:1,title:'Ready Task',description:'fixture',priority:'normal',scope:{},definitionOfDone:{},acceptanceCriteria:{},goalLinks:[{goalId:'goal-filter',relation:'supports'}],requirementLinks:[],contentHash:'ready',updatedAt:'2026-12-28T00:00:00Z'},
  {id:'task-blocked',projectId:'beta',status:'blocked',aggregateVersion:2,versionNo:1,title:'Blocked Task',description:'fixture',priority:'high',scope:{},definitionOfDone:{},acceptanceCriteria:{},goalLinks:[{goalId:'goal-filter',relation:'supports'}],requirementLinks:[],contentHash:'blocked',updatedAt:'2026-12-28T00:00:01Z'},
  {id:'task-done',projectId:'beta',status:'completed',aggregateVersion:3,versionNo:1,title:'Completed Task',description:'fixture',priority:'normal',scope:{},definitionOfDone:{},acceptanceCriteria:{},goalLinks:[],requirementLinks:[],contentHash:'done',updatedAt:'2026-12-28T00:00:02Z'}
 ];
 const requestedStatuses:string[]=[];
 await page.route('**/api/projects/beta/workspace-status',route=>route.fulfill({json:{status:'unavailable',projectId:'beta',repository:'fixture/beta',workspace:null,fetchedAt:'2026-12-28T00:00:00Z'}}));
 await page.route('**/api/v1/projects/beta/goal-tree/progress',route=>route.fulfill({json:{tree:[goal]}}));
 await page.route('**/api/v1/projects/beta/tasks*',route=>{const url=new URL(route.request().url());const status=url.searchParams.get('status')||'';requestedStatuses.push(status);const filtered=status?tasks.filter(task=>task.status===status):tasks;return route.fulfill({json:{tasks:filtered,total:filtered.length,nextOffset:null}})});
 await page.route('**/api/v1/projects/beta/runs*',route=>route.fulfill({json:{runs:[],total:0,nextOffset:null}}));
 await page.goto('/projects/beta');await page.getByRole('button',{name:/Task \/ Run/}).click();
 await expect(page.getByText('Ready Task',{exact:true})).toBeVisible();await expect(page.getByText('Blocked Task',{exact:true})).toBeVisible();
 await page.getByLabel('Task 状态筛选').selectOption('blocked');
 await expect(page.getByText('Blocked Task',{exact:true})).toBeVisible();await expect(page.getByText('Ready Task',{exact:true})).toHaveCount(0);await expect(page.getByText('Completed Task',{exact:true})).toHaveCount(0);
 await expect(page.getByText(/Task 1 \/ 1 项/)).toBeVisible();await expect(page.getByText(/本级 Task 1\/3 完成 · 子树 1\/3/)).toBeVisible();
 expect(requestedStatuses).toContain('blocked');await expect(page.getByText('状态筛选只影响 Task 条目；Goal 进度仍按全部关联 Task 统计。',{exact:true})).toBeVisible();
});

test('Run details show the project-scoped immutable ExecutionPlan snapshot',async({page})=>{
 const run={id:'run-plan-1',projectId:'beta',taskId:'task-plan-1',planId:'plan-1',status:'prepared',aggregateVersion:2,createdAt:'2026-12-28T00:00:00Z',updatedAt:'2026-12-28T00:00:01Z',transitions:[{aggregateVersion:2,fromStatus:'created',toStatus:'prepared',actorId:'principal-1',payload:{schema_version:1,baseSha:'b'.repeat(40)},createdAt:'2026-12-28T00:00:01Z'}]};
 const plan={id:'plan-1',projectId:'beta',taskId:'task-plan-1',taskVersionId:'task-version-7',taskVersionNo:7,taskVersionHash:'a'.repeat(64),snapshot:{schema_version:1,task:{acceptanceCriteria:{schema_version:1,criteria:['review'] }},source:{baseSha:'c'.repeat(40)},execution:{providerRef:'provider-codex',profileRef:'profile-review',runtimeRef:'runtime-local',workspaceRef:'workspace-task-1',providerCapability:'unknown'},permissions:{schema_version:1,scopes:['read-repo']},budget:{schema_version:1,limits:{tokens:1000}},context:{schema_version:1,refs:['evidence-1']}},contentHash:'d'.repeat(64),createdAt:'2026-12-28T00:00:00Z'};
 await page.route('**/api/projects/beta/workspace-status',route=>route.fulfill({json:{status:'unavailable',projectId:'beta',repository:'fixture/beta',workspace:null,fetchedAt:'2026-12-28T00:00:00Z'}}));
 await page.route('**/api/v1/projects/beta/goal-tree/progress',route=>route.fulfill({json:{tree:[]}}));
 await page.route('**/api/v1/projects/beta/tasks*',route=>route.fulfill({json:{tasks:[{id:'task-plan-1',projectId:'beta',status:'ready',aggregateVersion:7,versionNo:7,title:'Run plan review',description:'Pinned Task',priority:'normal',scope:{},definitionOfDone:{},acceptanceCriteria:{},goalLinks:[],requirementLinks:[],contentHash:plan.taskVersionHash,updatedAt:'2026-12-28T00:00:00Z'}],total:1,nextOffset:null}}));
 await page.route('**/api/v1/projects/beta/runs*',route=>route.fulfill({json:{runs:[run],total:1,nextOffset:null}}));
 const attempt={id:'attempt-1',projectId:'beta',runId:run.id,attemptNo:1,status:'failed',aggregateVersion:2,result:null,failure:{schema_version:1,code:'review_failed'},resourceUsage:{schema_version:1,tokens:17},createdAt:'2026-12-28T00:00:02Z',updatedAt:'2026-12-28T00:00:03Z',finishedAt:'2026-12-28T00:00:03Z'};
 const attemptEvents=Array.from({length:52},(_,index)=>({aggregateVersion:index+1,fromStatus:index?'running':null,toStatus:index===51?'failed':'running',actorId:'runtime-a',payload:{schema_version:1,marker:`event-${index+1}`},createdAt:'2026-12-28T00:00:02Z'}));
 routeRunHistory(page,run.id,[attempt],{'attempt-1':attemptEvents},run.transitions);
 await page.route('**/api/v1/projects/beta/execution-plans/plan-1',route=>route.fulfill({json:plan}));
 await page.goto('/projects/beta');await page.getByRole('button',{name:/Task \/ Run/}).click();
 await page.getByRole('button',{name:/Run run-plan-1/}).click();
 await expect(page.getByRole('heading',{name:'固定执行计划'})).toBeVisible();
 await expect(page.getByText('当前 Task 标题（可能晚于 Run 固定版本）')).toBeVisible();
 await expect(page.getByRole('heading',{name:'固定版 Acceptance Criteria'})).toBeVisible();
 await expect(page.getByTestId('run-acceptance-criteria')).toContainText('review');
 await expect(page.getByText('Task Version 7 · task-version-7')).toBeVisible();
 await expect(page.getByText(plan.taskVersionHash)).toBeVisible();await expect(page.getByText(plan.contentHash)).toBeVisible();
 await expect(page.getByText('provider-codex',{exact:false})).toBeVisible();await expect(page.getByText('read-repo',{exact:false})).toBeVisible();
 await expect(page.getByText('created → prepared')).toBeVisible();
 await expect(page.getByRole('heading',{name:/Run Attempts/})).toContainText('1 / 1');await expect(page.getByText('Attempt 1 · failed · v2')).toBeVisible();
 await expect(page.getByText('review_failed')).toBeVisible();await expect(page.getByTestId('run-attempt-list').getByText('tokens',{exact:false})).toBeVisible();
 await page.getByRole('button',{name:'查看 Attempt 事件'}).click();await expect(page.getByText('Attempt 事件 · 50 / 52')).toBeVisible();await expect(page.getByText('event-51')).toHaveCount(0);
 await page.getByRole('button',{name:'加载更多事件'}).click();await expect(page.getByText('event-51')).toBeVisible();await expect(page.getByText('Attempt 事件 · 52 / 52')).toBeVisible();
});

test('Run detail rejects an ExecutionPlan response outside its project and Run identity',async({page})=>{
 const run={id:'run-plan-2',projectId:'beta',taskId:'task-plan-2',planId:'plan-2',status:'prepared',aggregateVersion:2,createdAt:'2026-12-28T00:00:00Z',updatedAt:'2026-12-28T00:00:01Z',transitions:[]};
 await page.route('**/api/projects/beta/workspace-status',route=>route.fulfill({json:{status:'unavailable',projectId:'beta',repository:'fixture/beta',workspace:null,fetchedAt:'2026-12-28T00:00:00Z'}}));
 await page.route('**/api/v1/projects/beta/goal-tree/progress',route=>route.fulfill({json:{tree:[]}}));
 await page.route('**/api/v1/projects/beta/tasks*',route=>route.fulfill({json:{tasks:[],total:0,nextOffset:null}}));
 await page.route('**/api/v1/projects/beta/runs*',route=>route.fulfill({json:{runs:[run],total:1,nextOffset:null}}));
 routeRunHistory(page,run.id);
 await page.route('**/api/v1/projects/beta/execution-plans/plan-2',route=>route.fulfill({json:{id:'plan-2',projectId:'alpha',taskId:'task-plan-2'}}));
 await page.goto('/projects/beta');await page.getByRole('button',{name:/Task \/ Run/}).click();await page.getByRole('button',{name:/Run run-plan-2/}).click();
 await expect(page.getByRole('alert')).toContainText('ExecutionPlan 项目或关联身份不匹配');
});

test('Run detail ignores a delayed Plan response after another Run is opened',async({page})=>{
 let releaseOldPlan:(()=>void)|undefined;
 const run=(id:string,taskId:string,planId:string)=>({id,projectId:'beta',taskId,planId,status:'prepared',aggregateVersion:2,createdAt:'2026-12-28T00:00:00Z',updatedAt:'2026-12-28T00:00:01Z',transitions:[]});
 const plan=(id:string,taskId:string,hash:string)=>({id,projectId:'beta',taskId,taskVersionId:`version-${id}`,taskVersionNo:1,taskVersionHash:hash,snapshot:{task:{acceptanceCriteria:{schema_version:1,criteria:[]}},source:{baseSha:null},execution:{providerRef:null,profileRef:null,runtimeRef:null,workspaceRef:null,providerCapability:'unknown'},permissions:{schema_version:1},budget:{schema_version:1},context:{schema_version:1}},contentHash:hash,createdAt:'2026-12-28T00:00:00Z'});
 const oldPlan=plan('plan-old','task-old','old-hash'),newPlan=plan('plan-new','task-new','new-hash');
 await page.route('**/api/projects/beta/workspace-status',route=>route.fulfill({json:{status:'unavailable',projectId:'beta',repository:'fixture/beta',workspace:null,fetchedAt:'2026-12-28T00:00:00Z'}}));
 await page.route('**/api/v1/projects/beta/goal-tree/progress',route=>route.fulfill({json:{tree:[]}}));
 await page.route('**/api/v1/projects/beta/tasks*',route=>route.fulfill({json:{tasks:[{id:'task-old',projectId:'beta',status:'ready',aggregateVersion:1,versionNo:1,title:'Old Task',description:'',priority:'normal',scope:{},definitionOfDone:{},acceptanceCriteria:{},goalLinks:[],requirementLinks:[],contentHash:'old',updatedAt:'2026-12-28T00:00:00Z'},{id:'task-new',projectId:'beta',status:'ready',aggregateVersion:1,versionNo:1,title:'New Task',description:'',priority:'normal',scope:{},definitionOfDone:{},acceptanceCriteria:{},goalLinks:[],requirementLinks:[],contentHash:'new',updatedAt:'2026-12-28T00:00:00Z'}],total:2,nextOffset:null}}));
 await page.route('**/api/v1/projects/beta/runs*',route=>route.fulfill({json:{runs:[run('run-old','task-old','plan-old'),run('run-new','task-new','plan-new')],total:2,nextOffset:null}}));
 routeRunHistory(page,'run-old');routeRunHistory(page,'run-new');
 await page.route('**/api/v1/projects/beta/execution-plans/plan-old',async route=>{await new Promise<void>(resolve=>{releaseOldPlan=resolve});await route.fulfill({json:oldPlan})});
 await page.route('**/api/v1/projects/beta/execution-plans/plan-new',route=>route.fulfill({json:newPlan}));
 await page.goto('/projects/beta');await page.getByRole('button',{name:/Task \/ Run/}).click();
 await page.getByRole('button',{name:/Run run-old/}).click();await expect(page.getByText('正在读取详情…')).toBeVisible();
 await page.getByRole('button',{name:'关闭'}).click();await page.getByRole('button',{name:/Run run-new/}).click();
 await expect(page.getByText('Plan 内容哈希：new-hash',{exact:true})).toBeVisible();releaseOldPlan?.();
 await expect(page.getByText('Plan 内容哈希：new-hash',{exact:true})).toBeVisible();await expect(page.getByText('Task 内容哈希：old-hash',{exact:true})).toHaveCount(0);
});

test('Run Attempt event responses are scoped and stale pages are ignored after switching Runs',async({page})=>{
 let releaseEvents:(()=>void)|undefined;
 const run=(id:string,taskId:string,planId:string)=>({id,projectId:'beta',taskId,planId,status:'failed',aggregateVersion:4,createdAt:'2026-12-28T00:00:00Z',updatedAt:'2026-12-28T00:00:01Z',transitionCount:4,transitionsNextOffset:null,transitions:[],attemptCount:1,latestAttempt:{id:`attempt-${id}`,attemptNo:1,status:'failed',aggregateVersion:3,finishedAt:'2026-12-28T00:00:01Z'}});
 const plan=(id:string,taskId:string)=>({id,projectId:'beta',taskId,taskVersionId:`version-${id}`,taskVersionNo:1,taskVersionHash:id,snapshot:{task:{acceptanceCriteria:{schema_version:1,criteria:[]}},source:{baseSha:null},execution:{providerRef:null,profileRef:null,runtimeRef:null,workspaceRef:null,providerCapability:'unknown'},permissions:{schema_version:1},budget:{schema_version:1},context:{schema_version:1}},contentHash:id,createdAt:'2026-12-28T00:00:00Z'});
 const oldRun=run('run-attempt-old','task-old','plan-old'),newRun=run('run-attempt-new','task-new','plan-new');
 await page.route('**/api/projects/beta/workspace-status',route=>route.fulfill({json:{status:'unavailable',projectId:'beta',repository:'fixture/beta',workspace:null,fetchedAt:'2026-12-28T00:00:00Z'}}));
 await page.route('**/api/v1/projects/beta/goal-tree/progress',route=>route.fulfill({json:{tree:[]}}));
 await page.route('**/api/v1/projects/beta/tasks*',route=>route.fulfill({json:{tasks:[],total:0,nextOffset:null}}));
 await page.route('**/api/v1/projects/beta/runs*',route=>route.fulfill({json:{runs:[oldRun,newRun],total:2,nextOffset:null}}));
 routeRunHistory(page,oldRun.id,[{id:'attempt-run-attempt-old',projectId:'beta',runId:oldRun.id,attemptNo:1,status:'failed',aggregateVersion:3,result:null,failure:{schema_version:1},resourceUsage:null,createdAt:'2026-12-28T00:00:00Z',updatedAt:'2026-12-28T00:00:01Z',finishedAt:'2026-12-28T00:00:01Z'}]);
 routeRunHistory(page,newRun.id);
 await page.route(`**/api/v1/projects/beta/runs/${oldRun.id}/attempts/attempt-${oldRun.id}/events*`,async route=>{await new Promise<void>(resolve=>{releaseEvents=resolve});await route.fulfill({json:{items:[{aggregateVersion:3,fromStatus:'running',toStatus:'failed',actorId:'runtime-old',payload:{schema_version:1,marker:'old-event'},createdAt:'2026-12-28T00:00:01Z'}],total:1,offset:0,limit:50,nextOffset:null}})});
 await page.route('**/api/v1/projects/beta/execution-plans/plan-old',route=>route.fulfill({json:plan('plan-old','task-old')}));
 await page.route('**/api/v1/projects/beta/execution-plans/plan-new',route=>route.fulfill({json:plan('plan-new','task-new')}));
 await page.goto('/projects/beta');await page.getByRole('button',{name:/Task \/ Run/}).click();
 await page.getByRole('button',{name:/Run run-attempt-old/}).click();await page.getByRole('button',{name:'查看 Attempt 事件'}).click();await expect(page.getByRole('button',{name:'正在读取事件…'})).toBeVisible();
 await page.getByRole('button',{name:'关闭'}).click();await page.getByRole('button',{name:/Run run-attempt-new/}).click();await expect(page.getByText('此 Run 尚无 Attempt 记录。')).toBeVisible();
 releaseEvents?.();await expect(page.getByText('old-event')).toHaveCount(0);await expect(page.getByText('Plan 内容哈希：plan-new',{exact:true})).toBeVisible();
});

test('Run Timeline and Attempt pagination failures are visible and retryable',async({page})=>{
 const transitions=Array.from({length:50},(_,index)=>({aggregateVersion:index+1,fromStatus:'running',toStatus:'running',actorId:'runtime-a',payload:{schema_version:1},createdAt:'2026-12-28T00:00:00Z'}));
 const attempts=Array.from({length:50},(_,index)=>({id:`attempt-${index+1}`,projectId:'beta',runId:'run-pages',attemptNo:index+1,status:'failed',aggregateVersion:2,result:null,failure:null,resourceUsage:null,createdAt:'2026-12-28T00:00:00Z',updatedAt:'2026-12-28T00:00:01Z',finishedAt:'2026-12-28T00:00:01Z'}));
 const run={id:'run-pages',projectId:'beta',taskId:'task-pages',planId:'plan-pages',status:'failed',aggregateVersion:50,createdAt:'2026-12-28T00:00:00Z',updatedAt:'2026-12-28T00:00:01Z',transitionCount:51,transitionsNextOffset:50,transitions,attemptCount:51,latestAttempt:null};
 await page.route('**/api/projects/beta/workspace-status',route=>route.fulfill({json:{status:'unavailable',projectId:'beta',repository:'fixture/beta',workspace:null,fetchedAt:'2026-12-28T00:00:00Z'}}));
 await page.route('**/api/v1/projects/beta/goal-tree/progress',route=>route.fulfill({json:{tree:[]}}));
 await page.route('**/api/v1/projects/beta/tasks*',route=>route.fulfill({json:{tasks:[],total:0,nextOffset:null}}));
 await page.route('**/api/v1/projects/beta/runs*',route=>route.fulfill({json:{runs:[run],total:1,nextOffset:null}}));
 await page.route('**/api/v1/projects/beta/runs/run-pages/transitions*',route=>{const offset=Number(new URL(route.request().url()).searchParams.get('offset')||0);return offset?route.fulfill({status:500,json:{error:{message:'timeline unavailable'}}}):route.fulfill({json:{items:transitions,total:51,offset:0,limit:50,nextOffset:50}})});
 await page.route('**/api/v1/projects/beta/runs/run-pages/attempts*',route=>{const offset=Number(new URL(route.request().url()).searchParams.get('offset')||0);return offset?route.fulfill({status:500,json:{error:{message:'attempt page unavailable'}}}):route.fulfill({json:{items:attempts,total:51,offset:0,limit:50,nextOffset:50}})});
 await page.route('**/api/v1/projects/beta/execution-plans/plan-pages',route=>route.fulfill({json:{id:'plan-pages',projectId:'beta',taskId:'task-pages',taskVersionId:'version-pages',taskVersionNo:1,taskVersionHash:'hash-pages',snapshot:{task:{acceptanceCriteria:{schema_version:1}},source:{baseSha:null},execution:{providerRef:null,profileRef:null,runtimeRef:null,workspaceRef:null,providerCapability:'unknown'},permissions:{schema_version:1},budget:{schema_version:1},context:{schema_version:1}},contentHash:'plan-pages',createdAt:'2026-12-28T00:00:00Z'}}));
 await page.goto('/projects/beta');await page.getByRole('button',{name:/Task \/ Run/}).click();await page.getByRole('button',{name:/Run run-pages/}).click();
 await page.getByRole('button',{name:'加载更多 Run 状态'}).click();await expect(page.getByRole('alert')).toContainText('加载 Run Timeline 失败：timeline unavailable');
 await page.getByRole('button',{name:'加载更多 Attempt'}).click();await expect(page.getByRole('alert')).toContainText('加载更多 Run Attempt 失败：attempt page unavailable');
});

test('Task / Run refresh discards a pending load-more page from the previous generation',async({page})=>{
 let taskCalls=0;let releasePage:(()=>void)|undefined;
 const task=(id:string,title:string)=>({id,projectId:'beta',status:'ready',aggregateVersion:1,versionNo:1,title,description:'fixture',priority:'normal',scope:{},definitionOfDone:{},acceptanceCriteria:{},goalLinks:[],requirementLinks:[],contentHash:'fixture',updatedAt:'2026-12-28T00:00:00Z'});
 await page.route('**/api/projects/beta/workspace-status',route=>route.fulfill({json:{status:'unavailable',projectId:'beta',repository:'fixture/beta',workspace:null,fetchedAt:'2026-12-28T00:00:00Z'}}));
 await page.route('**/api/v1/projects/beta/goal-tree/progress',route=>route.fulfill({json:{tree:[]}}));
 await page.route('**/api/v1/projects/beta/tasks*',async route=>{taskCalls++;const offset=new URL(route.request().url()).searchParams.get('offset');if(offset==='100'){await new Promise<void>(resolve=>{releasePage=resolve});await route.fulfill({json:{tasks:[task('stale-task','Stale page Task')],total:101,nextOffset:null}});return;}const title=taskCalls===1?'First Task':'Refreshed Task';await route.fulfill({json:{tasks:[task(`task-${taskCalls}`,title)],total:101,nextOffset:100}})});
 await page.route('**/api/v1/projects/beta/runs*',route=>route.fulfill({json:{runs:[],total:0,nextOffset:null}}));
 await page.goto('/projects/beta');await page.getByRole('button',{name:/Task \/ Run/}).click();await expect(page.getByText('First Task',{exact:true})).toBeVisible();
 await page.getByRole('button',{name:'加载更多 Task'}).click();await expect(page.getByText('正在加载 Task…')).toBeVisible();
 await page.getByRole('button',{name:'刷新',exact:true}).click();await expect(page.getByText('Refreshed Task',{exact:true})).toBeVisible();releasePage?.();
 await expect(page.getByText('Stale page Task',{exact:true})).toHaveCount(0);await expect(page.getByText('Refreshed Task',{exact:true})).toHaveCount(1);
});

test('Goal / Task tree renders nested goals and linked and unlinked tasks from the project API',async({page})=>{
 const progress={totalTasks:1,completedTasks:0,activeTasks:1,blockedTasks:0,failedTasks:0,reconciliationRequiredTasks:0,cancelledTasks:0,proposedTasks:0,blockingTaskIds:[]};
 const goal=(id:string,title:string,parentGoalId:string|null,children:any[]=[])=>(
  {id,projectId:'beta',parentGoalId,title,kind:parentGoalId?'Capability':'Stage',executionStatus:'in_progress',maturity:'developing',aggregateVersion:1,siblingOrder:0,children,progress:{direct:progress,subtree:progress}});
 const root=goal('goal-mvp1','MVP-1',null,[goal('goal-task','Task Management','goal-mvp1')]);
 const task=(id:string,title:string,goalLinks:{goalId:string;relation:string}[])=>({id,projectId:'beta',status:'ready',aggregateVersion:1,versionNo:1,title,description:'fixture',priority:'normal',scope:{},definitionOfDone:{},acceptanceCriteria:{},goalLinks,requirementLinks:[],contentHash:'fixture',updatedAt:'2026-12-28T00:00:00Z'});
 await page.route('**/api/projects/beta/workspace-status',route=>route.fulfill({json:{status:'unavailable',projectId:'beta',repository:'fixture/beta',workspace:null,fetchedAt:'2026-12-28T00:00:00Z'}}));
 await page.route('**/api/v1/projects/beta/goal-tree/progress',route=>route.fulfill({json:{tree:[root]}}));
 await page.route('**/api/v1/projects/beta/tasks*',route=>route.fulfill({json:{tasks:[task('task-linked','Persist Task',[{goalId:'goal-task',relation:'implements'}]),task('task-unlinked','Unlinked follow-up',[])],total:2,nextOffset:null}}));
 await page.route('**/api/v1/projects/beta/runs*',route=>route.fulfill({json:{runs:[],total:0,nextOffset:null}}));
 await page.goto('/projects/beta');await page.getByRole('button',{name:/Task \/ Run/}).click();
 const tree=page.getByRole('tree',{name:'Goal / Task Tree'});await expect(tree).toBeVisible();
 await expect(tree.getByRole('treeitem',{name:/MVP-1/})).toBeVisible();await expect(tree.getByRole('treeitem',{name:/Task Management/})).toBeVisible();
 await expect(tree.getByText('本级 Task 0/1 完成 · 子树 0/1',{exact:true})).toHaveCount(2);
 await expect(tree.getByText('Persist Task',{exact:true})).toBeVisible();
 await expect(page.getByRole('button',{name:/task-linked/})).toHaveCount(1);
 await expect(page.getByRole('heading',{name:'未关联 Goal 的 Task'})).toBeVisible();await expect(page.getByText('Unlinked follow-up',{exact:true})).toBeVisible();
 await expect(page.getByText('依赖关系单独表达')).toBeVisible();
});

test('Goal tree rejects a response that contains a different project scope',async({page})=>{
 await page.route('**/api/projects/beta/workspace-status',route=>route.fulfill({json:{status:'unavailable',projectId:'beta',repository:'fixture/beta',workspace:null,fetchedAt:'2026-12-28T00:00:00Z'}}));
 const progress={totalTasks:0,completedTasks:0,activeTasks:0,blockedTasks:0,failedTasks:0,reconciliationRequiredTasks:0,cancelledTasks:0,proposedTasks:0,blockingTaskIds:[]};
 await page.route('**/api/v1/projects/beta/goal-tree/progress',route=>route.fulfill({json:{tree:[{id:'other-goal',projectId:'alpha',parentGoalId:null,title:'Wrong project',kind:'Stage',executionStatus:'ready',maturity:'developing',aggregateVersion:1,siblingOrder:0,children:[],progress:{direct:progress,subtree:progress}}]}}));
 await page.route('**/api/v1/projects/beta/tasks*',route=>route.fulfill({json:{tasks:[],total:0,nextOffset:null}}));
 await page.route('**/api/v1/projects/beta/runs*',route=>route.fulfill({json:{runs:[],total:0,nextOffset:null}}));
 await page.goto('/projects/beta');await page.getByRole('button',{name:/Task \/ Run/}).click();
 await expect(page.getByRole('alert')).toContainText('Core 响应项目身份不匹配');
});

test('Human Intervention Center shows project queue and decision controls only for open records',async({page})=>{
 const record={id:'intervention-1',projectId:'beta',taskId:'task-1',status:'open',aggregateVersion:3,currentVersionId:'version-3',versionNo:2,category:'authorization',priority:'urgent',title:'等待授权确认',description:'需要负责人确认授权范围。',requestedDecision:'是否批准本次受限执行？',evidence:[{evidenceId:'evidence-7',versionNo:4,relation:'supports'}],contentHash:'fixture',createdAt:'2026-12-28T00:00:00Z',updatedAt:'2026-12-28T01:00:00Z',decisions:[{aggregateVersion:2,outcome:'dismissed',rationale:'需补充证据',actorId:'principal-1',decidedAt:'2026-12-28T00:30:00Z'}]};
 await page.route('**/api/projects/beta/workspace-status',route=>route.fulfill({json:{status:'unavailable',projectId:'beta',repository:'fixture/beta',workspace:null,fetchedAt:'2026-12-28T00:00:00Z'}}));
 await page.route('**/api/v1/projects/beta/interventions**',route=>route.fulfill({json:{interventions:[record],total:1,nextOffset:null}}));
 await page.goto('/projects/beta');await page.getByRole('button',{name:/Human Intervention/}).click();
 await expect(page.getByRole('heading',{name:'介入队列'})).toBeVisible();await expect(page.getByText('待处理',{exact:true})).toBeVisible();
 await page.getByRole('button',{name:/等待授权确认/}).click();const detail=page.getByRole('dialog',{name:'介入请求详情'});
 await expect(detail).toContainText('是否批准本次受限执行？');await expect(detail).toContainText('evidence-7 · v4');await expect(detail).toContainText('需补充证据');
 await expect(detail.getByLabel('处理理由')).toBeVisible();await expect(detail.getByRole('button',{name:'标记为已解决'})).toBeVisible();await expect(detail.getByRole('button',{name:'忽略此请求'})).toBeVisible();
});

test('Human Intervention decisions require a rationale and persist the explicit resolved or dismissed outcome',async({page})=>{
 const makeRecord=(id:string,title:string)=>({id,projectId:'beta',taskId:null,status:'open',aggregateVersion:3,currentVersionId:`version-${id}`,versionNo:1,category:'decision',priority:'normal',title,description:'Decision needed.',requestedDecision:'Choose whether to proceed.',evidence:[],contentHash:id,createdAt:'2026-12-28T00:00:00Z',updatedAt:'2026-12-28T01:00:00Z',decisions:[]});
 const first=makeRecord('decision-resolve','Resolve request'),second=makeRecord('decision-dismiss','Dismiss request');const requests:Array<{id:string;body:any}>=[];
 await page.route('**/api/projects/beta/workspace-status',route=>route.fulfill({json:{status:'unavailable',projectId:'beta',repository:'fixture/beta',workspace:null,fetchedAt:'2026-12-28T00:00:00Z'}}));
 await page.route('**/api/v1/projects/beta/interventions?*',route=>route.fulfill({json:{interventions:[first,second],total:2,nextOffset:null}}));
 await page.route('**/api/v1/projects/beta/interventions/*/decision',async route=>{const id=new URL(route.request().url()).pathname.split('/').at(-2)!;const body=route.request().postDataJSON();requests.push({id,body});const source=id===first.id?first:second;return route.fulfill({json:{...source,status:body.status,aggregateVersion:source.aggregateVersion+1,updatedAt:'2026-12-28T02:00:00Z',decisions:[{aggregateVersion:source.aggregateVersion+1,outcome:body.status,rationale:body.rationale,actorId:'trusted-principal',decidedAt:'2026-12-28T02:00:00Z'}]}})});
 await page.goto('/projects/beta');await page.getByRole('button',{name:/Human Intervention/}).click();await page.getByRole('button',{name:/Resolve request/}).click();
 const detail=page.getByRole('dialog',{name:'介入请求详情'});await detail.getByRole('button',{name:'标记为已解决'}).click();await expect(detail.getByRole('alert')).toContainText('请填写处理理由');expect(requests).toHaveLength(0);
 await detail.getByLabel('处理理由').fill('Reviewed the request and approved the documented scope.');await detail.getByRole('button',{name:'标记为已解决'}).click();await expect(detail.getByText('已解决',{exact:true})).toBeVisible();await expect(page.getByRole('button',{name:/Resolve request/})).toContainText('已解决');
 expect(requests[0].id).toBe(first.id);expect(requests[0].body.status).toBe('resolved');expect(requests[0].body.expectedVersion).toBe(3);expect(requests[0].body.idempotencyKey).toEqual(expect.any(String));expect(requests[0].body.rationale).toBe('Reviewed the request and approved the documented scope.');
 await detail.getByRole('button',{name:'关闭'}).click();await page.getByRole('button',{name:/Dismiss request/}).click();await page.getByLabel('处理理由').fill('No longer applicable to the current plan.');await page.getByRole('button',{name:'忽略此请求'}).click();await expect(page.getByRole('dialog',{name:'介入请求详情'}).getByText('已忽略',{exact:true})).toBeVisible();
 expect(requests[1].id).toBe(second.id);expect(requests[1].body.status).toBe('dismissed');expect(requests[1].body.expectedVersion).toBe(3);expect(requests[1].body.rationale).toBe('No longer applicable to the current plan.');
});

test('Human Intervention stale decision is not retried and requires refreshing the latest version',async({page})=>{
 const initial={id:'decision-stale',projectId:'beta',taskId:null,status:'open',aggregateVersion:3,currentVersionId:'version-3',versionNo:1,category:'decision',priority:'high',title:'Stale decision',description:'Request changed.',requestedDecision:'Review current context.',evidence:[],contentHash:'stale',createdAt:'2026-12-28T00:00:00Z',updatedAt:'2026-12-28T01:00:00Z',decisions:[]};
 const latest={...initial,aggregateVersion:4,currentVersionId:'version-4',updatedAt:'2026-12-28T02:00:00Z'};let writes=0,reads=0;
 await page.route('**/api/projects/beta/workspace-status',route=>route.fulfill({json:{status:'unavailable',projectId:'beta',repository:'fixture/beta',workspace:null,fetchedAt:'2026-12-28T00:00:00Z'}}));
 await page.route('**/api/v1/projects/beta/interventions?*',route=>route.fulfill({json:{interventions:[initial],total:1,nextOffset:null}}));
 await page.route('**/api/v1/projects/beta/interventions/decision-stale',route=>{reads++;return route.fulfill({json:latest})});
 await page.route('**/api/v1/projects/beta/interventions/decision-stale/decision',route=>{writes++;return route.fulfill({status:409,json:{error:{message:'Intervention conflicts with current state'}}})});
 await page.goto('/projects/beta');await page.getByRole('button',{name:/Human Intervention/}).click();await page.getByRole('button',{name:/Stale decision/}).click();
 const detail=page.getByRole('dialog',{name:'介入请求详情'});await detail.getByLabel('处理理由').fill('Reviewed version three.');await detail.getByRole('button',{name:'标记为已解决'}).click();await expect(detail.getByRole('alert')).toContainText('版本已变化');expect(writes).toBe(1);
 await detail.getByRole('button',{name:'刷新最新记录'}).click();await expect(detail.getByText('版本 4',{exact:true})).toBeVisible();await expect(detail.getByLabel('处理理由')).toHaveValue('');expect(reads).toBe(1);expect(writes).toBe(1);
});

test('Human Intervention write authorization failures stay visible without changing the record',async({page})=>{
 const record={id:'decision-denied',projectId:'beta',taskId:null,status:'open',aggregateVersion:1,currentVersionId:'version-1',versionNo:1,category:'authorization',priority:'normal',title:'Write denied',description:'Needs review.',requestedDecision:'Confirm access.',evidence:[],contentHash:'denied',createdAt:'2026-12-28T00:00:00Z',updatedAt:'2026-12-28T01:00:00Z',decisions:[]};
 await page.route('**/api/projects/beta/workspace-status',route=>route.fulfill({json:{status:'unavailable',projectId:'beta',repository:'fixture/beta',workspace:null,fetchedAt:'2026-12-28T00:00:00Z'}}));
 await page.route('**/api/v1/projects/beta/interventions?*',route=>route.fulfill({json:{interventions:[record],total:1,nextOffset:null}}));
 await page.route('**/api/v1/projects/beta/interventions/decision-denied/decision',route=>route.fulfill({status:403,json:{error:{message:'Project permission denied'}}}));
 await page.goto('/projects/beta');await page.getByRole('button',{name:/Human Intervention/}).click();await page.getByRole('button',{name:/Write denied/}).click();const detail=page.getByRole('dialog',{name:'介入请求详情'});
 await detail.getByLabel('处理理由').fill('A decision was attempted by an untrusted user.');await detail.getByRole('button',{name:'忽略此请求'}).click();await expect(detail.getByRole('alert')).toContainText('当前身份没有 intervention:write 权限');await expect(detail.getByText('待处理',{exact:true})).toBeVisible();
});

test('Human Intervention discards a pending decision response after switching projects',async({page})=>{
 const row=(id:string,projectId:string,title:string)=>({id,projectId,taskId:null,status:'open',aggregateVersion:2,currentVersionId:`version-${id}`,versionNo:1,category:'decision',priority:'normal',title,description:'Project scoped request.',requestedDecision:'Review this request.',evidence:[],contentHash:id,createdAt:'2026-12-28T00:00:00Z',updatedAt:'2026-12-28T01:00:00Z',decisions:[]});
 let finishDecision:(()=>void)|undefined,decisionStarted=false;
 await page.route('**/api/projects',route=>route.fulfill({json:projects}));
 await page.route('**/api/projects/*/workspace-status',route=>{const projectId=new URL(route.request().url()).pathname.split('/')[3];return route.fulfill({json:{status:'unavailable',projectId,repository:`fixture/${projectId}`,workspace:null,fetchedAt:'2026-12-28T00:00:00Z'}})});
 await page.route('**/api/v1/projects/beta/interventions**',route=>route.fulfill({json:{interventions:[row('beta-request','beta','Beta request')],total:1,nextOffset:null}}));
 await page.route('**/api/v1/projects/alpha/interventions**',route=>route.fulfill({json:{interventions:[row('alpha-request','alpha','Alpha request')],total:1,nextOffset:null}}));
 await page.route('**/api/v1/projects/beta/interventions/beta-request/decision',async route=>{decisionStarted=true;await new Promise<void>(resolve=>{finishDecision=resolve});return route.fulfill({json:{...row('beta-request','beta','Beta request'),status:'resolved',aggregateVersion:3,updatedAt:'2026-12-28T02:00:00Z',decisions:[{aggregateVersion:3,outcome:'resolved',rationale:'Reviewed in beta.',actorId:'trusted-principal',decidedAt:'2026-12-28T02:00:00Z'}]}})});
 await page.goto('/projects/beta');await page.getByRole('button',{name:'Human Intervention'}).click();await page.getByRole('button',{name:/Beta request/}).click();const betaDetail=page.getByRole('dialog',{name:'介入请求详情'});
 await betaDetail.getByLabel('处理理由').fill('Reviewed in beta.');await betaDetail.getByRole('button',{name:'标记为已解决'}).click();await expect.poll(()=>decisionStarted).toBe(true);
 await page.evaluate(()=>{window.history.pushState(null,'','/projects/alpha');window.dispatchEvent(new PopStateEvent('popstate'))});await expect(page.getByRole('heading',{name:'ALPHA'})).toBeVisible();await expect(page.getByRole('dialog',{name:'介入请求详情'})).toHaveCount(0);await page.getByRole('button',{name:'Human Intervention'}).click();await expect(page.getByRole('button',{name:/Alpha request/})).toBeVisible();await expect(page.getByRole('button',{name:/Beta request/})).toHaveCount(0);
 finishDecision?.();await expect(page.getByRole('dialog',{name:'介入请求详情'})).toHaveCount(0);await expect(page.getByRole('button',{name:/Alpha request/})).toContainText('待处理');
});

test('Human Intervention rejects a mismatched successful decision response',async({page})=>{
 const record={id:'decision-mismatch',projectId:'beta',taskId:null,status:'open',aggregateVersion:1,currentVersionId:'version-1',versionNo:1,category:'decision',priority:'normal',title:'Mismatched response',description:'Check response identity.',requestedDecision:'Resolve this request.',evidence:[],contentHash:'mismatch',createdAt:'2026-12-28T00:00:00Z',updatedAt:'2026-12-28T01:00:00Z',decisions:[]};
 await page.route('**/api/projects/beta/workspace-status',route=>route.fulfill({json:{status:'unavailable',projectId:'beta',repository:'fixture/beta',workspace:null,fetchedAt:'2026-12-28T00:00:00Z'}}));
 await page.route('**/api/v1/projects/beta/interventions?*',route=>route.fulfill({json:{interventions:[record],total:1,nextOffset:null}}));
 await page.route('**/api/v1/projects/beta/interventions/decision-mismatch/decision',route=>route.fulfill({json:{...record,id:'another-record',status:'resolved',aggregateVersion:2}}));
 await page.goto('/projects/beta');await page.getByRole('button',{name:'Human Intervention'}).click();await page.getByRole('button',{name:/Mismatched response/}).click();const detail=page.getByRole('dialog',{name:'介入请求详情'});
 await detail.getByLabel('处理理由').fill('A reason for the decision.');await detail.getByRole('button',{name:'标记为已解决'}).click();await expect(detail.getByRole('alert')).toContainText('服务端返回的介入决定与本次请求不匹配');await expect(detail.getByText('待处理',{exact:true})).toBeVisible();await expect(page.getByRole('button',{name:/Mismatched response/})).toContainText('待处理');
});

test('Human Intervention Center distinguishes failed reads from confirmed empty data',async({page})=>{
 let calls=0;
 await page.route('**/api/projects/beta/workspace-status',route=>route.fulfill({json:{status:'unavailable',projectId:'beta',repository:'fixture/beta',workspace:null,fetchedAt:'2026-12-28T00:00:00Z'}}));
 await page.route('**/api/v1/projects/beta/interventions**',route=>{calls++;return calls===1?route.fulfill({status:403,json:{error:{message:'Project permission denied'}}}):route.fulfill({json:{interventions:[],total:0,nextOffset:null}})});
 await page.goto('/projects/beta');await page.getByRole('button',{name:/Human Intervention/}).click();
 await expect(page.getByRole('alert')).toContainText('Project permission denied');
 await page.getByRole('button',{name:'刷新',exact:true}).click();await expect(page.getByText('此项目没有已记录的介入请求。',{exact:true})).toBeVisible();
});

test('Human Intervention Center ignores stale refresh results and rejects cross-project records',async({page})=>{
 let calls=0,releaseOld:(()=>void)|undefined,oldCompleted=false;
 const row=(id:string,title:string,projectId='beta')=>({id,projectId,taskId:null,status:'open',aggregateVersion:1,currentVersionId:`version-${id}`,versionNo:1,category:'decision',priority:'normal',title,description:'fixture',requestedDecision:'请处理',evidence:[],contentHash:'fixture',createdAt:'2026-12-28T00:00:00Z',updatedAt:'2026-12-28T00:00:00Z',decisions:[]});
 await page.route('**/api/projects/beta/workspace-status',route=>route.fulfill({json:{status:'unavailable',projectId:'beta',repository:'fixture/beta',workspace:null,fetchedAt:'2026-12-28T00:00:00Z'}}));
 await page.route('**/api/v1/projects/beta/interventions**',async route=>{calls++;const requestNo=calls;if(requestNo===1)await new Promise<void>(resolve=>{releaseOld=resolve});const item=requestNo===1?row('stale','过期记录'):row('current','当前记录');await route.fulfill({json:{interventions:[item],total:1,nextOffset:null}});if(requestNo===1)oldCompleted=true});
 await page.goto('/projects/beta');await page.getByRole('button',{name:/Human Intervention/}).click();await expect(page.getByText('正在读取 Human Intervention…')).toBeVisible();
 await page.getByRole('button',{name:'刷新',exact:true}).click();await expect(page.getByText('当前记录',{exact:true})).toBeVisible();releaseOld?.();await expect.poll(()=>oldCompleted).toBe(true);await expect(page.getByText('过期记录',{exact:true})).toHaveCount(0);
 await page.route('**/api/v1/projects/beta/interventions**',route=>route.fulfill({json:{interventions:[row('wrong','其他项目记录','alpha')],total:1,nextOffset:null}}));
 await page.getByRole('button',{name:'刷新',exact:true}).click();await expect(page.getByRole('alert')).toContainText('Core 响应项目身份不匹配');
});

test('Evidence Center reads project Evidence and Artifact details without implying acceptance',async({page})=>{
 const evidence={id:'evidence-22',projectId:'beta',aggregateVersion:2,currentVersionNo:2,createdAt:'2026-12-28T00:00:00Z',updatedAt:'2026-12-28T01:00:00Z',current:{id:'evidence-version-22',evidenceId:'evidence-22',projectId:'beta',versionNo:2,verificationStatus:'verified',verifierId:'principal-7',verificationMethod:'CI record review',verificationResult:'Run reference matches',contentHash:'fixed-hash',createdAt:'2026-12-28T01:00:00Z',producedAt:'2026-12-28T00:30:00Z',observedAt:'2026-12-28T00:45:00Z',claim:'Build output was recorded for the Task',sources:[{sourceKind:'ci',sourceRef:'CI run 22',sourceVersion:'head-22',observedAt:'2026-12-28T00:45:00Z'}],subjects:[{subjectType:'task',subjectId:'task-22',subjectVersion:'3',relation:'supports'}],artifacts:[{artifactId:'artifact-22',relation:'produces'}]}};
 const artifact={id:'artifact-22',projectId:'beta',sourceKind:'ci',locatorKind:'run_id',locator:'artifact/run/22',sourceVersion:'head-22',mediaType:'text/plain',contentSummary:'Build log reference',claimedSha256:'a'.repeat(64),producedAt:'2026-12-28T00:30:00Z',observedAt:'2026-12-28T00:45:00Z',registeredAt:'2026-12-28T00:50:00Z',everRead:true,latestObservation:{id:'observation-22',outcome:'hash_matched',method:'trusted adapter',observedSha256:'a'.repeat(64),detail:{},observedAt:'2026-12-28T00:45:00Z'},observations:[{id:'observation-22',outcome:'hash_matched',method:'trusted adapter',observedSha256:'a'.repeat(64),detail:{},observedAt:'2026-12-28T00:45:00Z'}],observationsTotal:21,observationsNextOffset:20};
 await page.route('**/api/projects/beta/workspace-status',route=>route.fulfill({json:{status:'unavailable',projectId:'beta',repository:'fixture/beta',workspace:null,fetchedAt:'2026-12-28T00:00:00Z'}}));
 await page.route('**/api/v1/projects/beta/evidence**',route=>route.fulfill({json:{evidence:[evidence],offset:0,limit:50,total:1,nextOffset:null}}));
 await page.route('**/api/v1/projects/beta/artifacts**',route=>route.fulfill({json:{artifacts:[artifact],offset:0,limit:50,total:1,nextOffset:null}}));
 await page.goto('/projects/beta');await page.getByRole('button',{name:/Evidence/}).click();
 await expect(page.getByRole('heading',{name:/Evidence Registry/})).toBeVisible();await page.getByRole('button',{name:/Build output was recorded/}).click();
 const evidenceDetail=page.getByRole('dialog',{name:'Evidence 详情'});await expect(evidenceDetail).toContainText('CI run 22');await expect(evidenceDetail).toContainText('task-22');await expect(evidenceDetail).toContainText('不等于 Acceptance Engine');
 await evidenceDetail.getByRole('button',{name:'关闭'}).click();await page.getByRole('button',{name:'Artifacts',exact:true}).click();await expect(page.getByRole('combobox',{name:'来源类型'})).toBeDisabled();
 await page.getByRole('button',{name:/artifact\/run\/22/}).click();const artifactDetail=page.getByRole('dialog',{name:'Artifact 详情'});
 await expect(artifactDetail).toContainText('hash_matched');await expect(artifactDetail).toContainText('显示最近 1 / 21 条观察记录；较早记录尚未加载。');await expect(artifactDetail).toContainText('登记引用本身不会读取文件');
 await expect(artifactDetail.getByRole('button',{name:/写入|核验|观测/})).toHaveCount(0);
});

test('Evidence Center distinguishes permission failure from an empty project',async({page})=>{
 let calls=0;
 await page.route('**/api/projects/beta/workspace-status',route=>route.fulfill({json:{status:'unavailable',projectId:'beta',repository:'fixture/beta',workspace:null,fetchedAt:'2026-12-28T00:00:00Z'}}));
 await page.route('**/api/v1/projects/beta/evidence**',route=>{calls++;return calls===1?route.fulfill({status:403,json:{error:{message:'Evidence read permission denied'}}}):route.fulfill({json:{evidence:[],offset:0,limit:50,total:0,nextOffset:null}})});
 await page.goto('/projects/beta');await page.getByRole('button',{name:/Evidence/}).click();await expect(page.getByRole('alert')).toContainText('Evidence read permission denied');
 await page.getByRole('button',{name:'刷新',exact:true}).click();await expect(page.getByText('此项目没有已记录的 Evidence。',{exact:true})).toBeVisible();
});

test('Evidence Center ignores stale responses and rejects cross-project records',async({page})=>{
 let calls=0,releaseOld:(()=>void)|undefined,oldCompleted=false;
 const row=(id:string,claim:string,projectId='beta')=>({id,projectId,aggregateVersion:1,currentVersionNo:1,createdAt:'2026-12-28T00:00:00Z',updatedAt:'2026-12-28T00:00:00Z',current:{projectId,claim,verificationStatus:'unverified',versionNo:1,sources:[],subjects:[],artifacts:[]}});
 await page.route('**/api/projects/beta/workspace-status',route=>route.fulfill({json:{status:'unavailable',projectId:'beta',repository:'fixture/beta',workspace:null,fetchedAt:'2026-12-28T00:00:00Z'}}));
 await page.route('**/api/v1/projects/beta/evidence**',async route=>{calls++;const requestNo=calls;if(requestNo===1)await new Promise<void>(resolve=>{releaseOld=resolve});const item=requestNo===1?row('stale','Expired response'):row('current','Current response');await route.fulfill({json:{evidence:[item],total:1,nextOffset:null}});if(requestNo===1)oldCompleted=true});
 await page.goto('/projects/beta');await page.getByRole('button',{name:/Evidence/}).click();await expect(page.getByText('正在读取 Evidence…')).toBeVisible();
 await page.getByRole('button',{name:'刷新',exact:true}).click();await expect(page.getByText('Current response',{exact:true})).toBeVisible();releaseOld?.();await expect.poll(()=>oldCompleted).toBe(true);await expect(page.getByText('Expired response',{exact:true})).toHaveCount(0);
 await page.route('**/api/v1/projects/beta/evidence**',route=>route.fulfill({json:{evidence:[row('wrong','Wrong project','alpha')],total:1,nextOffset:null}}));
 await page.getByRole('button',{name:'刷新',exact:true}).click();await expect(page.getByRole('alert')).toContainText('Core 响应项目身份不匹配');
});

test('Evidence Center clears rows while a new server-side filter is loading',async({page})=>{
 let releaseFiltered:(()=>void)|undefined;
 const row=(id:string,claim:string,status:string)=>({id,projectId:'beta',aggregateVersion:1,currentVersionNo:1,createdAt:'2026-12-28T00:00:00Z',updatedAt:'2026-12-28T00:00:00Z',current:{projectId:'beta',claim,verificationStatus:status,versionNo:1,sources:[],subjects:[],artifacts:[]}});
 await page.route('**/api/projects/beta/workspace-status',route=>route.fulfill({json:{status:'unavailable',projectId:'beta',repository:'fixture/beta',workspace:null,fetchedAt:'2026-12-28T00:00:00Z'}}));
 await page.route('**/api/v1/projects/beta/evidence**',async route=>{const verified=new URL(route.request().url()).searchParams.get('verificationStatus')==='verified';if(verified)await new Promise<void>(resolve=>{releaseFiltered=resolve});const item=verified?row('verified','Verified response','verified'):row('unverified','Unverified response','unverified');await route.fulfill({json:{evidence:[item],total:1,nextOffset:null}})});
 await page.goto('/projects/beta');await page.getByRole('button',{name:/Evidence/}).click();await expect(page.getByText('Unverified response',{exact:true})).toBeVisible();
 await page.getByRole('combobox',{name:'Evidence 核验状态'}).selectOption('verified');await expect(page.getByText('正在读取 Evidence…')).toBeVisible();await expect(page.getByText('Unverified response',{exact:true})).toHaveCount(0);
 await expect.poll(()=>Boolean(releaseFiltered)).toBe(true);releaseFiltered?.();await expect(page.getByText('Verified response',{exact:true})).toBeVisible();
});
