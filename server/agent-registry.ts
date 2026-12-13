import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { Project } from './registry.js';
import { InputError } from './registry.js';

export type AgentPlatform = 'codex' | 'claude-code' | 'self-hosted' | 'other';
export interface AgentBinding { projectId: string; maefTaskIds: string[] }
export interface AgentRecord {
 id: string;
 name: string;
 platform: AgentPlatform;
 sessionReference: string | null;
 model: string | null;
 runtimeEnvironment: string | null;
 capabilities: string[];
 bindings: AgentBinding[];
 createdAt: string;
 updatedAt: string;
}

const platforms = new Set<AgentPlatform>(['codex', 'claude-code', 'self-hosted', 'other']);
function validate(input: any, projects: Project[], id: string = randomUUID(), createdAt = new Date().toISOString()): AgentRecord {
 if (!input || typeof input.name !== 'string' || !input.name.trim() || input.name.length > 100 || !platforms.has(input.platform)) throw new InputError('请提供有效 Agent 名称和平台');
 if (!Array.isArray(input.capabilities) || input.capabilities.length > 12 || input.capabilities.some((item: unknown) => typeof item !== 'string' || !item.trim() || item.length > 60)) throw new InputError('Agent 能力配置无效');
 if (!Array.isArray(input.bindings) || input.bindings.length > 100) throw new InputError('Agent 项目绑定无效');
 for (const field of ['sessionReference', 'model', 'runtimeEnvironment']) if (input[field] !== undefined && input[field] !== null && (typeof input[field] !== 'string' || input[field].length > 256)) throw new InputError(`Agent ${field} 配置无效`);
 const seen = new Set<string>();
 const bindings = input.bindings.map((binding: any) => {
  if (!binding || typeof binding.projectId !== 'string' || !projects.some(project => project.id === binding.projectId) || seen.has(binding.projectId)) throw new InputError('Agent 只能绑定已注册项目，且每个项目只能绑定一次');
  seen.add(binding.projectId);
  const taskIds = binding.maefTaskIds ?? [];
  if (!Array.isArray(taskIds) || taskIds.length > 100 || taskIds.some((value: unknown) => typeof value !== 'string' || !value.trim() || value.length > 200)) throw new InputError('MAEF 任务关联必须是明确的任务 ID');
  return { projectId: binding.projectId, maefTaskIds: [...new Set<string>((taskIds as string[]).map(value => value.trim()))] };
 });
 return { id, name: input.name.trim(), platform: input.platform as AgentPlatform, sessionReference: input.sessionReference?.trim() || null, model: input.model?.trim() || null, runtimeEnvironment: input.runtimeEnvironment?.trim() || null, capabilities: [...new Set<string>((input.capabilities as string[]).map(item => item.trim()))], bindings, createdAt, updatedAt: new Date().toISOString() };
}

export class AgentRegistry {
 private queue: Promise<unknown> = Promise.resolve();
 constructor(private path: string) {}
 async list(): Promise<AgentRecord[]> {
  try {
   const value = JSON.parse(await readFile(this.path, 'utf8'));
   if (!Array.isArray(value)) throw new Error('Invalid agent registry');
   return value.map(item => validate(item, item.bindings?.map((binding: AgentBinding) => ({ id: binding.projectId })) as Project[], item.id, item.createdAt));
  } catch (error: any) { if (error.code === 'ENOENT') return []; throw error; }
 }
 save(input: unknown, projects: Project[], id?: string, scope?: string): Promise<AgentRecord> {
  const run = async () => {
   const records = await this.list();
   if (id && !records.some(agent => agent.id === id)) throw new InputError('Agent 不存在');
   const prior = records.find(agent => agent.id === id);
   if(scope){const value=input as any;if(!prior||!prior.bindings.some(b=>b.projectId===scope)||!Array.isArray(value?.bindings)||value.bindings.some((b:any)=>b.projectId!==scope))throw new InputError('项目范围 Agent 配置无效');input={...value,bindings:[...prior.bindings.filter(b=>b.projectId!==scope),...value.bindings]};}
   const nextRecord = validate(input, projects, id ?? randomUUID(), prior?.createdAt);
   const next = prior ? records.map(agent => agent.id === id ? nextRecord : agent) : [...records, nextRecord];
   await mkdir(dirname(this.path), { recursive: true, mode: 0o700 });
   await writeFile(this.path + '.tmp', JSON.stringify(next, null, 2), { mode: 0o600 });
   await rename(this.path + '.tmp', this.path);
   return nextRecord;
  };
  const result = this.queue.then(run); this.queue = result.catch(() => {}); return result;
 }
}
