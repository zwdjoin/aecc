import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { backupCoreDatabase, restoreCoreDatabase, verifyCoreDatabase } from './core-database-restore.js';

const usage = 'Usage: npm run core:db -- <backup|verify|restore> --database <path> [--destination <new-path>] | restore --backup <path> --destination <new-path>';

function options(args: string[]): Map<string, string> {
  const parsed = new Map<string, string>();
  for (let index = 0; index < args.length; index += 2) {
    const key = args[index];
    const value = args[index + 1];
    if (!key?.startsWith('--') || !value || value.startsWith('--') || parsed.has(key)) throw new Error(usage);
    parsed.set(key, value);
  }
  return parsed;
}

export async function runCoreDatabaseCommand(args: string[]): Promise<unknown> {
  const [command, ...rest] = args;
  if (command === '--help' || command === '-h') return { usage };
  const parsed = options(rest);
  if (command === 'verify' && parsed.size === 1 && parsed.has('--database')) {
    return verifyCoreDatabase(parsed.get('--database')!);
  }
  if (command === 'backup' && parsed.size === 2 && parsed.has('--database') && parsed.has('--destination')) {
    return backupCoreDatabase(parsed.get('--database')!, parsed.get('--destination')!);
  }
  if (command === 'restore' && parsed.size === 2 && parsed.has('--backup') && parsed.has('--destination')) {
    return restoreCoreDatabase(parsed.get('--backup')!, parsed.get('--destination')!);
  }
  throw new Error(usage);
}

async function main(): Promise<void> {
  try {
    const result = await runCoreDatabaseCommand(process.argv.slice(2));
    process.stdout.write(`${JSON.stringify(result)}\n`);
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : 'Core database command failed'}\n`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
