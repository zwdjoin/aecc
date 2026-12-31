import { createHash, randomUUID } from 'node:crypto';
import { lstatSync, mkdirSync, realpathSync } from 'node:fs';
import { homedir, userInfo } from 'node:os';
import { dirname, join, parse, resolve } from 'node:path';
import { createCoreBootstrap, type CoreBootstrap } from './core-bootstrap.js';
import { CliError } from './cli.js';
import { PlanningError } from './planning-application.js';
import { localWorkspaceRequest } from './local-cli-workspace.js';
import { localPlanningRequest } from './local-cli-planning.js';
import type { AuthenticatedPrincipal } from './principal-contract.js';

/** The CLI runs with the OS user's authority. No socket, bearer token or caller-supplied identity is involved. */
export function localProcessPrincipal(): AuthenticatedPrincipal {
  const user = userInfo();
  if (!Number.isSafeInteger(user.uid) || user.uid < 0 || typeof process.geteuid !== 'function' || (user.uid !== process.geteuid() || (typeof process.getuid === 'function' && process.getuid() !== process.geteuid()) ||
      (typeof process.getgid === 'function' && typeof process.getegid === 'function' && process.getgid() !== process.getegid()))) {
    throw new CliError('FORBIDDEN', 'Local Core requires a non-elevated POSIX user process.');
  }
  return Object.freeze({ id: `os-${createHash('sha256').update(`${user.uid}:${user.homedir}`).digest('hex')}`,
    kind: 'human_user', issuer: 'aecc-local-process' });
}

function assertPrivateFile(path: string, uid: number): void {
  try {
    const item = lstatSync(path);
    if (!item.isFile() || item.isSymbolicLink() || item.nlink !== 1 || item.uid !== uid || (item.mode & 0o077) !== 0) {
      throw new CliError('FORBIDDEN', `Local Core file must be private, owned by the current OS user, and not linked: ${path}`);
    }
  } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
}

function privateDirectory(path: string): string {
  const absolute = resolve(path);
  const uid = userInfo().uid;
  // Reject aliasing before mkdir/open, including existing symlink parents.
  const pending: string[] = [];
  for (let current = absolute; current !== parse(current).root; current = dirname(current)) pending.push(current);
  for (const current of pending.reverse()) {
    try {
      const item = lstatSync(current);
      if (item.isSymbolicLink()) throw new CliError('FORBIDDEN', `Symlink data-directory component is not allowed: ${current}`);
      if (!item.isDirectory() || (item.uid !== 0 && item.uid !== uid) || ((item.mode & 0o022) !== 0 && !((item.mode & 0o1000) !== 0 && item.uid === 0))) {
        throw new CliError('FORBIDDEN', `Data-directory ancestors must not be writable by other OS users: ${current}`);
      }
    }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
  }
  mkdirSync(absolute, { recursive: true, mode: 0o700 });
  const stat = lstatSync(absolute);
  if (!stat.isDirectory() || stat.uid !== uid || (stat.mode & 0o077) !== 0 || realpathSync(absolute) !== absolute) {
    throw new CliError('FORBIDDEN', 'Local Core data directory must be a private directory owned by the current OS user (mode 0700).');
  }
  for (const name of ['core.sqlite', 'core.sqlite-wal', 'core.sqlite-shm', 'projects.json']) assertPrivateFile(join(absolute, name), uid);
  return absolute;
}

export interface LocalCliCore {
  request(path: string, options?: { method?: string; body?: unknown }): Promise<unknown>;
  close(): void;
}

export function openLocalCliCore(): LocalCliCore {
  const principal = localProcessPrincipal();
  const directory = privateDirectory(process.env.AECC_DATA_DIR ?? join(homedir(), '.local', 'share', 'aecc'));
  const core = createCoreBootstrap({ databasePath: join(directory, 'core.sqlite'), legacyProjectsPath: join(directory, 'projects.json') });
  return {
    close: () => core.close(),
    async request(path, options = {}) {
      try { return await dispatch(core, principal, path, options, directory); }
      catch (error) {
        if (error instanceof CliError) throw error;
        if (error instanceof PlanningError) throw new CliError(error.status === 403 ? 'FORBIDDEN' : error.status === 404 ? 'NOT_FOUND' : 'REQUEST_FAILED', error.message, error.status);
        throw new CliError('REQUEST_FAILED', error instanceof Error ? error.message : 'Local Core operation failed.');
      }
    }
  };
}

async function dispatch(core: CoreBootstrap, principal: AuthenticatedPrincipal, path: string,
  options: { method?: string; body?: unknown }, dataDirectory: string): Promise<unknown> {
  const method = options.method ?? 'GET';
  if (path === '/api/bootstrap/status' && method === 'GET') return { ...core.localBootstrap.status(), providerAvailable: true, transport: 'local-process', coreReady: true };
  if (path === '/api/projects') {
    if (method === 'GET') {
      const projects = await core.projectRegistry.list();
      const ids = new Set(core.localBootstrap.authorizeProjects(principal, projects.map(p => p.id), ['project:read']));
      return projects.filter(project => ids.has(project.id));
    }
    if (method === 'POST') {
      if (!core.localBootstrap.status().initialized) return core.localBootstrap.initializeForLocalProcess(principal, options.body);
      return core.localBootstrap.createProject(principal, options.body);
    }
  }
  const projectUpdate = /^\/api\/projects\/([^/]+)$/.exec(path);
  if (projectUpdate && method === 'PUT') {
    const id = decodeURIComponent(projectUpdate[1]!);
    return core.database.transaction(() => {
      const required = ['project:write', 'project:repository:bind'] as const;
      if (core.localBootstrap.authorizeMany(principal, id, required).length !== required.length) {
        throw new CliError('FORBIDDEN', 'Project update requires active membership and write/repository Grants.');
      }
      return core.projectRegistry.saveSync(options.body, id);
    });
  }
  const executeRoute = /^\/api\/v1\/projects\/([^/]+)\/runs\/([^/]+)\/(execute|reconcile)$/.exec(path);
  if (executeRoute && method === 'POST') {
    const projectId = decodeURIComponent(executeRoute[1]!), runId = decodeURIComponent(executeRoute[2]!);
    const input = options.body;
    if (executeRoute[3] === 'reconcile') {
      if (!input || typeof input !== 'object' || Array.isArray(input) ||
          Object.keys(input).some(key => !['expectedVersion', 'processStopped'].includes(key))) throw new CliError('USAGE', 'Invalid reconciliation input.');
      if (core.localBootstrap.authorizeMany(principal, projectId, ['run:write', 'project:read', 'workspace:read']).length !== 3) throw new CliError('FORBIDDEN', 'Run write Grant required.');
      const project = (await core.projectRegistry.list()).find(p => p.id === projectId);
      if (!project) throw new CliError('NOT_FOUND', 'Project not found.');
      const { codexExecutionConfig, reconcileCodex } = await import('./codex-execution.js');
      return reconcileCodex(core.planningApi.executionRuns, codexExecutionConfig(process.env), {
        projectId, runId, ...input as { expectedVersion: number; processStopped: boolean }, database: core.database, repository: project.repository,
        context: { actor: { type: 'principal', id: principal.id }, correlationId: randomUUID() }
      });
    }
    if (!input || typeof input !== 'object' || Array.isArray(input) ||
        Object.keys(input).some(key => !['expectedVersion', 'prompt', 'timeoutMs'].includes(key))) {
      throw new CliError('USAGE', 'Execution requires expectedVersion, prompt and timeoutMs.');
    }
    if (core.localBootstrap.authorizeMany(principal, projectId, ['run:write', 'project:read', 'evidence:write', 'workspace:read']).length !== 4) {
      throw new CliError('FORBIDDEN', 'Active project membership and run, evidence, and workspace Grants are required.');
    }
    const project = (await core.projectRegistry.list()).find(p => p.id === projectId);
    if (!project) throw new CliError('NOT_FOUND', 'Project not found.');
    const { codexExecutionConfig, executeCodex } = await import('./codex-execution.js');
    const data = input as { expectedVersion: number; prompt: string; timeoutMs: number };
    const attempt = await executeCodex(core.planningApi.executionRuns, codexExecutionConfig(process.env), {
      projectId, runId, ...data, database: core.database, repository: project.repository, artifactDirectory: privateDirectory(join(dataDirectory, 'provider-artifacts')),
      context: { actor: { type: 'principal', id: principal.id }, correlationId: randomUUID() }
    });
    const run = core.planningApi.executionRuns.getRun(projectId, runId)!;
    const evidence = core.planningApi.evidence.createEvidence(projectId, {
      claim: `Codex execution recorded with Attempt status ${attempt.status}; this record does not attest tests or acceptance.`,
      sources: [{ sourceKind: 'provider', sourceRef: `aecc:run:${runId}:attempt:${attempt.id}`, sourceVersion: String(attempt.aggregateVersion) }],
      subjects: [{ subjectType: 'task', subjectId: run.taskId, relation: 'execution' }]
    }, { actor: { type: 'principal', id: principal.id }, correlationId: randomUUID() });
    return { attempt, evidenceId: evidence.id };
  }
  const verification = /^\/api\/v1\/projects\/([^/]+)\/evidence\/([^/]+)\/verification$/.exec(path);
  if (verification && options.method === 'POST' && options.body && typeof options.body === 'object') {
    const projectId = decodeURIComponent(verification[1]!), evidenceId = decodeURIComponent(verification[2]!);
    const input = options.body as Record<string, unknown>;
    if (!core.localBootstrap.authorize(principal, projectId, 'evidence:verify')) throw new CliError('FORBIDDEN', 'Evidence verification Grant required.');
    const record = core.planningApi.evidence.getEvidence(projectId, evidenceId);
    if (input.status === 'verified' && record?.current.sources.some(source => source.sourceKind === 'provider')) {
      const { verifyProviderEvidence } = await import('./provider-evidence-verifier.js');
      const verified = await verifyProviderEvidence(core, projectId, evidenceId);
      return core.database.transaction(() => {
        if (!core.localBootstrap.authorize(principal, projectId, 'evidence:verify')) throw new CliError('FORBIDDEN', 'Evidence verification Grant expired or revoked.');
        const record = core.planningApi.evidence.verifyEvidence(projectId, evidenceId, input.expectedVersion as number,
          'verified', principal.id, verified.method, verified.result, input.observedAt as string,
          {actor: {type: 'principal', id: principal.id}, correlationId: randomUUID()});
        if (!record) throw new CliError('REQUEST_FAILED', 'Evidence version changed during verification.');
        return record;
      });
    }
    if (typeof input.method === 'string' && input.method.startsWith('aecc-provider-')) {
      throw new CliError('FORBIDDEN', 'Reserved provider verification method.');
    }
  }
  if (/^\/api\/v1\/projects\/[^/]+\/workspaces(?:\/|$)/.test(path)) return localWorkspaceRequest(core, principal, path, options);
  return localPlanningRequest(core, principal, path, options);
}
