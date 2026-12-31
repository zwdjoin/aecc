import { fork, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createHash, randomUUID } from 'node:crypto';
import { lstat, realpath, open, unlink, constants } from 'node:fs/promises';
import { writeSync, ftruncateSync, fsyncSync } from 'node:fs';
import { StringDecoder } from 'node:string_decoder';
import { hostname, userInfo } from 'node:os';
import { isAbsolute, dirname, join } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { checkGitConfiguration } from './git-configuration-safety.js';
import { inspectGitWorktree } from './git-worktree-identity.js';
import { projectCliEvent, type CliSnapshot } from './codex-cli.js';
import type { ExecutionRunRepository, RunAttemptRecord, VersionedJson } from './execution-runs.js';
import { verifyContainment, policyOverrides, writePolicyOverrides, type SandboxProbeObservation } from './execution-policy.js';
import type { DomainEventContext } from './domain-events.js';
import type { CoreDatabase } from './core-database.js';
import { WorkspaceExecutionLease } from './workspace-execution.js';

const exec = promisify(execFile);
const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const json = (v: Record<string, unknown>): VersionedJson => ({ schema_version: 1, ...v });
const gitEnv = { PATH: '/usr/bin:/bin', HOME: '/tmp', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_OPTIONAL_LOCKS: '0' };
export interface CodexExecutionConfig {
  executable: string;
  workspaceRoot: string;
  workspaces: Record<string, string>;
}
export interface ExecutionInput {
  projectId: string; runId: string; expectedVersion: number; prompt: string; timeoutMs: number;
  repository: string; context: DomainEventContext; artifactDirectory: string; database?: CoreDatabase;
}

/** Operator configuration is local process configuration, never supplied by a plan or remote request. */
export function codexExecutionConfig(env: NodeJS.ProcessEnv): CodexExecutionConfig {
  const executable = env.AECC_CODEX_EXECUTABLE, workspaceRoot = env.AECC_WORKSPACE_ROOT;
  if (!executable || !workspaceRoot || !isAbsolute(executable) || !isAbsolute(workspaceRoot)) throw Error('Configure absolute AECC_CODEX_EXECUTABLE and AECC_WORKSPACE_ROOT.');
  const workspaces: unknown = JSON.parse(env.AECC_CODEX_WORKSPACES ?? '{}');
  if (!workspaces || typeof workspaces !== 'object' || Array.isArray(workspaces) ||
      Object.entries(workspaces).some(([key, value]) => !/^[a-zA-Z0-9_-]{1,128}$/.test(key) || typeof value !== 'string' || !isAbsolute(value))) throw Error('Invalid AECC_CODEX_WORKSPACES mapping.');
  return { executable, workspaceRoot, workspaces: workspaces as Record<string, string> };
}

export function executionMode(value: unknown): 'read' | 'write' | null {
  if (value === 'read-only') return 'read';
  if (value === 'workspace-write') return 'write';
  return null;
}

export function codexExecutionArgs(workspace: string, mode: 'read' | 'write' = 'write'): string[] {
  return ['exec', '--ephemeral', '--ignore-user-config', '-c', 'default_permissions="aecc"',
    ...(mode === 'write' ? writePolicyOverrides : policyOverrides), '--json', '-C', workspace, '-'];
}

/** Consume complete bounded JSONL records. Only allowlisted metadata is retained. */
export class CodexJsonStream {
  private pending = '';
  snapshot: CliSnapshot | null = null;
  invalid = false;
  terminal: 'completed' | 'failed' | null = null;
  constructor(private version: string, private onChange?: (snapshot: CliSnapshot) => void) {}
  push(chunk: string) {
    if (this.invalid) return;
    this.pending += chunk;
    let end: number;
    while ((end = this.pending.indexOf('\n')) >= 0) {
      const line = this.pending.slice(0, end); this.pending = this.pending.slice(end + 1);
      if (line.length > 2_000_000) { this.invalid = true; return; }
      if (!line.trim()) continue;
      try {
        const event = JSON.parse(line);
        if (!event || typeof event.type !== 'string') throw Error();
        if (this.terminal && (event.type === 'turn.completed' || event.type === 'turn.failed')) throw Error();
        const previous = this.snapshot;
        this.snapshot = projectCliEvent(this.snapshot, event, this.version);
        if (this.snapshot && this.snapshot !== previous) this.onChange?.(this.snapshot);
        if (this.snapshot?.event === 'turn.completed') this.terminal = 'completed';
        if (this.snapshot?.event === 'turn.failed') this.terminal = 'failed';
      } catch { this.invalid = true; return; }
    }
    if (this.pending.length > 2_000_000) this.invalid = true;
  }
  finish() { if (this.pending.trim()) this.push('\n'); }
}

// Raw provider output is private and bounded on disk. Hash the complete stream even
// when the stored prefix reaches the limit. Never put output bodies in domain events.
export class PrivateOutputCapture {
  private chunks: Buffer[] = [];
  private size = 0;
  private stored = 0;
  private digest = createHash('sha256');
  push(chunk: Buffer) {
    this.size += chunk.length;
    this.digest.update(chunk);
    const count = Math.min(chunk.length, 1_048_576 - this.stored);
    if (count > 0) { this.chunks.push(Buffer.from(chunk.subarray(0, count))); this.stored += count; }
  }
  async save(directory: string, name: string) {
    if (!/^[a-zA-Z0-9_-]+\.(stdout|stderr)$/.test(name)) throw Error('Invalid artifact name.');
    const bytes = Buffer.concat(this.chunks);
    const file = await open(join(directory, name), 'wx', 0o600);
    try { await file.writeFile(bytes); await file.sync(); } finally { await file.close(); }
    return { name, bytes: this.size, storedBytes: this.stored, truncated: this.size > this.stored,
      sha256: this.digest.digest('hex'), storedSha256: createHash('sha256').update(bytes).digest('hex') };
  }
}

// The user's home configuration is ignored by the CLI's --ignore-user-config.
// All other ancestor and workspace configurations remain forbidden.
export async function assertNoWorkspaceCodexConfig(path: string, home = userInfo().homedir): Promise<void> {
  const canonicalHome = await realpath(home);
  const systemHome = await realpath(userInfo().homedir);
  if (path === canonicalHome) throw Error('Home directory cannot be an execution workspace.');
  for (let dir = path;;) {
    if (dir !== canonicalHome && dir !== systemHome) {
      try { await lstat(join(dir, '.codex', 'config.toml')); throw Error('Workspace Codex configuration is forbidden.'); }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
    }
    if (dir === '/') break;
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
}

export async function executeCodex(repo: ExecutionRunRepository, config: CodexExecutionConfig, input: ExecutionInput): Promise<RunAttemptRecord> {
  if (typeof input.prompt !== 'string' || !input.prompt.trim() || Buffer.byteLength(input.prompt) > 64_000 ||
      !Number.isSafeInteger(input.timeoutMs) || input.timeoutMs < 1000 || input.timeoutMs > 3_600_000) throw Error('Invalid prompt or timeout.');
  const run = repo.getRun(input.projectId, input.runId);
  if (!run || run.aggregateVersion !== input.expectedVersion || !['created', 'prepared'].includes(run.status)) throw Error('Run is missing, stale, or already dispatched.');
  const plan = repo.getPlan(input.projectId, run.planId)!;
  const mode = executionMode(plan.snapshot.permissions.mode);
  if (plan.snapshot.execution.providerRef !== 'codex' || !mode ||
      !Number.isSafeInteger(plan.snapshot.budget.timeoutMs) || input.timeoutMs > (plan.snapshot.budget.timeoutMs as number)) {
    throw Error('Plan must authorize a Codex execution mode and sufficient timeout budget.');
  }
  const ref = plan.snapshot.execution.workspaceRef;
  const path = ref && Object.hasOwn(config.workspaces, ref) ? config.workspaces[ref] : undefined;
  if (!path || !plan.snapshot.source.baseSha) throw Error('A configured workspace and pinned base SHA are required.');
  await checkGitConfiguration(path, config.workspaceRoot);
  const identity = await inspectGitWorktree({ path, allowedRoot: config.workspaceRoot });
  if (identity.originRepository !== input.repository.toLowerCase() || !identity.branch || identity.gitDirectory === identity.commonDirectory) throw Error('Workspace repository or branch mismatch.');
  // Git's per-worktree metadata is shared by every local Core using this worktree.
  const lockPath = join(identity.gitDirectory, 'aecc-execution.lock');
  const lock = await open(lockPath, 'wx', 0o600).catch(() => { throw Error('Workspace is locked; inspect the prior execution before recovery.'); });
  let releaseLock = true;
  let lease: WorkspaceExecutionLease | undefined;
  try {
    await lock.writeFile(JSON.stringify({ pid: process.pid, hostname: hostname(), projectId: input.projectId, runId: input.runId, createdAt: new Date().toISOString() }));
    const git = async (args: string[]) => (await exec('/usr/bin/git', ['-C', identity.worktreePath, ...args], { env: gitEnv, timeout: 5000, maxBuffer: 64_000 })).stdout.trim();
    const sha = await git(['rev-parse', 'HEAD']);
    // Refuse ignored, untracked and modified files in the execution workspace.
    if (identity.dirty || sha !== plan.snapshot.source.baseSha || await git(['-c', 'core.fsmonitor=false', 'status', '--porcelain=v1', '--untracked-files=all'])) throw Error('Workspace must be clean at the pinned base SHA.');
    if (await realpath(path) !== path || !(await lstat(config.executable)).isFile()) throw Error('Workspace or executable must be a canonical regular path.');
    await assertNoWorkspaceCodexConfig(path);
    const versionOutput = await exec(config.executable, ['--version'], { env: { PATH: dirname(process.execPath) + ':/usr/bin:/bin' }, timeout: 5000, maxBuffer: 2048 });
    const version = /^codex-cli (\d+\.\d+\.\d+)\s*$/.exec(versionOutput.stdout)?.[1];
    if (!version || !['0.166.0', '0.180.0'].includes(version)) throw Error('Unsupported Codex CLI version (expected 0.166.0 or 0.180.0).');
    const probes: SandboxProbeObservation[] = [];
    if (!await verifyContainment(config.executable, path, mode, true, observation => probes.push(observation))) {
      throw Error('Codex execution containment could not be verified: ' + JSON.stringify(probes));
    }
    if (await git(['rev-parse', 'HEAD']) !== sha || await git(['-c', 'core.fsmonitor=false', 'status', '--porcelain=v1', '--untracked-files=all'])) {
      throw Error('Workspace changed during containment verification.');
    }
    if (!input.database) throw Error('Persistent Workspace database is required.');
    // Lease, Run preparation and Attempt binding commit together. Any
    // preparation failure rolls back the immutable links as well.
    const database = input.database;
    const preparedExecution = database.transaction(() => {
      const acquired = WorkspaceExecutionLease.acquire(database, input.projectId, input.repository, input.runId, identity);
      let prepared = run;
      if (run.status === 'created') prepared = repo.prepareRun(input.projectId, run.id, run.aggregateVersion,
        { baseSha: sha, context: json({ workspaceRef: ref, workspacePathHash: hash(path), promptHash: hash(input.prompt), mode }) }, randomUUID(), input.context);
      else {
        const transition = repo.listRunTransitions(input.projectId, run.id, 0, 100)?.items.find(t => t.toStatus === 'prepared');
        if (transition?.payload.baseSha !== sha || (transition.payload.context as Record<string, unknown>)?.promptHash !== hash(input.prompt) ||
            (transition.payload.context as Record<string, unknown>)?.workspacePathHash !== hash(path)) throw Error('Prepared execution binding mismatch.');
      }
      const attempt = repo.startAttempt(input.projectId, run.id, prepared.aggregateVersion, randomUUID(), input.context);
      acquired.bindAttempt(attempt.id);
      return { acquired, attempt };
    });
    lease = preparedExecution.acquired;
    let attempt = preparedExecution.attempt;
    const observe = (status: Parameters<ExecutionRunRepository['observeAttempt']>[4]['status'], extra: Record<string, unknown> = {}) => {
      attempt = repo.observeAttempt(input.projectId, run.id, attempt.id, attempt.aggregateVersion, { status, ...extra }, randomUUID(), input.context);
    };
    releaseLock = false;
    const outcome = await new Promise<RunAttemptRecord>((resolve, reject) => {
      const stream = new CodexJsonStream(version, snapshot => {
        if (snapshot.event === 'thread.started' && attempt.status === 'dispatched') {
          try { observe('running', { details: json({ sessionId: snapshot.sessionId, event: 'thread.started', cliVersion: version, mode }) }); }
          catch { stop('cancel'); }
        }
      });
      const stdout = new PrivateOutputCapture(), stderr = new PrivateOutputCapture();
      const decoder = new StringDecoder('utf8');
      let child: ChildProcessWithoutNullStreams;
      let stopped: 'timeout' | 'cancel' | null = null;
      let killTimer: ReturnType<typeof setTimeout> | undefined;
      let completed = false;
      let observationFailed = false;
      let lockRecorded = false;
      const stop = (reason: 'timeout' | 'cancel') => {
        if (stopped || completed) return;
        stopped = reason;
        try { process.kill(-child.pid!, 'SIGTERM'); } catch { /* already exited */ }
        killTimer = setTimeout(() => { try { process.kill(-child.pid!, 'SIGKILL'); } catch { /* already exited */ } }, 2000);
        if (reason === 'cancel') {
          try {
            const current = repo.getAttempt(input.projectId, input.runId, attempt.id);
            if (!current) throw Error('Attempt disappeared');
            attempt = current;
            if (attempt.status !== 'cancel_requested') observe('cancel_requested', { details: json({ reason: 'Operator interrupted execution' }) });
          } catch { observationFailed = true; }
        }
      };
      let leaseLost = false;
      let lastRenewal = Date.now();
      const monitor = setInterval(() => {
        try {
          const latest = repo.getAttempt(input.projectId, input.runId, attempt.id);
          if (!latest) throw Error('Attempt disappeared');
          if (latest.status === 'cancel_requested') { attempt = latest; stop('cancel'); }
          if (Date.now() - lastRenewal >= 5000) {
            lease!.renew(); lastRenewal = Date.now();
            if (child.connected) child.send({type: 'renew', deadline: lease!.deadline}, () => {});
          }
        } catch { leaseLost = true; stop('cancel'); }
      }, 250);
      const interrupt = () => stop('cancel');
      const timer = setTimeout(() => stop('timeout'), input.timeoutMs);
      const cleanup = () => {
        completed = true; clearTimeout(timer); clearInterval(monitor); if (killTimer) clearTimeout(killTimer);
        process.off('SIGINT', interrupt); process.off('SIGTERM', interrupt);
      };
      const fail = (code: string) => {
        try { observe('failed', { failure: json({ code }) }); resolve(attempt); } catch (error) { reject(error); }
      };
      try {
        const env: NodeJS.ProcessEnv = { PATH: dirname(process.execPath) + ':/usr/bin:/bin', HOME: process.env.HOME, LANG: 'en_US.UTF-8' };
        if (process.env.CODEX_HOME) env.CODEX_HOME = process.env.CODEX_HOME;
        child = fork(fileURLToPath(new URL('./codex-supervisor.mjs', import.meta.url)), [], {
          cwd: path, env, detached: true, execArgv: [], stdio: ['pipe','pipe','pipe','ipc']
        }) as ChildProcessWithoutNullStreams;
        if (child.pid) {
          const bytes = Buffer.from(JSON.stringify({ pid: process.pid, childPid: child.pid, hostname: hostname(),
            projectId: input.projectId, runId: input.runId, createdAt: new Date().toISOString() }));
          try {
            ftruncateSync(lock.fd, 0);
            writeSync(lock.fd, bytes, 0, bytes.length, 0);
            fsyncSync(lock.fd);
            lockRecorded = true;
          } catch { observationFailed = true; }
        }
      } catch { cleanup(); fail('spawn_failed'); return; }
      process.on('SIGINT', interrupt); process.on('SIGTERM', interrupt);
      child.stdout.on('data', (chunk: Buffer) => { stdout.push(chunk); stream.push(decoder.write(chunk)); });
      child.stderr.on('data', (chunk: Buffer) => stderr.push(chunk));
      child.stdin.on('error', () => {});
      child.once('spawn', () => {
        if (!lockRecorded) { stop('cancel'); return; }
        try {
          observe('dispatched');
          child.send({type: 'start', executable: config.executable, args: codexExecutionArgs(path, mode), deadline: lease!.deadline},
            error => { if (error) { observationFailed = true; stop('cancel'); } });
          child.stdin.end(input.prompt);
        } catch { observationFailed = true; stop('cancel'); }
      });
      child.once('error', () => { cleanup(); fail('spawn_failed'); });
      child.once('close', async (code, signal) => {
        if (completed) return;
        // A direct child can exit while a descendant still owns the process group.
        const groupGone = await stopRemainingGroup(child.pid);
        cleanup(); stream.push(decoder.end()); stream.finish();
        if (Date.now() >= lease!.deadline) leaseLost = true;
        let artifacts: Record<string, unknown>;
        try {
          artifacts = { stdout: await stdout.save(input.artifactDirectory, attempt.id + '.stdout'),
            stderr: await stderr.save(input.artifactDirectory, attempt.id + '.stderr') };
        } catch (error) { reject(error); return; }
        try {
          // Serialize the final observation with cancellation requests from
          // other CLI processes, after the asynchronous artifact writes.
          input.database!.transaction(() => {
            const latest = repo.getAttempt(input.projectId, input.runId, attempt.id);
            if (!latest) throw Error('Attempt disappeared.');
            attempt = latest;
            if (latest.status === 'cancel_requested' && !stopped) stopped = 'cancel';
            if (!groupGone) observe('unknown', { details: json({ code: 'process_group_not_confirmed_stopped', artifacts }) });
            else if (leaseLost) observe('unknown', { details: json({ code: 'workspace_lease_lost', artifacts }) });
            else if (observationFailed) observe('unknown', { details: json({ code: 'cancellation_observation_failed', artifacts }) });
            else if (stopped === 'timeout') observe('timed_out', { failure: json({ code: 'timeout' }), details: json({ artifacts, exitCode: code, signal, sessionId: stream.snapshot?.sessionId ?? null }) });
            else if (stopped === 'cancel') observe('cancelled', { details: json({ artifacts, exitCode: code, signal, sessionId: stream.snapshot?.sessionId ?? null }) });
            else if (code === 0 && !stream.invalid && stream.terminal === 'completed') {
              observe('succeeded', { result: json({ sessionId: stream.snapshot?.sessionId, exitCode: code, event: 'turn.completed', cliVersion: version, mode, tokenUsageAvailable: !!stream.snapshot?.usage, artifacts }),
                ...(stream.snapshot?.usage ? { resourceUsage: json(stream.snapshot.usage) } : {}) });
            } else if (stream.terminal === 'failed' || (code !== null && code !== 0)) {
              observe('failed', { failure: json({ code: 'provider_failed', exitCode: code, signal, sessionId: stream.snapshot?.sessionId ?? null, cliVersion: version }), details: json({ artifacts }) });
            } else observe('unknown', { details: json({ code: 'missing_terminal_event', signal, exitCode: code, sessionId: stream.snapshot?.sessionId ?? null, cliVersion: version, artifacts }) });
          });
          resolve(attempt);
        } catch (error) { reject(error); }
      });
    });
    releaseLock = outcome.status !== 'unknown';
    return outcome;
  } finally {
    if (releaseLock && lease) {
      try { lease.release(); } catch (error) { releaseLock = false; await lock.close(); throw error; }
    }
    await lock.close();
    if (releaseLock) await unlink(lockPath);
  }
}

async function stopRemainingGroup(pid: number | undefined): Promise<boolean> {
  if (!pid) return false;
  const exists = () => {
    try { process.kill(-pid, 0); return true; }
    catch (error) { return (error as NodeJS.ErrnoException).code !== 'ESRCH'; }
  };
  if (!exists()) return true;
  try { process.kill(-pid, 'SIGTERM'); } catch { /* already exited */ }
  await new Promise(resolve => setTimeout(resolve, 500));
  if (exists()) { try { process.kill(-pid, 'SIGKILL'); } catch { /* already exited */ } }
  for (let i = 0; i < 20 && exists(); i++) await new Promise(resolve => setTimeout(resolve, 100));
  return !exists();
}


/** Explicit operator recovery only. The operator must independently confirm all descendants stopped. */
export async function reconcileCodex(repo: ExecutionRunRepository, config: CodexExecutionConfig, input: {
  projectId: string; runId: string; expectedVersion: number; processStopped: boolean; repository: string; context: DomainEventContext; database?: CoreDatabase;
}) {
  if (input.processStopped !== true) throw Error('Confirm that the prior process and all descendants have stopped.');
  const run = repo.getRun(input.projectId, input.runId);
  if (!run || run.aggregateVersion !== input.expectedVersion) throw Error('Run is missing or stale.');
  const plan = repo.getPlan(input.projectId, run.planId)!;
  const ref = plan.snapshot.execution.workspaceRef;
  const path = ref && Object.hasOwn(config.workspaces, ref) ? config.workspaces[ref] : undefined;
  if (!path) throw Error('Workspace is not configured.');
  await checkGitConfiguration(path, config.workspaceRoot);
  const identity = await inspectGitWorktree({ path, allowedRoot: config.workspaceRoot });
  if (identity.originRepository !== input.repository.toLowerCase() || identity.gitDirectory === identity.commonDirectory) throw Error('Workspace identity mismatch.');
  const lockPath = join(identity.gitDirectory, 'aecc-execution.lock');
  const file = await open(lockPath, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  let lock: { pid: number; childPid?: number; hostname: string; projectId: string; runId: string };
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size > 4096) throw Error('Invalid execution lock.');
    lock = JSON.parse(await file.readFile('utf8')) as typeof lock;
  } finally { await file.close(); }
  if (lock.hostname !== hostname() || lock.projectId !== input.projectId || lock.runId !== input.runId ||
      !Number.isSafeInteger(lock.pid) || lock.pid < 1) throw Error('Execution lock does not match this host and Run.');
  try { process.kill(lock.pid, 0); throw Error('Execution owner is still alive.'); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error; }
  if (!Number.isSafeInteger(lock.childPid) || lock.childPid! < 2) throw Error('Child process identity is unknown; manual investigation required.');
  try { process.kill(-lock.childPid!, 0); throw Error('Codex process group is still alive.'); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error; }
  if (!input.database) throw Error('Persistent Workspace database is required for reconciliation.');
  const attempt = run.latestAttempt;
  if (attempt && ['starting','dispatched','running','awaiting_input','cancel_requested','unknown'].includes(attempt.status)) {
    repo.observeAttempt(input.projectId, input.runId, attempt.id, attempt.aggregateVersion,
      { status: 'reconciliation_required', details: json({ code: 'operator_confirmed_process_stopped' }) },
      randomUUID(), input.context);
  } else if (!['created','prepared','reconciliation_required'].includes(run.status)) {
    throw Error('Run state requires manual investigation.');
  }
  WorkspaceExecutionLease.recoverStopped(input.database, input.projectId, input.runId);
  await unlink(lockPath);
  return repo.getRun(input.projectId, input.runId)!;
}
