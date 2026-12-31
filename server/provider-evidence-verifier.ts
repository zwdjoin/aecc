import { createHash } from 'node:crypto';
import { constants, open } from 'node:fs/promises';
import { join } from 'node:path';
import { homedir, userInfo } from 'node:os';
import type { CoreBootstrap } from './core-bootstrap.js';

const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

/** Verify a provider claim against the persisted attempt and private original
 * streams. This verifies execution facts, not correctness of the resulting code.
 */
export async function verifyProviderEvidence(core: CoreBootstrap, projectId: string, evidenceId: string) {
  const evidence = core.planningApi.evidence.getEvidence(projectId, evidenceId);
  if (!evidence) throw Error('Evidence not found.');
  const current = evidence.current;
  if (current.sources.length !== 1 || current.sources[0]?.sourceKind !== 'provider' || (current.artifacts?.length ?? 0) !== 0) {
    throw Error('Provider Evidence must contain exactly one provider source.');
  }
  const source = current.sources[0]!;
  const match = /^aecc:run:([0-9a-f-]{36}):attempt:([0-9a-f-]{36})$/.exec(source.sourceRef);
  if (!match) throw Error('Invalid provider Evidence source.');
  const run = core.planningApi.executionRuns.getRun(projectId, match[1]!);
  const attempt = core.planningApi.executionRuns.getAttempt(projectId, match[1]!, match[2]!);
  if (!run || !attempt || attempt.status !== 'succeeded' || source.sourceVersion !== String(attempt.aggregateVersion) ||
      current.claim !== `Codex execution recorded with Attempt status succeeded; this record does not attest tests or acceptance.` ||
      current.subjects?.length !== 1 || current.subjects[0]?.subjectType !== 'task' ||
      current.subjects[0]?.subjectId !== run.taskId || current.subjects[0]?.relation !== 'execution') {
    throw Error('Provider Evidence does not match the successful Run and Attempt.');
  }
  const result = attempt.result as Record<string, unknown> | null;
  if (!result || result.exitCode !== 0 || result.event !== 'turn.completed' || typeof result.sessionId !== 'string') {
    throw Error('Provider result is incomplete.');
  }
  const artifacts = result.artifacts as Record<string, unknown> | undefined;
  const directory = join(process.env.AECC_DATA_DIR ?? join(homedir(), '.local', 'share', 'aecc'), 'provider-artifacts');
  let stdout: Buffer | undefined;
  for (const stream of ['stdout','stderr'] as const) {
    const metadata = artifacts?.[stream] as {name?: unknown; bytes?: unknown; storedBytes?: unknown; truncated?: unknown; sha256?: unknown; storedSha256?: unknown} | undefined;
    if (!metadata || metadata.name !== `${attempt.id}.${stream}` || metadata.truncated !== false ||
        !Number.isSafeInteger(metadata.bytes) || metadata.bytes !== metadata.storedBytes || Number(metadata.bytes) > 1_048_576) {
      throw Error('Complete provider stream is unavailable for verification.');
    }
    const file = await open(join(directory, metadata.name), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const stat = await file.stat();
      if (!stat.isFile() || stat.nlink !== 1 || stat.uid !== userInfo().uid || (stat.mode & 0o077) !== 0 || stat.size !== metadata.bytes) {
        throw Error('Provider artifact is not a private regular file of the expected size.');
      }
      const bytes = await file.readFile();
      if (sha256(bytes) !== metadata.sha256 || sha256(bytes) !== metadata.storedSha256) throw Error('Provider artifact integrity check failed.');
      if (stream === 'stdout') stdout = bytes;
    } finally { await file.close(); }
  }
  const events = stdout!.toString('utf8').split('\n').filter(Boolean).map(line => JSON.parse(line) as Record<string, unknown>);
  const threads = events.filter(event => event.type === 'thread.started');
  if (threads.length !== 1 || threads[0]?.thread_id !== result.sessionId ||
      events.filter(event => event.type === 'turn.completed').length !== 1 ||
      events.some(event => event.type === 'turn.failed')) throw Error('Provider event sequence does not match the recorded result.');
  return { method: 'aecc-provider-stream-sha256-v1', result: `Run ${run.id}, Attempt ${attempt.id}, Session ${result.sessionId}; private stream hashes and terminal event verified.` };
}
