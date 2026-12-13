// Operator-run stdin filter, never launches or controls Codex. Do not tee raw JSONL to disk.
import { mkdir,open,rename } from 'node:fs/promises';
import { dirname,resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { projectCliEvent,closeCliStream,type CliSnapshot } from '../server/codex-cli.js';
const [output,version,kind]=process.argv.slice(2);if(!output||version!=='0.166.0'||kind&&!['real','simulated'].includes(kind))throw Error('Usage: collect-codex-events.ts OUTPUT 0.166.0 [real|simulated]');
const path=resolve(output);await mkdir(dirname(path),{recursive:true,mode:0o700});
let state:CliSnapshot|null=null;let buffer='';let overflow=false;
async function save(next:CliSnapshot|null){if(next===state||!next)return;const temp=path+'.'+randomUUID()+'.tmp';const file=await open(temp,'wx',0o600);try{await file.writeFile(JSON.stringify(next));}finally{await file.close();}await rename(temp,path);const first=!state;state=next;if(first)console.log(JSON.stringify({event:'snapshot_ready',sessionId:next.sessionId,source:'codex-cli-json',snapshot:path}));}
async function consume(line:string){let event;try{event=JSON.parse(line);}catch{return;}await save(projectCliEvent(state,event,version,Date.now(),kind==='simulated'?'simulated':'real'));}
// Bound individual raw lines; discard oversized item bodies without buffering the whole stream.
try{
 for await(const chunk of process.stdin){for(const part of chunk.toString().split(/(?<=\n)/)){
  if(!overflow){buffer+=part;if(Buffer.byteLength(buffer)>1024*1024){buffer='';overflow=true;}}
  if(part.endsWith('\n')){if(!overflow)await consume(buffer);buffer='';overflow=false;}
 }}
 if(buffer&&!overflow)await consume(buffer);
 await save(closeCliStream(state));
 if(state)console.log(JSON.stringify({sessionId:(state as CliSnapshot).sessionId,source:'codex-cli-json',snapshot:path}));
}catch{console.error('CLI metadata collection failed; snapshot may be stale');process.exitCode=1;}
