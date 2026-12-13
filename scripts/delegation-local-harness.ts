// Starts only an isolated AECC test harness; never confirms or launches a model task.
import {mkdtemp,mkdir,writeFile,realpath} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {Registry} from '../server/registry.js';
import {AgentRegistry} from '../server/agent-registry.js';
import {createApp} from '../server/app.js';
const exec=promisify(execFile);const workspace=await realpath(process.env.AECC_V06_TEST_WORKSPACE??await mkdtemp(join(tmpdir(),'aecc-v06-work-')));
if(process.env.AECC_V06_TEST_WORKSPACE){if((await exec('/usr/bin/git',['-C',workspace,'remote','get-url','origin'])).stdout.trim()!=='https://github.com/fixture/aecc-v06-sandbox.git')throw Error('Test repository mismatch');}
else{await writeFile(join(workspace,'README.md'),'AECC controlled delegation fixture. No private data.\n',{flag:'wx'});await exec('/usr/bin/git',['-c','init.templateDir=','init',workspace]);await exec('/usr/bin/git',['-C',workspace,'remote','add','origin','https://github.com/fixture/aecc-v06-sandbox.git']);}
const data=resolve('.data/v06-validation');await mkdir(data,{recursive:true});process.env.AECC_DATA_DIR=data;const registry=new Registry(join(data,'projects.json'));const existing=(await registry.list()).find(p=>p.repository==='fixture/aecc-v06-sandbox');const project=existing??await registry.save({name:'V0.6 隔离验证',repository:'fixture/aecc-v06-sandbox'});const agents=new AgentRegistry(join(data,'agents.json'));const agent=(await agents.list()).find(a=>a.name==='隔离 Codex 执行器'&&a.bindings.some(b=>b.projectId===project.id))??await agents.save({name:'隔离 Codex 执行器',platform:'codex',capabilities:['read-only-analysis'],bindings:[{projectId:project.id,maefTaskIds:[]}]},await registry.list());
process.env.AECC_DELEGATION_EXECUTOR='/opt/homebrew/lib/node_modules/@openai/codex/node_modules/@openai/codex-darwin-arm64/vendor/aarch64-apple-darwin/bin/codex';process.env.AECC_DELEGATION_WORKSPACES=JSON.stringify({[project.id]:{root:workspace,repository:project.repository}});process.env.AECC_DELEGATION_PROXY='http://127.0.0.1:10808';
const app=createApp({registry});app.listen(3016,'127.0.0.1',()=>console.log(JSON.stringify({url:'http://127.0.0.1:3016/delegations',projectId:project.id,agentId:agent.id,workspace,permission:'read-only',modelNotStarted:true})));
