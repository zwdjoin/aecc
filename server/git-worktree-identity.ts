import { execFile } from 'node:child_process';
import { lstat, realpath, stat } from 'node:fs/promises';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const git = '/usr/bin/git';
const safeEnv: NodeJS.ProcessEnv = {
  PATH: '/usr/bin:/bin',
  HOME: '/tmp',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_OPTIONAL_LOCKS: '0',
  GIT_CONFIG_GLOBAL: '/dev/null',
};

export interface GitWorktreeIdentity {
  requestedPath: string;
  worktreePath: string;
  gitDirectory: string;
  commonDirectory: string;
  topLevel: string;
  branch: string | null;
  bare: boolean;
  dirty: boolean;
  untracked: boolean;
  ignoredUntracked: boolean;
  originRepository: string | null;
}

/** Read-only Git identity/containment inspection. It never creates, prunes, or releases worktrees. */
export async function inspectGitWorktree(input: {
  path: string;
  allowedRoot: string;
  expectedCommonDirectory?: string;
}): Promise<GitWorktreeIdentity> {
  if (!isAbsolute(input.path) || !isAbsolute(input.allowedRoot)) throw new Error('Absolute workspace paths are required');
  const requestedPath = resolve(input.path);
  const allowedRoot = await realpath(input.allowedRoot);
  const requestedStat = await lstat(requestedPath);
  if (requestedStat.isSymbolicLink() || !requestedStat.isDirectory()) throw new Error('Workspace path must be a real directory');
  const worktreePath = await realpath(requestedPath);
  const rel = relative(allowedRoot, worktreePath);
  if (rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) throw new Error('Workspace escapes allowed root');
  const dotGit = await lstat(resolve(worktreePath, '.git'));
  if (dotGit.isSymbolicLink() || !(dotGit.isDirectory() || dotGit.isFile())) throw new Error('Invalid .git entry');

  const run = async (args: string[]) => (await exec(git, ['-C', worktreePath, ...args], {
    env: safeEnv, timeout: 5000, maxBuffer: 64 * 1024,
  })).stdout.trim();
  const topLevel = await realpath(await run(['rev-parse', '--show-toplevel']));
  const gitDirectory = await realpath(await run(['rev-parse', '--absolute-git-dir']));
  const commonDirectory = await realpath(await run(['rev-parse', '--path-format=absolute', '--git-common-dir']));
  if (topLevel !== worktreePath) throw new Error('Git worktree root does not match configured path');
  if (input.expectedCommonDirectory === undefined) {
    const commonRel = relative(allowedRoot, commonDirectory);
    if (commonRel === '..' || commonRel.startsWith(`..${sep}`) || isAbsolute(commonRel)) {
      throw new Error('Git common directory escapes allowed root');
    }
  }
  const commonStat = await stat(commonDirectory);
  if (!commonStat.isDirectory()) throw new Error('Git common directory is invalid');
  if (input.expectedCommonDirectory !== undefined) {
    if (!isAbsolute(input.expectedCommonDirectory) || commonDirectory !== await realpath(input.expectedCommonDirectory)) {
      throw new Error(`Git repository identity mismatch: expected ${await realpath(input.expectedCommonDirectory)}, got ${commonDirectory}`);
    }
  }
  const bare = (await run(['rev-parse', '--is-bare-repository'])) === 'true';
  if (bare) throw new Error('Bare repositories cannot be bound as workspaces');
  const branchValue = await run(['symbolic-ref', '--quiet', '--short', 'HEAD']).catch(() => '');
  const originUrl = await run(['remote', 'get-url', 'origin']).catch(() => '');
  const originRepository = githubRepository(originUrl);
  const status = await run(['-c', 'core.fsmonitor=false', 'status', '--porcelain=v1', '--untracked-files=all', '--ignored=matching']);
  const statusLines = status ? status.split('\n') : [];
  return {
    requestedPath, worktreePath, gitDirectory, commonDirectory, topLevel,
    branch: branchValue || null, bare, dirty: statusLines.length > 0,
    untracked: statusLines.some((line) => line.startsWith('??')),
    ignoredUntracked: statusLines.some((line) => line.startsWith('!!')), originRepository,
  };
}

function githubRepository(remote: string): string | null {
  if (!remote) return null;
  try {
    const url = new URL(remote);
    if (url.hostname.toLowerCase() !== 'github.com') return null;
    const parts = url.pathname.replace(/^\//, '').replace(/\.git$/i, '').split('/');
    return parts.length === 2 && parts.every(Boolean) ? `${parts[0]}/${parts[1]}`.toLowerCase() : null;
  } catch {
    const match = remote.match(/^(?:git@github\.com:|ssh:\/\/git@github\.com\/)([^/]+\/[^/]+?)(?:\.git)?$/i);
    return match ? match[1].toLowerCase() : null;
  }
}
