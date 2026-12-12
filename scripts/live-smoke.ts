import {GitHub} from '../server/github.js';
import {defaults} from '../server/registry.js';
let requestCount=0;
const github=new GitHub((async(input,init)=>{requestCount++;return fetch(input,init);}) as typeof fetch);
const results=[];
for(const project of defaults){const before=requestCount;const s=await github.snapshot(project);const after=requestCount;await github.snapshot(project);results.push({project:s.repository,fetchedAt:s.fetchedAt,attemptedAt:s.attemptedAt,issues:s.issues.length,pulls:s.pulls.length,runs:s.runs.length,milestones:s.milestones.length,errors:s.errors,stale:s.stale,requests:after-before,cacheHitRequests:requestCount-after});}
console.log(JSON.stringify({credentialMode:process.env.GITHUB_TOKEN?'server environment credential configured':'anonymous public GET',results,totalRequests:requestCount,formalAcceptance:'not performed'},null,2));
if(results.some(r=>r.errors.length))process.exitCode=1;
