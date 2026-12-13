import { createApp } from './app.js';
const port=Number(process.env.PORT??3000);
const host=process.env.HOST??'127.0.0.1';
const app=createApp();
if(process.env.NODE_ENV==='production')app.listen(port,host,()=>console.log(`AECC listening on ${host}:${port}`));
else app.listen(port,host,()=>console.log(`AECC API listening on ${host}:${port}`));

// Poll only operator-allowlisted registered sources, even while resource pages are closed.
const resourceTimer=setInterval(()=>void app.locals.collectResources().catch(()=>{}),5000);resourceTimer.unref();
