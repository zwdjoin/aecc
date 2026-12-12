import express from 'express';
import { resolve } from 'node:path';
import { Registry, InputError } from './registry.js';
import { GitHub } from './github.js';
export function createApp(options:{registry?:Registry;github?:GitHub;dist?:string}={}){
 const app=express(); const registry=options.registry??new Registry(resolve(process.env.AECC_DATA_DIR??'.data','projects.json'));const github=options.github??new GitHub();
 app.disable('x-powered-by');
 app.use((_req,res,next)=>{res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');next();});
 app.use('/api',(req,res,next)=>{
 // Cross-site reads and config writes must not expose a local authenticated proxy.
 const origin=req.headers.origin; const expected=`${req.protocol}://${req.get('host')}`;
 if((origin && origin!==expected) || req.headers['sec-fetch-site']==='cross-site') {res.status(403).json({error:'不允许跨来源访问'});return;}
 next();
 });
 app.use(express.json({limit:'32kb'}));
 app.get('/api/projects',async(_req,res,next)=>{try{res.json(await registry.list());}catch(e){next(e);}});
 app.post('/api/projects',async(req,res,next)=>{try{res.status(201).json(await registry.save(req.body));}catch(e){next(e);}});
 app.put('/api/projects/:id',async(req,res,next)=>{try{res.json(await registry.save(req.body,req.params.id));}catch(e){next(e);}});
 app.get('/api/projects/:id/snapshot',async(req,res,next)=>{try{const p=(await registry.list()).find(x=>x.id===req.params.id);if(!p){res.status(404).json({error:'项目不存在'});return;}res.json(await github.snapshot(p,req.query.refresh==='1'));}catch(e){next(e);}});
 app.use('/api',(_req,res)=>{res.status(404).json({error:'接口不存在'});});
 app.use(express.static(options.dist??resolve('dist')));
 app.get('/{*path}',(_req,res)=>{res.sendFile(resolve(options.dist??'dist','index.html'));});
 app.use((error:any,_req:express.Request,res:express.Response,_next:express.NextFunction)=>{res.status(error instanceof InputError || error.type==='entity.parse.failed'?400:500).json({error:error instanceof InputError?error.message:'请求处理失败'});});
 return app;
}
