import {test,expect} from '@playwright/test';
const projects=['alpha','beta','gamma','delta'].map(id=>({id,name:id.toUpperCase(),repository:`fixture/${id}`,statusLabels:{blocked:'已阻塞'},priorityLabels:{urgent:'P0'}}));
function snapshot(id:string,repository=`fixture/${id}`,prefix=id){return {projectId:id,repository,source:'github',fetchedAt:new Date().toISOString(),attemptedAt:new Date().toISOString(),expiresAt:new Date(Date.now()+60000).toISOString(),stale:false,errors:[],resourceUpdatedAt:{issues:'2026-12-12T00:00:00Z'},issues:[{id:1,number:1,title:`${prefix} 独立任务`,body:`${prefix} 详情正文`,state:'open',labels:[{name:'blocked'},{name:'urgent'}],milestone:{number:1,title:'V0.1'},html_url:`https://github.com/${repository}/issues/1`,updated_at:'2026-12-12T00:00:00Z'},{id:2,number:2,title:`${prefix} 已关闭任务`,body:'关闭不代表验收',state:'closed',labels:[],milestone:null,html_url:`https://github.com/${repository}/issues/2`,updated_at:'2026-12-12T00:00:00Z'}],pulls:[{id:31,number:31,title:`${prefix} 待评审变更`,state:'open',draft:false,html_url:`https://github.com/${repository}/pull/31`,updated_at:'2026-12-12T01:00:00Z'},{id:32,number:32,title:`${prefix} 已合并变更`,state:'closed',merged_at:'2026-12-12T00:00:00Z',html_url:`https://github.com/${repository}/pull/32`,updated_at:'2026-12-12T01:00:00Z'}],runs:[{id:41,name:`${prefix} build`,status:'completed',conclusion:'success',html_url:`https://github.com/${repository}/actions/runs/41`,updated_at:'2026-12-12T02:00:00Z'}],milestones:[{id:51,number:1,title:'V0.1',state:'open',open_issues:1,closed_issues:2,due_on:'2027-01-15T00:00:00Z',html_url:`https://github.com/${repository}/milestone/1`,updated_at:'2026-12-12T03:00:00Z'},{id:52,number:2,title:'V0.2',state:'closed',open_issues:0,closed_issues:3,html_url:`https://github.com/${repository}/milestone/2`,updated_at:'2026-12-12T03:00:00Z'}]};}
function recovery(id:string,repository:string,status:string){return {adapterStatus:'available',projectId:id,repository,workspace:`/fixtures/${id}`,fetchedAt:'2026-12-12T00:00:00Z',maefVersion:'0.3.25',nativeExitCode:0,diagnostics:[],native:{status,task_stages:{},task_recovery:{},task_verification:{},task_revisions:{},test_evidence:[],test_results:{},issues:[],handover:{},formal_acceptance:{status:'UNKNOWN_NOT_INFERRED',references:[]}}};}
test.beforeEach(async({page})=>{
 await page.route('**/api/projects',route=>route.fulfill({json:projects}));
 await page.route('**/api/projects/*/maef-recovery',async route=>{const id=route.request().url().split('/projects/')[1].split('/')[0];await route.fulfill({json:{...recovery(id,`fixture/${id}`,'NEEDS_REVALIDATION'),adapterStatus:'diagnostic',nativeExitCode:1,diagnostics:['原生诊断状态','任务标题与描述不在原生字段中'],native:{status:'NEEDS_REVALIDATION',progress_ledger:{status:'VALID'},schema_version:3,current_branch:id,current_head:'abcdef123456',task_stages:{task1:'IN_PROGRESS'},task_revisions:{task1:'r2'},task_recovery:{task1:{local_status:'STALE',input_applicability:'UNKNOWN_NEEDS_REVIEW',blockers:['checkpoint stale'],required_tests:['unit-check']}},task_verification:{task1:{status:'STALE'}},test_evidence:[{test_id:`${id}-test`,result:'PASS',applicability_status:'STALE',task_ids:['task1'],commit:'oldcommit',artifact:{path:'test.log'}},{test_id:`${id}-unlinked`,result:'PASS',applicability_status:'CURRENT',task_ids:[],commit:'newcommit'}],test_results:{},handover:{latest:{summary:`${id} handover`},consistency:{status:'STALE',conflicts:['checkpoint stale']},authorization_refs:[{change_id:'CHG-1',status:'REFERENCED',authenticated:false}],formal_acceptance_references:[]},checkpoint:{consistency:'STALE',recorded_at:'2025-01-01T00:00:00Z'},issues:['needs review'],ready_to_resume:true,revalidation_required:true,formal_acceptance:{status:'UNKNOWN_NOT_INFERRED',references:[]},next_action:`Review ${id}`,warnings:['old evidence'],omitted_detail_sections:['details']}}});});
 await page.route('**/api/projects/*/snapshot*',async route=>{const id=route.request().url().split('/projects/')[1].split('/')[0];if(id==='alpha')await new Promise(r=>setTimeout(r,350));await route.fulfill({json:snapshot(id)}).catch(()=>{});});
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

test('MAEF task workspace separates native summaries from GitHub and links evidence only by explicit task ID',async({page})=>{
 await page.goto('/projects/alpha');
 await page.getByRole('button',{name:/MAEF 任务/}).click();
 await expect(page.getByText('任务详情查询依赖 MAEF Issue #112')).toBeVisible();
 await expect(page.getByText('task1',{exact:true})).toBeVisible();
 await expect(page.getByText('alpha 独立任务',{exact:true})).toHaveCount(0);
 await page.getByRole('button',{name:'看板视图'}).click();
 await expect(page.locator('.column').filter({hasText:'IN_PROGRESS'}).getByText('task1')).toBeVisible();
 await page.getByText('task1',{exact:true}).click();
 await expect(page.getByRole('dialog',{name:'MAEF 任务 task1 详情'})).toBeVisible();
 await expect(page.getByText(/checkpoint stale/)).toBeVisible();
 await expect(page.getByText('unit-check',{exact:true})).toBeVisible();
 await expect(page.getByText('alpha-unlinked · PASS')).toHaveCount(0);
 await expect(page.getByText('alpha-test · PASS')).toBeVisible();
 await expect(page.getByText(/未提供标题、描述、依赖、需求关联、里程碑及 GitHub Issue 关联/)).toBeVisible();
 await expect(page.getByText(/不会复制或推断到此任务/)).toBeVisible();
});
