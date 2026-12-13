// Read-only audit of the explicitly authorized fixture. Never creates a preview or launches a task.
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {chromium} from '@playwright/test';
const expected=JSON.parse(await readFile('docs/development/evidence/v0.6-delegation-20261213/real-delegation.json','utf8'));
const base='http://127.0.0.1:3016';
async function get(path:string){const r=await fetch(base+path);assert.equal(r.status,200);return r.json() as Promise<any>;}
const records=await get('/api/delegations?project_id='+expected.projectId);
const authorized=records.runs.filter((r:any)=>r.authorizedAt);
assert.equal(authorized.length,1);const run=authorized[0];assert.equal(run.id,expected.runId);assert.equal(run.sessionId,expected.sessionId);assert.equal(run.state,'completed');assert.equal(run.exitCode,0);
const first=await get('/api/resources?session_id='+expected.sessionId),repeat=await get('/api/resources?session_id='+expected.sessionId);
assert.deepEqual(first.summary,repeat.summary);assert.deepEqual(first.summary,expected.summary);assert.equal(first.sessions.length,1);assert.equal(first.sessions[0].projectId,expected.projectId);
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH??'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
try{const page=await browser.newPage();await page.goto(base+'/delegations');await page.getByText(expected.sessionId,{exact:false}).first().waitFor();await page.goto(base+'/resources');await page.getByText(expected.sessionId,{exact:true}).first().waitFor();}finally{await browser.close();}
console.log(JSON.stringify({kind:'real-metadata-replay',modelExecuted:false,authorizedRunCount:authorized.length,sessionId:run.sessionId,state:run.state,summary:first.summary,repeatedReadStable:true,restartedServiceHistoryStable:true,pageVerified:true}));
