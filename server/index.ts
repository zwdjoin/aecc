import { createApp } from './app.js';
import { createCoreBootstrap } from './core-bootstrap.js';
const port=Number(process.env.PORT??3000);
const host=process.env.HOST??'127.0.0.1';
const core=createCoreBootstrap();
const app=createApp({registry:core.projectRegistry,planningApi:core.planningApi,localBootstrap:core.localBootstrap,
 authorizationIdentity:core.planningApi.identity && 'authorizeProjects' in core.planningApi.identity
  ? core.planningApi.identity as import('./app.js').AppAuthorizationIdentity : undefined});
const server=app.listen(port,host,()=>console.log(`AECC listening on ${host}:${port}`));

// Poll only operator-allowlisted registered sources, even while resource pages are closed.
const resourceTimer=setInterval(()=>void app.locals.collectResources().catch(()=>{}),5000);resourceTimer.unref();

let shuttingDown=false;
function shutdown(signal:string){
 if(shuttingDown)return;
 shuttingDown=true;
 clearInterval(resourceTimer);
 server.close(error=>{
  core.close();
  if(error){console.error(`AECC shutdown after ${signal} failed`,error);process.exitCode=1;}
 });
}
process.once('SIGINT',()=>shutdown('SIGINT'));
process.once('SIGTERM',()=>shutdown('SIGTERM'));
