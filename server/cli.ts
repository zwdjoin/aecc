import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { probeCodexCli, type CodexPreflightResult } from './codex-version.js';
import { closeSync, constants, fstatSync, openSync, readSync } from 'node:fs';

export const CLI_VERSION = '0.1.0';

export type CliErrorCode = 'USAGE' | 'AUTHENTICATION_REQUIRED' | 'FORBIDDEN' | 'NOT_FOUND' | 'SERVICE_UNAVAILABLE' | 'REQUEST_FAILED';

export class CliError extends Error {
  readonly code: CliErrorCode;
  readonly status?: number;
  constructor(code: CliErrorCode, message: string, status?: number) {
    super(message);
    this.code = code;
    this.status = status;
    this.name = 'CliError';
  }
}

export interface CliDependencies {
  localRequest?: (path: string, options?: { method?: string; body?: unknown }) => Promise<unknown>;
  apiUrl?: string;
  trustedApiOrigin?: string;
  fetcher?: typeof fetch;
  /** Optional trusted credential source for explicit HTTP API mode only. */
  credentialProvider?: { getBearerToken(): Promise<string | null> };
  /** Version-only local diagnostic; does not authenticate or start execution. */
  codexProbe?: () => Promise<CodexPreflightResult>;
  stdout?: Pick<NodeJS.WriteStream, 'write'>;
  stderr?: Pick<NodeJS.WriteStream, 'write'>;
}

interface ParsedArgs {
  positionals: string[];
  json: boolean;
  verbose: boolean;
  project: string | null;
  input: string | null;
  confirm: boolean;
  output: 'human' | 'json';
}

const usage = `AECC CLI ${CLI_VERSION}

Usage: aecc [--json] [--project <id>] [--output human|json] [--verbose] <command>

Commands:
  version
  doctor
  status
  auth status|bootstrap
  project list|create|show
  repository add
  provider codex probe
  workspace inspect|list|show|leases
  vision create|list|show
  goal create|list|show|tree
  requirement create|list|show
  task create|list|show|status|revise|complete|dependencies|dependency-add|dependency-remove
  plan create|list|show
  run create|list|show|execute|reconcile|cancel|transitions|attempts
  attempt show|events <run-id> <attempt-id> --project ID
  evidence create|list|show|versions|verify|attest
  acceptance snapshot|evaluate|decide|show|history|evaluations|revoke-applicability
  activity list --project ID [--input JSON_FILE]
  intervention list

Creation, task status and task revision accept --input <regular-json-file> (maximum 128 KiB). Resource show/status/revise commands require --project.

Default commands use the private, persistent local Core as the current OS user. AECC_DATA_DIR selects its private directory. Set AECC_API_URL for explicit API mode; protected API requests still require a trusted identity.`;

function parse(args: string[]): ParsedArgs {
  const result: ParsedArgs = { positionals: [], json: false, verbose: false, project: null, input: null, confirm: false, output: 'human' };
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (arg === '--json') { result.json = true; result.output = 'json'; }
    else if (arg === '--confirm') result.confirm = true;
    else if (arg === '--verbose' || arg === '-v') result.verbose = true;
    else if (arg === '--project') {
      const value = args[++i];
      if (!value || value.startsWith('--')) throw new CliError('USAGE', '--project requires a project ID');
      result.project = value;
    } else if (arg === '--input') {
      const value = args[++i];
      if (!value || value.startsWith('--') || result.input !== null) throw new CliError('USAGE', '--input requires one JSON file path');
      result.input = value;
    } else if (arg === '--output') {
      const value = args[++i];
      if (value !== 'human' && value !== 'json') throw new CliError('USAGE', '--output must be human or json');
      result.output = value;
      if (value === 'json') result.json = true;
    } else if (arg.startsWith('-')) throw new CliError('USAGE', `Unknown option: ${arg}`);
    else result.positionals.push(arg);
  }
  return result;
}

function encoded(value: string): string { return encodeURIComponent(value); }

function inputObject(args: ParsedArgs): Record<string, unknown> {
  if (!args.input) throw new CliError('USAGE', 'This command requires --input <json-file>.');
  let descriptor: number | undefined;
  try {
    descriptor = openSync(args.input, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const stat = fstatSync(descriptor);
    const maximum = 128 * 1024;
    if (!stat.isFile() || stat.size > maximum) throw new Error('Not a bounded regular file');
    const bytes = Buffer.alloc(maximum + 1);
    let length = 0;
    while (length < bytes.length) {
      const count = readSync(descriptor, bytes, length, bytes.length - length, null);
      if (count === 0) break;
      length += count;
    }
    if (length > maximum) throw new Error('Input is too large');
    const body: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, length)));
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('Input must be an object');
    if (['projectId', 'principal', 'principalId', 'issuer', 'actor', 'actorId', 'authorization', 'role', 'goalId', 'goalVersionNo'].some(field => Object.hasOwn(body, field))) {
      throw new CliError('USAGE', 'Input cannot declare project scope, identity, role, or authorization context.');
    }
    return body as Record<string, unknown>;
  } catch (error) {
    if (error instanceof CliError) throw error;
    throw new CliError('USAGE', '--input must be a readable non-symlink regular file containing a JSON object, at most 128 KiB.');
  } finally { if (descriptor !== undefined) closeSync(descriptor); }
}

async function request(path: string, options: { method?: string; body?: unknown } = {}, dependencies: CliDependencies = {}): Promise<unknown> {
  if (dependencies.localRequest) return dependencies.localRequest(path, options);
  const fetcher = dependencies.fetcher ?? fetch;
  const base = (dependencies.apiUrl ?? process.env.AECC_API_URL ?? 'http://127.0.0.1:3000').replace(/\/$/, '');
  let endpoint: URL;
  try { endpoint = new URL(`${base}${path}`); }
  catch { throw new CliError('USAGE', 'AECC_API_URL must be an absolute HTTP(S) URL.'); }
  if (endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
    throw new CliError('USAGE', 'AECC_API_URL must not contain credentials, query parameters, or a fragment.');
  }
  const localHosts = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);
  const local = endpoint.protocol === 'http:' && localHosts.has(endpoint.hostname);
  if (!local && endpoint.protocol !== 'https:') {
    throw new CliError('USAGE', 'Remote AECC API connections require HTTPS; plain HTTP is allowed only for loopback.');
  }
  if (!local && endpoint.origin !== (dependencies.trustedApiOrigin ?? process.env.AECC_TRUSTED_API_ORIGIN)) {
    throw new CliError('USAGE', 'Remote API use requires AECC_TRUSTED_API_ORIGIN to exactly match the configured HTTPS origin.');
  }
  const token = await dependencies.credentialProvider?.getBearerToken() ?? null;
  const headers: Record<string, string> = { accept: 'application/json' };
  if (options.body !== undefined) headers['content-type'] = 'application/json';
  if (token) headers.authorization = `Bearer ${token}`;
  let response: Response;
  try {
    response = await fetcher(endpoint, { method: options.method ?? 'GET', headers, redirect: 'error',
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }), signal: AbortSignal.timeout(5_000) });
  } catch {
    throw new CliError('SERVICE_UNAVAILABLE', `AECC API is unavailable at ${endpoint.origin}. Start the local service or check AECC_API_URL.`);
  }
  const text = await response.text();
  let payload: unknown = null;
  if (text) { try { payload = JSON.parse(text); } catch { payload = { message: text }; } }
  if (token && payload !== null) {
    try { payload = JSON.parse(JSON.stringify(payload).split(token).join('[REDACTED]')) as unknown; }
    catch { payload = '[REDACTED]'; }
  }
  if (!response.ok) {
    const message = payload && typeof payload === 'object' && 'error' in payload && typeof payload.error === 'string'
      ? payload.error : `AECC API returned HTTP ${response.status}`;
    if (response.status === 401) throw new CliError('AUTHENTICATION_REQUIRED', 'Authentication required or rejected. Confirm the trusted host identity provider and credential status.', 401);
    const safeMessage = token ? message.split(token).join('[REDACTED]') : message;
    if (response.status === 403) throw new CliError('FORBIDDEN', `Access denied: ${safeMessage}`, 403);
    if (response.status === 404) throw new CliError('NOT_FOUND', `Not found: ${safeMessage}`, 404);
    if (response.status === 503) throw new CliError('SERVICE_UNAVAILABLE', `Service unavailable: ${safeMessage}`, 503);
    throw new CliError('REQUEST_FAILED', safeMessage, response.status);
  }
  return payload;
}

function getProject(args: ParsedArgs): string {
  // Project IDs are accepted either through --project or as the third positional
  // after the command and subcommand (e.g. "goal tree <project-id>").
  // Never fall back to the subcommand itself ("tree", "list", etc.).
  const id = args.project ?? args.positionals[2];
  if (!id) throw new CliError('USAGE', 'A project ID is required; pass --project <id> or provide it after the command and subcommand.');
  return id;
}

function human(value: unknown): string {
  if (Array.isArray(value)) return value.length ? value.map(item => `- ${human(item)}`).join('\n') : '(no items)';
  if (value && typeof value === 'object') return Object.entries(value).map(([key, item]) => `${key}: ${typeof item === 'object' ? JSON.stringify(item) : String(item ?? '')}`).join('\n');
  return String(value ?? '');
}

async function execute(args: ParsedArgs, dependencies: CliDependencies): Promise<unknown> {
  const [first, second] = args.positionals;
  if (!first || first === 'help' || first === '--help' || first === '-h') return { text: usage };
  if (first === '--version' || first === '-V' || first === 'version') return { version: CLI_VERSION };
  if (first === 'doctor') {
    const installation = await request('/api/bootstrap/status', {}, dependencies) as { initialized?: boolean; providerAvailable?: boolean };
    if (dependencies.localRequest) return { core: 'ready', transport: 'local-process', initialized: installation.initialized === true, identitySource: 'operating-system', credentialsPersisted: false };
    const credentialAvailable = !!(await dependencies.credentialProvider?.getBearerToken());
    return { api: 'reachable', initialized: installation.initialized === true,
      serverIdentityAdapterConfigured: installation.providerAvailable === true,
      cliCredentialAvailable: credentialAvailable, authenticated: 'unknown',
      diagnostics: credentialAvailable
        ? ['A trusted credential was supplied, but this diagnostic does not assert server authentication.']
        : ['No trusted host credential is available to the CLI; protected commands fail closed.'] };
  }
  if (first === 'status') return request('/api/bootstrap/status', {}, dependencies);
  if (first === 'auth' && second === 'status') {
    const status = await request('/api/bootstrap/status', {}, dependencies) as Record<string, unknown>;
    if (dependencies.localRequest) return { initialized: status.initialized === true, identitySource: 'operating-system', transport: 'local-process', credentialsPersisted: false };
    const credentialAvailable = !!(await dependencies.credentialProvider?.getBearerToken());
    return { initialized: status.initialized === true, trustedHostProviderAvailable: status.providerAvailable === true,
      credentialAvailable, authenticated: 'unknown', credentialSource: credentialAvailable ? 'trusted-host-provider' : 'unavailable' };
  }
  if (first === 'auth' && second === 'bootstrap') {
    const status = await request('/api/bootstrap/status', {}, dependencies) as Record<string, unknown>;
    if (dependencies.localRequest) return { initialized: status.initialized === true, action: 'not-required',
      diagnostic: 'Core is ready. Creating the first real Project atomically provisions its OS-user authorization.' };
    return { initialized: status.initialized === true, trustedHostProviderAvailable: status.providerAvailable === true,
      action: 'not-performed', diagnostic: 'Bootstrap requires a trusted host identity IPC provider; no privileged initialization request was sent.' };
  }
  if (first === 'provider' && second === 'codex' && args.positionals[2] === 'probe') return (dependencies.codexProbe ?? probeCodexCli)();
  if (first === 'project' && second === 'list') return request('/api/projects', {}, dependencies);
  if (first === 'project' && second === 'show') {
    const id = getProject(args);
    const projects = await request('/api/projects', {}, dependencies);
    if (!Array.isArray(projects)) throw new CliError('REQUEST_FAILED', 'Project list response was not an array.');
    const project = projects.find(item => item && typeof item === 'object' && 'id' in item && item.id === id);
    if (!project) throw new CliError('NOT_FOUND', `Project not found: ${id}`, 404);
    return project;
  }
  if (first === 'project' && second === 'create') {
    const name = args.positionals[2];
    const repository = args.positionals[3];
    if (!name || !repository) throw new CliError('USAGE', 'Usage: aecc project create <name> <owner/repository>');
    return request('/api/projects', { method: 'POST', body: { name, repository, statusLabels: {}, priorityLabels: {} } }, dependencies);
  }
  if (first === 'repository' && second === 'add') {
    const projectId = getProject(args);
    const repository = args.project ? args.positionals[2] : args.positionals[3];
    if (!repository) throw new CliError('USAGE', 'Usage: aecc repository add <project-id> <owner/repository>');
    const projects = await request('/api/projects', {}, dependencies);
    if (!Array.isArray(projects)) throw new CliError('REQUEST_FAILED', 'Project list response was not an array.');
    const current = projects.find(item => item && typeof item === 'object' && 'id' in item && item.id === projectId);
    if (!current || typeof current !== 'object') throw new CliError('NOT_FOUND', `Project not found: ${projectId}`, 404);
    return request(`/api/projects/${encoded(projectId)}`, { method: 'PUT', body: { ...current, repository } }, dependencies);
  }
  if (first === 'workspace') {
    if (!args.project) throw new CliError('USAGE', 'Workspace commands require --project.');
    const root = `/api/v1/projects/${encoded(args.project)}/workspaces`;
    if (second === 'inspect') return request(`${root}/inspect`, {method: 'POST', body: inputObject(args)}, dependencies);
    if (second === 'list') return request(root, {}, dependencies);
    if (!args.positionals[2] || !['show','leases'].includes(second ?? '')) throw new CliError('USAGE', 'Workspace show/leases requires Workspace ID.');
    return request(`${root}/${encoded(args.positionals[2])}${second === 'leases' ? '/leases' : ''}`, {}, dependencies);
  }
  if (first === 'task' && ['dependencies','dependency-add','dependency-remove'].includes(second ?? '')) {
    const taskId = args.positionals[2];
    if (!args.project || !taskId) throw new CliError('USAGE', 'Task dependencies require Task ID and --project.');
    const root = `/api/v1/projects/${encoded(args.project)}/tasks/${encoded(taskId)}/dependencies`;
    if (second === 'dependencies') return request(root, {}, dependencies);
    if (second === 'dependency-add') return request(root, {method: 'POST', body: inputObject(args)}, dependencies);
    const dependencyId = args.positionals[3];
    if (!dependencyId || !args.confirm) throw new CliError('USAGE', 'Dependency removal requires dependency ID and explicit --confirm.');
    return request(`${root}/${encoded(dependencyId)}`, {method: 'DELETE', body: inputObject(args)}, dependencies);
  }
  if (first === 'attempt' && ['show', 'events'].includes(second ?? '')) {
    const runId = args.positionals[2], attemptId = args.positionals[3];
    if (!args.project || !runId || !attemptId) throw new CliError('USAGE', 'Attempt query requires Run ID, Attempt ID and --project.');
    return request(`/api/v1/projects/${encoded(args.project)}/runs/${encoded(runId)}/attempts/${encoded(attemptId)}${second === 'events' ? '/events' : ''}`, {}, dependencies);
  }
  if (first === 'run' && (second === 'execute' || second === 'reconcile')) {
    if (!args.project || !args.positionals[2] || !args.confirm) throw new CliError('USAGE', 'Run execution or reconciliation requires Run ID, --project and explicit --confirm.');
    return request(`/api/v1/projects/${encoded(args.project)}/runs/${encoded(args.positionals[2])}/${second}`,
      { method: 'POST', body: inputObject(args) }, dependencies);
  }
  if (first === 'run' && ['cancel', 'transitions', 'attempts'].includes(second ?? '')) {
    if (!args.project || !args.positionals[2]) throw new CliError('USAGE', 'Run operation requires Run ID and --project.');
    const root = `/api/v1/projects/${encoded(args.project)}/runs/${encoded(args.positionals[2])}`;
    if (second !== 'cancel') return request(`${root}/${second}`, {}, dependencies);
    if (!args.confirm) throw new CliError('USAGE', 'Run cancellation requires explicit --confirm.');
    return request(`${root}/cancel`, { method: 'POST', body: inputObject(args) }, dependencies);
  }
  if (first === 'activity' && second === 'list') {
    if (!args.project) throw new CliError('USAGE','Activity requires --project.');
    const query = new URLSearchParams();
    if (args.input) {
      for (const [key,value] of Object.entries(inputObject(args))) {
        if (!['offset','limit','eventType','aggregateType','aggregateId','taskId','requirementId','runId'].includes(key) ||
            !['string','number'].includes(typeof value)) throw new CliError('USAGE','Invalid activity filter.');
        query.set(key,String(value));
      }
    }
    return request(`/api/v1/projects/${encoded(args.project)}/events${query.size ? '?' + query.toString() : ''}`, {}, dependencies);
  }
  if (first === 'acceptance') {
    if (!args.project) throw new CliError('USAGE', 'Acceptance requires --project <id>.');
    const goal = args.positionals[2], version = args.positionals[3];
    if (!goal || !version || !/^[1-9]\d*$/.test(version) || !Number.isSafeInteger(Number(version))) throw new CliError('USAGE', 'Usage: acceptance <action> <goal-id> <goal-version> --project ID');
    const root = `/api/v1/projects/${encoded(args.project)}/goals/${encoded(goal)}/versions/${version}/acceptance`;
    if (second === 'snapshot') return request(`${root}/snapshot`, { method: 'POST' }, dependencies);
    if (second === 'show') return request(root, {}, dependencies);
    if (second === 'history') return request(`${root}/records`, {}, dependencies);
    if (second === 'evaluations') return request(`${root}/evaluations`, {}, dependencies);
    if (second === 'evaluate') {
      const input = inputObject(args);
      if (Array.isArray(input.results) && input.results.some(item => item && typeof item === 'object' && item.outcome === 'not_applicable') && !args.confirm) throw new CliError('USAGE', 'Not-applicable criterion waiver requires explicit --confirm.');
      return request(`${root}/evaluations`, { method: 'POST', body: input }, dependencies);
    }
    if (second === 'revoke-applicability') {
      if (!args.confirm) throw new CliError('USAGE', 'Applicability revocation requires explicit --confirm.');
      return request(`${root}/applicability/revocations`, { method: 'POST', body: inputObject(args) }, dependencies);
    }
    if (second === 'decide') {
      if (!args.confirm) throw new CliError('USAGE', 'Human acceptance decision requires explicit --confirm.');
      return request(`${root}/records`, { method: 'POST', body: inputObject(args) }, dependencies);
    }
    throw new CliError('USAGE', 'Unknown acceptance action.');
  }
  if (first === 'evidence' && ['versions', 'verify', 'attest'].includes(second ?? '')) {
    if (!args.project || !args.positionals[2]) throw new CliError('USAGE', 'Evidence operation requires evidence ID and --project.');
    const root = `/api/v1/projects/${encoded(args.project)}/evidence/${encoded(args.positionals[2])}`;
    if (second === 'versions') return request(`${root}/versions`, {}, dependencies);
    if (!args.confirm) throw new CliError('USAGE', 'Human evidence attestation requires explicit --confirm.');
    return request(`${root}/${second === 'attest' ? 'attestation' : 'verification'}`, { method: 'POST', body: second === 'attest' ? { ...inputObject(args), confirm: true } : inputObject(args) }, dependencies);
  }
  const collections: Record<string, string> = { vision: 'visions', goal: 'goals', requirement: 'requirements', task: 'tasks', plan: 'execution-plans', evidence: 'evidence', run: 'runs' };
  if (first && Object.hasOwn(collections, first) && ['create', 'list', 'show', 'status', 'revise', 'complete'].includes(second ?? '')) {
    if (['show', 'status', 'revise', 'complete'].includes(second!) && !args.project) throw new CliError('USAGE', 'Resource commands require --project <id>.');
    const projectId = getProject(args);
    const collection = `/api/v1/projects/${encoded(projectId)}/${collections[first]}`;
    if (second === 'create') return request(collection, { method: 'POST', body: inputObject(args) }, dependencies);
    if (second === 'list') return request(collection, {}, dependencies);
    const resourceId = args.positionals[2];
    if (!resourceId) throw new CliError('USAGE', 'A resource ID is required.');
    if (second === 'show') return request(`${collection}/${encoded(resourceId)}`, {}, dependencies);
    if (first === 'task' && second === 'complete') {
      if (!args.confirm) throw new CliError('USAGE','Task completion requires explicit --confirm.');
      return request(`${collection}/${encoded(resourceId)}/complete`,{method:'POST',body:inputObject(args)},dependencies);
    }
    if (first === 'task' && second === 'status') return request(`${collection}/${encoded(resourceId)}/status`, { method: 'POST', body: inputObject(args) }, dependencies);
    if (first === 'task' && second === 'revise') return request(`${collection}/${encoded(resourceId)}`, { method: 'PATCH', body: inputObject(args) }, dependencies);
    throw new CliError('USAGE', 'Status/revise is supported only for Task.');
  }
  const projectId = getProject(args);
  const root = `/api/v1/projects/${encoded(projectId)}`;
  if (first === 'goal' && second === 'tree') return request(`${root}/goal-tree`, {}, dependencies);
  if (first === 'run' && second === 'list') return request(`${root}/runs`, {}, dependencies);
  if (first === 'run' && second === 'show') {
    const id = args.positionals[2];
    if (!id) throw new CliError('USAGE', 'Usage: aecc run show <run-id> --project <project-id>');
    return request(`${root}/runs/${encoded(id)}`, {}, dependencies);
  }
  if (first === 'evidence' && second === 'list') return request(`${root}/evidence`, {}, dependencies);
  if (first === 'intervention' && second === 'list') return request(`${root}/interventions`, {}, dependencies);
  throw new CliError('USAGE', `Unknown or unsupported command: ${args.positionals.join(' ')}`);
}

export async function runCli(argv: string[], dependencies: CliDependencies = {}): Promise<number> {
  const stdout = dependencies.stdout ?? process.stdout;
  const stderr = dependencies.stderr ?? process.stderr;
  let args: ParsedArgs | null = null;
  try {
    if (argv.includes('--help') || argv.includes('-h')) { stdout.write(`${usage}\n`); return 0; }
    if (argv.includes('--version') || argv.includes('-V')) {
      stdout.write(`${JSON.stringify({ version: CLI_VERSION })}\n`);
      return 0;
    }
    args = parse(argv);
    let local: import('./local-cli-core.js').LocalCliCore | undefined;
    const useLocal = !dependencies.localRequest && !dependencies.fetcher && !dependencies.apiUrl && !dependencies.credentialProvider && !process.env.AECC_API_URL;
    if (useLocal && args.positionals[0] && !['version', 'help'].includes(args.positionals[0])) {
      dependencies = { ...dependencies, localRequest: async (path, options) => {
        local ??= (await import('./local-cli-core.js')).openLocalCliCore();
        return local.request(path, options);
      } };
    }
    if (args.positionals[0] === 'evidence' && args.positionals[1] === 'attest' && args.confirm) {
      if (!process.stdin.isTTY || !process.stderr.isTTY) throw new CliError('FORBIDDEN', 'Human attestation requires an interactive terminal.');
      const { createInterface } = await import('node:readline/promises');
      const terminal = createInterface({ input: process.stdin, output: process.stderr });
      try {
        stderr.write(`Attestation request: ${JSON.stringify(inputObject(args))}\n`);
        const expected = `CONFIRM ${args.positionals[2]}`;
        if (await terminal.question(`Type "${expected}" to attest this Evidence: `) !== expected) {
          throw new CliError('FORBIDDEN', 'Human attestation was not confirmed.');
        }
      } finally { terminal.close(); }
    }
    let result: unknown;
    try { result = await execute(args, dependencies); }
    finally { local?.close(); }
    if (result && typeof result === 'object' && 'text' in result) stdout.write(`${(result as { text: string }).text}\n`);
    else if (args.json || args.output === 'json') stdout.write(`${JSON.stringify(result)}\n`);
    else stdout.write(`${human(result)}\n`);
    return 0;
  } catch (error) {
    const failure = error instanceof CliError ? error : new CliError('REQUEST_FAILED', 'Command failed.');
    const exitCode = failure.code === 'USAGE' ? 2 : failure.code === 'AUTHENTICATION_REQUIRED' ? 3 :
      failure.code === 'FORBIDDEN' ? 4 : failure.code === 'NOT_FOUND' ? 5 :
        failure.code === 'SERVICE_UNAVAILABLE' ? 6 : 1;
    if (args?.json || args?.output === 'json') stderr.write(`${JSON.stringify({ error: { code: failure.code, message: failure.message, status: failure.status ?? null } })}\n`);
    else stderr.write(`${failure.message}\n`);
    return exitCode;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await runCli(process.argv.slice(2));
}
