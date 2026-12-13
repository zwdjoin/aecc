import { createHash } from 'node:crypto';
import { readFile, readdir, lstat } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { chromium } from '@playwright/test';

const base = process.env.AECC_LIVE_BASE_URL || 'http://127.0.0.1:3214';
const configPath = process.env.AECC_LIVE_WORKSPACE_CONFIG;
if (!configPath) throw new Error('AECC_LIVE_WORKSPACE_CONFIG is required');
const bindings = JSON.parse(await readFile(configPath, 'utf8'));
async function treeDigest(root) {
 const dir = join(root, '.maef'); const files=[];
 async function walk(path) { for (const entry of await readdir(path, {withFileTypes:true})) { const absolute=join(path,entry.name); if(entry.isSymbolicLink()) continue; if(entry.isDirectory()) await walk(absolute); else if(entry.isFile()) files.push(absolute); } }
 try { await walk(dir); } catch (error) { if (error.code !== 'ENOENT') throw error; }
 const rows=[]; for(const file of files.sort()) rows.push([relative(dir,file),createHash('sha256').update(await readFile(file)).digest('hex')]);
 return createHash('sha256').update(JSON.stringify(rows)).digest('hex');
}
const before={};for(const [project,binding] of Object.entries(bindings))before[project]=await treeDigest(binding.root);
const projects=await (await fetch(`${base}/api/projects`)).json();
const projectResults=[];
for(const project of projects){
 const response=await fetch(`${base}/api/projects/${encodeURIComponent(project.id)}/maef-tasks?limit=50&offset=0&evidence_limit=20&max_bytes=1048576`);
 if(!response.ok)throw new Error(`MAEF tasks API failed for ${project.id}: ${response.status}`);
 const data=await response.json();const tasks=data.native?.tasks??[];
 const recoveryResponse=await fetch(`${base}/api/projects/${encodeURIComponent(project.id)}/maef-recovery`);
 if(!recoveryResponse.ok)throw new Error(`MAEF recovery API failed for ${project.id}: ${recoveryResponse.status}`);
 const recovery=await recoveryResponse.json();
 projectResults.push({project:project.id,repository:data.repository,adapterStatus:data.adapterStatus,maefVersion:data.maefVersion,querySchemaVersion:data.querySchemaVersion,nativeStatus:data.native?.status,nativeExitCode:data.nativeExitCode,taskCount:tasks.length,taskIds:tasks.map(task=>task.task_id),recoveryStatus:recovery.native?.status});
}
const exact=await (await fetch(`${base}/api/projects/aecc/maef-tasks?task_id=TASK-PROJECT-TASK-VIEW&limit=1&evidence_limit=20`)).json();
const browser=await chromium.launch({headless:true});const page=await browser.newPage();const pageErrors=[];page.on('pageerror',error=>pageErrors.push(error.message));
await page.route('**/api/projects/*/snapshot*',route=>{const id=new URL(route.request().url()).pathname.split('/projects/')[1].split('/')[0];const match=projects.find(project=>project.id===id);return route.fulfill({json:{projectId:id,repository:match?.repository,fetchedAt:new Date().toISOString(),attemptedAt:new Date().toISOString(),resourceUpdatedAt:{},expiresAt:new Date(Date.now()+60000).toISOString(),source:'fixture-only-github-panel',issues:[],pulls:[],runs:[],milestones:[],errors:[],stale:false}})});
const ui=[];
for(const project of projects){await page.goto(`${base}/projects/${encodeURIComponent(project.id)}`);await page.getByRole('button',{name:/MAEF 任务/}).click();await page.getByText('progress tasks',{exact:true}).waitFor();await page.getByText(/\d+ 条当前页匹配/).waitFor();const text=await page.locator('body').innerText();const count=Number(text.match(/(\d+) 条当前页匹配/)?.[1]);ui.push({project:project.id,taskCount:count});}
await page.goto(`${base}/projects/aecc`);await page.getByRole('button',{name:/MAEF 任务/}).click();await page.getByText(/\d+ 条当前页匹配/).waitFor();await page.getByLabel('搜索 MAEF 任务标题或 ID').fill('TASK-PROJECT-TASK-VIEW');await page.getByRole('button',{name:'按任务 ID 精确查询'}).click();await page.getByRole('button',{name:/TASK-PROJECT-TASK-VIEW · VERIFYING/}).waitFor();await page.getByRole('button',{name:/TASK-PROJECT-TASK-VIEW · VERIFYING/}).click();await page.getByRole('dialog',{name:/MAEF 任务 TASK-PROJECT-TASK-VIEW 详情/}).waitFor();
await page.goto(`${base}/agents`);await page.getByText('Codex / Scheduled Tasks',{exact:true}).waitFor();await page.getByText('运行遥测：unavailable_in_app').waitFor();const agentText=await page.locator('body').innerText();await browser.close();
const after={};for(const [project,binding] of Object.entries(bindings))after[project]=await treeDigest(binding.root);
console.log(JSON.stringify({base,projects:projectResults,exactTaskId:exact.native?.tasks?.[0]?.task_id,ui,aeccDetailOpened:true,agentRegistryRendered:agentText.includes('注册只保存名称'),codexConnectorOnlyVisible:agentText.includes('connector_only'),agentRuntimeUnavailable:agentText.includes('unavailable_in_app'),workspaceLedgerHashes:{before,after,unchanged:JSON.stringify(before)===JSON.stringify(after)},pageErrors},null,2));
if(pageErrors.length||JSON.stringify(before)!==JSON.stringify(after))process.exitCode=1;
