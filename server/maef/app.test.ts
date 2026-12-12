import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, symlink, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../app.js';
import { Registry, WorkspaceBindings } from '../registry.js';

test('MAEF route uses only the registered project binding and confines it to allowed roots', async () => {
 const dir=await mkdtemp(join(tmpdir(),'aecc-maef-route-'));
 const allowed=join(dir,'projects');const maefRoot=join(allowed,'maef');const otherRoot=join(allowed,'uim');const outside=join(dir,'outside');
 await Promise.all([mkdir(maefRoot,{recursive:true}),mkdir(otherRoot,{recursive:true}),mkdir(outside,{recursive:true})]);
 const bindings=new WorkspaceBindings(join(dir,'data','workspaces.json'));
 await bindings.bind('maef','zwdjoin/maef',maefRoot,[allowed]);await bindings.bind('uim','zwdjoin/uim',otherRoot,[allowed]);
 await assert.rejects(bindings.bind('aecc','zwdjoin/aecc',outside,[allowed]));
 const link=join(allowed,'escape');await symlink(outside,link);await assert.rejects(bindings.bind('aecc','zwdjoin/aecc',link,[allowed]));
 const mode=(await stat(join(dir,'data','workspaces.json'))).mode&0o777;assert.equal(mode,0o600);
 const calls:string[]=[];
 const fake={recover:async(projectId:string,workspace:string)=>{calls.push(`${projectId}:${workspace}`);return {adapterStatus:'available',projectId,workspace,fetchedAt:'2026-12-12T00:00:00Z',maefVersion:'0.3.25',nativeExitCode:0,native:{status:'RECOVERY_INFO_ONLY'},diagnostics:[]};}};
 const server=createApp({registry:new Registry(join(dir,'projects.json')),bindings,maef:fake as any}).listen(0,'127.0.0.1');
 await new Promise<void>(resolve=>server.once('listening',resolve));const port=(server.address() as any).port;const base=`http://127.0.0.1:${port}/api/projects`;
 try {
  const a=await fetch(`${base}/maef/maef-recovery?workspace=${encodeURIComponent(outside)}`);assert.equal(a.status,200);assert.equal((await a.json() as any).workspace,maefRoot);
  const b=await fetch(`${base}/uim/maef-recovery`);assert.equal(b.status,200);assert.equal((await b.json() as any).projectId,'uim');
  await new Registry(join(dir,'projects.json')).save({name:'Forked MAEF',repository:'fork/maef'},'maef');
  const mismatch=await fetch(`${base}/maef/maef-recovery`);assert.equal(mismatch.status,200);const mismatchBody:any=await mismatch.json();assert.equal(mismatchBody.adapterStatus,'binding_mismatch');assert.equal(mismatchBody.repository,'fork/maef');assert.equal(mismatchBody.boundRepository,'zwdjoin/maef');
  assert.equal((await fetch(`${base}/missing/maef-recovery`)).status,404);
  assert.deepEqual(calls,[`maef:${maefRoot}`,`uim:${otherRoot}`]);
  const raw=await readFile(join(dir,'data','workspaces.json'),'utf8');assert.ok(!raw.includes(outside));
 } finally {server.close();await rm(dir,{recursive:true,force:true});}
});
