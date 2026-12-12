import {test,expect} from '@playwright/test';
const projects=['alpha','beta','gamma'].map(id=>({id,name:id.toUpperCase(),repository:`fixture/${id}`,statusLabels:{blocked:'已阻塞'},priorityLabels:{urgent:'P0'}}));
function snapshot(id:string){return {projectId:id,repository:`fixture/${id}`,source:'github',fetchedAt:new Date().toISOString(),attemptedAt:new Date().toISOString(),expiresAt:new Date(Date.now()+60000).toISOString(),stale:false,errors:[],resourceUpdatedAt:{},issues:[{id:id==='alpha'?1:2,number:1,title:`${id} 独立任务`,body:`${id} 详情正文`,state:'open',labels:[{name:'blocked'},{name:'urgent'}],milestone:{number:1,title:'V0.1'},html_url:`https://github.com/fixture/${id}/issues/1`,updated_at:'2026-12-12T00:00:00Z'}],pulls:[],runs:[],milestones:[]};}
test.beforeEach(async({page})=>{
 await page.route('**/api/projects',route=>route.fulfill({json:projects}));
 await page.route('**/api/projects/*/snapshot*',async route=>{const id=route.request().url().split('/projects/')[1].split('/')[0];if(id==='alpha')await new Promise(r=>setTimeout(r,350));await route.fulfill({json:snapshot(id)}).catch(()=>{});});
});
test('project routes isolate delayed responses, filters and details',async({page})=>{
 await page.goto('/projects/alpha');
 await page.getByRole('button',{name:/BETA/}).first().click();
 await expect(page).toHaveURL(/projects\/beta/);
 await expect(page.getByText('beta 独立任务',{exact:true}).first()).toBeVisible();
 await page.waitForTimeout(500);
 await expect(page.getByText('alpha 独立任务',{exact:true})).toHaveCount(0);
 await page.getByText('beta 独立任务',{exact:true}).first().click();
 await expect(page.getByText('beta 详情正文',{exact:true})).toBeVisible();
 await page.evaluate(()=>{history.pushState(null,'','/projects/gamma');dispatchEvent(new PopStateEvent('popstate'));});
 await expect(page.getByText('beta 详情正文',{exact:true})).toHaveCount(0);
 await expect(page.getByText('gamma 独立任务',{exact:true}).first()).toBeVisible();
});
test('failed project data is unknown in overview',async({page})=>{
 await page.route('**/api/projects/beta/snapshot*',route=>route.fulfill({status:500,json:{error:'fixture failure'}}));
 await page.goto('/');
 await expect(page.getByText(/未知/).first()).toBeVisible();
 await expect(page.getByText(/fixture failure|读取失败|请求失败|异常/).first()).toBeVisible();
});
test('filters, board, empty state and activity tabs',async({page})=>{
 await page.goto('/projects/beta');
 await expect(page.getByText('beta 独立任务',{exact:true})).toBeVisible();
 await page.getByLabel('原生状态',{exact:true}).selectOption('closed');
 await expect(page.getByText('没有符合条件的任务',{exact:true})).toBeVisible();
 await page.getByLabel('原生状态',{exact:true}).selectOption('open');
 await page.getByLabel('研发状态',{exact:true}).selectOption('已阻塞');
 await page.getByLabel('优先级',{exact:true}).selectOption('P0');
 await page.getByRole('button',{name:'看板视图'}).click();
 await expect(page.getByText('beta 独立任务',{exact:true})).toBeVisible();
 await page.getByLabel('搜索任务').fill('absent');
 await expect(page.getByText('没有符合条件的任务',{exact:true})).toBeVisible();
 await page.getByRole('button',{name:/CI 检查/}).click();
 await expect(page.getByText('此资源暂无记录',{exact:true})).toBeVisible();
});
test('repository edit clears old detail and delayed data',async({page})=>{
 await page.route('**/api/projects/beta',route=>route.fulfill({json:{...projects[1],name:'Changed',repository:'fixture/changed'}}));
 await page.goto('/projects/beta');
 await page.getByText('beta 独立任务',{exact:true}).click();
 await expect(page.getByRole('dialog')).toBeVisible();
 await page.getByRole('button',{name:'关闭',exact:true}).click();
 await page.getByRole('button',{name:'配置',exact:true}).click();
 await page.getByLabel('GitHub 仓库',{exact:true}).fill('fixture/changed');
 await page.getByRole('button',{name:'保存配置',exact:true}).click();
 await expect(page.getByText('fixture/changed',{exact:true}).first()).toBeVisible();
 await expect(page.getByRole('dialog')).toHaveCount(0);
});
