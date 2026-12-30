import { createHash } from 'node:crypto';
import { lstatSync, mkdirSync, realpathSync } from 'node:fs';
import { homedir, userInfo } from 'node:os';
import { dirname, join, parse, resolve } from 'node:path';
import { createCoreBootstrap, type CoreBootstrap } from './core-bootstrap.js';
import { CliError } from './cli.js';
import { EvidenceRegistryService, GoalTreeService, TaskService, PlanningError, type PlanningAuthorization, type PlanningPermission } from './planning-application.js';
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
  const assertAllowed = (projectId: string, permission: PlanningPermission) => {
    if (!core.localBootstrap.authorize(principal, projectId, permission)) throw new CliError('FORBIDDEN', 'Project membership or operation Grant is missing, expired, or revoked.');
  };
  const authorization: PlanningAuthorization = { assertAllowed(context, permission) {
    if (context.principalId !== principal.id) throw new CliError('FORBIDDEN', 'Untrusted local principal.');
    assertAllowed(context.projectId, permission);
  } };
  return {
    close: () => core.close(),
    async request(path, options = {}) {
      try { return await dispatch(core, principal, authorization, assertAllowed, path, options); }
      catch (error) {
        if (error instanceof CliError) throw error;
        if (error instanceof PlanningError) throw new CliError(error.status === 403 ? 'FORBIDDEN' : error.status === 404 ? 'NOT_FOUND' : 'REQUEST_FAILED', error.message, error.status);
        throw new CliError('REQUEST_FAILED', error instanceof Error ? error.message : 'Local Core operation failed.');
      }
    }
  };
}

async function dispatch(core: CoreBootstrap, principal: AuthenticatedPrincipal, authorization: PlanningAuthorization,
  assertAllowed: (projectId: string, permission: PlanningPermission) => void, path: string,
  options: { method?: string; body?: unknown }): Promise<unknown> {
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
  const route = /^\/api\/v1\/projects\/([^/]+)\/(.+)$/.exec(path);
  if (!route || method !== 'GET') throw new CliError('USAGE', 'This operation is not supported by the local Core transport.');
  const projectId = decodeURIComponent(route[1]!);
  const context = { principalId: principal.id, projectId };
  const dependencies = core.planningApi;
  if (route[2] === 'goal-tree') return new GoalTreeService(dependencies.projects, dependencies.planning, authorization).tree(context);
  if (route[2] === 'tasks') return new TaskService(dependencies.projects, dependencies.planning, authorization).list(context);
  if (route[2] === 'evidence') return new EvidenceRegistryService(dependencies.projects, dependencies.planning, authorization, dependencies.evidence).list(context);
  if (route[2] === 'runs') { assertAllowed(projectId, 'run:read'); return dependencies.executionRuns.listRuns(projectId); }
  if (route[2] === 'interventions') { assertAllowed(projectId, 'intervention:read'); return dependencies.interventions.list(projectId); }
  const run = /^runs\/([^/]+)$/.exec(route[2]!);
  if (run) {
    assertAllowed(projectId, 'run:read');
    const record = dependencies.executionRuns.getRun(projectId, decodeURIComponent(run[1]!));
    if (!record) throw new CliError('NOT_FOUND', 'Run not found.');
    return record;
  }
  throw new CliError('USAGE', 'This operation is not supported by the local Core transport.');
}
