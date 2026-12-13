// Explicit real-data verification: reads only the two operator-supplied safe CLI metadata snapshots.
import { readFile,mkdir } from 'node:fs/promises';
import { resolve,join } from 'node:path';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { createApp } from '../server/app.js';
import { Registry } from '../server/registry.js';
import { AgentRegistry } from '../server/agent-registry.js';
const [inputA,inputB,dataPath,screenshot]=process.argv.slice(2);if(!inputA||!inputB||!dataPath)throw Error('Usage: smoke SAFE_SNAPSHOT_A SAFE_SNAPSHOT_B DATA_DIR [SCREENSHOT]');
const snapshots=await Promise.all([inputA,inputB].map(async p=>JSON.parse(await readFile(resolve(p),'utf8'))));assert.notEqual(snapshots[0].sessionId,snapshots[1].sessionId);assert.ok(snapshots.every(s=>s.dataKind==='real'&&s.event==='turn.completed'&&s.cliVersion==='0.166.0'));
const expectedTotal=snapshots.reduce((sum,s)=>sum+s.usage.input_tokens+s.usage.output_tokens,0);const dir=resolve(dataPath);await mkdir(dir,{recursive:true});process.env.AECC_DATA_DIR=dir;process.env.AECC_CODEX_SESSION_IDS=snapshots.map(s=>s.sessionId).join(',');process.env.AECC_CODEX_CLI_FILES=JSON.stringify(Object.fromEntries(snapshots.map((s,i)=>[s.sessionId,resolve(i===0?inputA:inputB)])));
const registry=new Registry(join(dir,'projects.json'));const agents=new AgentRegistry(join(dir,'agents.json'));
for(const [i,s] of snapshots.entries())if(!(await agents.list()).some(a=>a.sessionReference===s.sessionId))await agents.save({name:`AECC real development ${i+1}`,platform:'codex',sessionReference:s.sessionId,capabilities:['resource-test-vectors'],bindings:[{projectId:'aecc',maefTaskIds:['TASK-MODEL-RESOURCE-CENTER']}]},await registry.list());
let server=createApp({registry}).listen(0,'127.0.0.1');await once(server,'listening');const base=()=>`http://127.0.0.1:${(server.address() as any).port}`;
let browser:Awaited<ReturnType<typeof chromium.launch>>|undefined;
try{
 const query=async(path='/api/resources')=>{const response=await fetch(base()+path);assert.equal(response.status,200);return response.json() as Promise<any>};
 const first=await query();const repeat=await query();assert.deepEqual(first.summary,repeat.summary);assert.equal(first.summary.sessionCount,2);assert.equal(first.summary.inputTokens,snapshots.reduce((sum,s)=>sum+s.usage.input_tokens,0));assert.equal(first.summary.outputTokens,snapshots.reduce((sum,s)=>sum+s.usage.output_tokens,0));assert.equal(first.summary.totalTokens,expectedTotal);assert.equal(repeat.history.length,first.history.length);assert.equal((await query('/api/resources?project_id=maef')).sessions.length,0);
 await new Promise<void>(r=>server.close(()=>r()));process.env.AECC_CODEX_CLI_FILES='{}';process.env.AECC_CODEX_SESSION_IDS='';server=createApp({registry}).listen(0,'127.0.0.1');await once(server,'listening');const restarted=await query();assert.deepEqual(restarted.summary,first.summary);
 browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH??'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});const page=await browser.newPage();await page.goto(base()+'/resources');await page.getByRole('heading',{name:'已知累计快照合计'}).waitFor();assert.ok((await page.locator('.resource-summary').innerText()).includes(expectedTotal.toLocaleString('zh-CN')));await page.getByRole('button',{name:'查看用量详情'}).first().click();await page.getByText('本地观测耗时不等于 CPU 时间或准确推理时间。Token 消耗不代表研发质量。').waitFor();if(screenshot)await page.screenshot({path:screenshot,fullPage:true});
 await page.goto(base()+'/projects/aecc');await page.getByRole('button',{name:/资源统计/}).click();await page.getByRole('heading',{name:'项目资源',exact:true}).waitFor();assert.ok((await page.locator('.resource-summary').innerText()).includes(expectedTotal.toLocaleString('zh-CN')));
 console.log(JSON.stringify({dataKind:'real',independentSessions:snapshots.map(s=>s.sessionId),summary:first.summary,historyCount:first.history.length,repeatReadStable:true,restartWithoutSourcesStable:true,projectIsolation:true,pageVerified:true,model:null,cost:null}));
}finally{await browser?.close();await new Promise<void>(r=>server.close(()=>r()));}
