// Operator-authorized isolated test only. Goal/prompt arrive on stdin and are never written to artifacts.
import {readFile,readdir} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import assert from 'node:assert/strict';
import {chromium} from '@playwright/test';
let text='';for await(const chunk of process.stdin)text+=chunk.toString();const input=JSON.parse(text);assert.equal(input.authorized,true);const base='http://127.0.0.1:3016';
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
try{const page=await browser.newPage();await page.goto(base+'/delegations');await page.getByLabel('委派项目',{exact:true}).selectOption(input.projectId);await page.getByLabel('执行 Agent',{exact:true}).selectOption(input.agentId);await page.getByLabel('新执行目标名称').fill('受控委派链路验证');await page.getByLabel('任务目标',{exact:true}).fill(input.goal);await page.getByLabel('研发提示词',{exact:true}).fill(input.prompt);await page.getByLabel('计划 Token 预算（可选）').fill('25000');
 const response=page.waitForResponse(r=>r.url().endsWith('/api/delegations/preview')&&r.request().method()==='POST');await page.getByRole('button',{name:'生成委派预览'}).click();const preview=await (await response).json();assert.ok(preview.id);assert.equal((await (await fetch(base+'/api/delegations')).json() as any).runs.find((r:any)=>r.id===preview.id).authorizedAt,null);
 const button=page.getByRole('button',{name:'确认授权并启动一次'});assert.equal(await button.isDisabled(),true);await page.getByRole('checkbox').check();await button.click();
 let run:any;for(let i=0;i<140;i++){const result:any=await (await fetch(base+'/api/delegations')).json();run=result.runs.find((r:any)=>r.id===preview.id);if(['completed','failed','timed_out','permission_denied'].includes(run.state))break;await new Promise(r=>setTimeout(r,1000));}
 assert.equal(run.state,'completed');assert.ok(run.sessionId);assert.equal(run.exitCode,0);
 const first:any=await (await fetch(base+`/api/resources?session_id=${encodeURIComponent(run.sessionId)}`)).json();const repeated:any=await (await fetch(base+`/api/resources?session_id=${encodeURIComponent(run.sessionId)}`)).json();assert.deepEqual(first.summary,repeated.summary);assert.equal(first.sessions[0].projectId,input.projectId);assert.ok(first.summary.inputTokens>0);
 await page.goto(base+'/agents');await page.getByText(run.sessionId,{exact:false}).first().waitFor();await page.goto(base+'/resources');await page.getByText(run.sessionId,{exact:true}).first().waitFor();
 async function inspect(dir:string){for(const entry of await readdir(dir,{withFileTypes:true})){const p=join(dir,entry.name);if(entry.isDirectory())await inspect(p);else if(entry.name.endsWith('.json')){const s=await readFile(p,'utf8');assert.ok(!s.includes(input.prompt));assert.ok(!s.includes(input.goal));}}}await inspect(resolve('.data/v06-validation'));
 console.log(JSON.stringify({kind:'real',previewId:run.id,projectId:run.projectId,agentId:run.agentId,state:run.state,sessionId:run.sessionId,exitCode:run.exitCode,authorizedAt:run.authorizedAt,summary:first.summary,repeatStable:true,promptNotPersisted:true,pageVerified:true,permission:'workspace-read-only-tools-no-network',budgetEnforced:false}));
}finally{await browser.close();}
