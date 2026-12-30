import { execFile as nodeExecFile } from 'node:child_process';
import { promisify } from 'node:util';
import { codexCapabilitySnapshot, type ProviderCapabilitySnapshot } from './provider-capabilities.js';

const execFile = promisify(nodeExecFile);
const VERSION_PATTERN = /^codex-cli ([0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?)$/;

export type CodexProbeFailure = 'not_found' | 'timeout' | 'exit_failure' | 'unrecognized_output';

export interface CodexPreflightResult {
  installed: boolean;
  version: string | null;
  failure: CodexProbeFailure | null;
  executionAttempted: false;
  authenticationUsed: false;
  capabilities: ProviderCapabilitySnapshot;
}

export interface CodexVersionProbeOptions {
  execute?: (file: string, args: string[], options: { timeout: number; maxBuffer: number; encoding: 'utf8'; windowsHide: boolean }) => Promise<{ stdout: string }>;
  command?: string;
  timeoutMs?: number;
}

async function runVersionCommand(file: string, args: string[], options: { timeout: number; maxBuffer: number; encoding: 'utf8'; windowsHide: boolean }): Promise<{ stdout: string }> {
  const result = await execFile(file, args, options);
  return { stdout: result.stdout };
}

function result(installed: boolean, version: string | null, failure: CodexProbeFailure | null): CodexPreflightResult {
  return {
    installed,
    version,
    failure,
    executionAttempted: false,
    authenticationUsed: false,
    capabilities: codexCapabilitySnapshot({
      transport: 'codex-cli-json',
      configured: installed,
      protocolVersion: version
    })
  };
}

/** Check only the local CLI's version. This never inspects login state or starts a Provider task. */
export async function probeCodexCli(options: CodexVersionProbeOptions = {}): Promise<CodexPreflightResult> {
  const execute = options.execute ?? runVersionCommand;
  try {
    const output = await execute(options.command ?? 'codex', ['--version'], {
      timeout: options.timeoutMs ?? 3_000,
      maxBuffer: 2_048,
      encoding: 'utf8',
      windowsHide: true
    });
    const match = VERSION_PATTERN.exec(output.stdout.trim());
    if (!match) return result(true, null, 'unrecognized_output');
    return result(true, match[1]!, null);
  } catch (error) {
    const failure = error as NodeJS.ErrnoException & { killed?: boolean; signal?: string };
    if (failure.code === 'ENOENT') return result(false, null, 'not_found');
    if (failure.killed || failure.signal === 'SIGTERM' || failure.code === 'ETIMEDOUT') return result(true, null, 'timeout');
    return result(true, null, 'exit_failure');
  }
}
