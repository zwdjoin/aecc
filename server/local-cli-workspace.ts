import { realpath } from 'node:fs/promises';
import { isAbsolute, relative, sep } from 'node:path';
import type { CoreBootstrap } from './core-bootstrap.js';
import type { AuthenticatedPrincipal } from './principal-contract.js';
import { CliError } from './cli.js';
import { checkGitConfiguration } from './git-configuration-safety.js';
import { inspectGitWorktree } from './git-worktree-identity.js';
import { WorkspaceLifecycleRepository } from './workspace-lifecycle.js';

function contained(path: string, root: string): boolean {
  const value = relative(root, path);
  return value !== '..' && !value.startsWith(`..${sep}`) && !isAbsolute(value);
}

export async function localWorkspaceRequest(core: CoreBootstrap, principal: AuthenticatedPrincipal, path: string,
  options: {method?: string; body?: unknown}): Promise<unknown> {
  const route = /^\/api\/v1\/projects\/([^/]+)\/workspaces(?:\/(.*))?$/.exec(path);
  if (!route) throw new CliError('USAGE', 'Unsupported Workspace operation.');
  const projectId = decodeURIComponent(route[1]!);
  const parts = route[2]?.split('/').map(decodeURIComponent) ?? [];
  const authorize = () => {
    if (!core.localBootstrap.authorize(principal, projectId, 'workspace:read')) throw new CliError('FORBIDDEN', 'Workspace read permission or active membership is missing.');
  };
  authorize(); // No caller filesystem path is touched before authorization.
  const repository = new WorkspaceLifecycleRepository(core.database);
  if ((options.method ?? 'GET') === 'GET') return core.database.readSnapshot(() => {
    authorize();
    if (!parts.length) return repository.list(projectId);
    const workspace = repository.get(projectId, parts[0]!);
    if (!workspace) throw new CliError('NOT_FOUND', 'Workspace not found in Project.');
    if (parts.length === 1) return workspace;
    if (parts.length === 2 && parts[1] === 'leases') {
      const bound = core.database.read(db => db.prepare('SELECT 1 FROM runtime_workspace_physical_bindings WHERE project_id=? AND workspace_id=?').get(projectId, workspace.id));
      return {leases: repository.listLeases(projectId, workspace.id), physicalFencing: bound ? 'process_group_supervision' : 'not_verified'};
    }
    throw new CliError('USAGE', 'Unsupported Workspace query.');
  });
  if (parts.length !== 1 || parts[0] !== 'inspect' || options.method !== 'POST') throw new CliError('USAGE', 'Workspace mutations are unavailable.');
  const input = options.body as Record<string, unknown> | null;
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(key => !['path','expectedCommonDirectory'].includes(key)) || typeof input.path !== 'string' || !isAbsolute(input.path) ||
      (input.expectedCommonDirectory !== undefined && (typeof input.expectedCommonDirectory !== 'string' || !isAbsolute(input.expectedCommonDirectory)))) throw new CliError('USAGE', 'Inspection accepts absolute path and optional expectedCommonDirectory only.');
  const roots = (process.env.AECC_WORKSPACE_ROOTS ?? '').split(',').filter(Boolean);
  if (!roots.length || roots.some(root => !isAbsolute(root))) throw new CliError('FORBIDDEN', 'Trusted absolute AECC_WORKSPACE_ROOTS must be configured before inspection.');
  const project = (await core.projectRegistry.list()).find(item => item.id === projectId);
  if (!project) throw new CliError('NOT_FOUND', 'Project not found.');
  const canonicalRoots = await Promise.all(roots.map(root => realpath(root)));
  const canonicalPath = await realpath(input.path);
  const allowedRoot = canonicalRoots.find(root => contained(canonicalPath, root));
  if (!allowedRoot) throw new CliError('FORBIDDEN', 'Workspace path is outside trusted roots.');
  if (input.expectedCommonDirectory !== undefined) {
    const common = await realpath(input.expectedCommonDirectory as string);
    if (!canonicalRoots.some(root => contained(common, root))) throw new CliError('FORBIDDEN', 'Expected common directory is outside trusted roots.');
  }
  try { await checkGitConfiguration(input.path, allowedRoot); }
  catch { throw new CliError('FORBIDDEN', 'Workspace Git configuration or submodules are unsupported.'); }
  const identity = await inspectGitWorktree({path: input.path, allowedRoot, ...(input.expectedCommonDirectory ? {expectedCommonDirectory: input.expectedCommonDirectory as string} : {})});
  if (!identity.originRepository || identity.originRepository !== project.repository.toLowerCase()) throw new CliError('FORBIDDEN', 'Git origin does not match the Project repository.');
  core.database.readSnapshot(db => {
    authorize(); // Final authorization and repository identity share one SQLite snapshot.
    const current = db.prepare('SELECT repository FROM core_project_registry_settings WHERE project_id=?').get(projectId) as {repository: string} | undefined;
    if (!current || current.repository !== project.repository) throw new CliError('FORBIDDEN', 'Project repository changed during inspection.');
  });
  return {projectId, repository: project.repository, inspection: 'read_only', bindingPersisted: false, physicalFencing: 'not_verified', cleanupEligibility: 'not_assessed', identity};
}
