import { execFile } from 'node:child_process';
import { realpath } from 'node:fs/promises';
import { isAbsolute, relative, sep } from 'node:path';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const gitEnv = { PATH: '/usr/bin:/bin', HOME: '/tmp', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_OPTIONAL_LOCKS: '0' };

// Git status can invoke configured filters or helpers. Inspect local config without
// includes before allowing any Git operation that could execute repository settings.
export async function checkGitConfiguration(path: string, root: string): Promise<void> {
  if (!isAbsolute(path) || !isAbsolute(root) || await realpath(path) !== path) throw Error('Invalid workspace path.');
  const rel = relative(await realpath(root), path);
  if (rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel)) throw Error('Workspace escapes configured root.');
  const output = await exec('/usr/bin/git', ['-C', path, 'config', '--local', '--no-includes', '--name-only', '--list'],
    { env: gitEnv, timeout: 5000, maxBuffer: 64_000 });
  const safe = /^(core\.(repositoryformatversion|filemode|bare|logallrefupdates|ignorecase|precomposeunicode)|remote\.origin\.(url|fetch)|branch\..+\.(remote|merge)|user\.(name|email))$/i;
  if (output.stdout.split('\n').filter(Boolean).some(key => !safe.test(key))) throw Error('Unsupported local Git configuration.');
  const index = await exec('/usr/bin/git', ['-C', path, 'ls-files', '--stage', '-z'],
    { env: gitEnv, timeout: 5000, maxBuffer: 8_000_000 });
  if (index.stdout.split('\0').some(entry => entry.startsWith('160000 '))) throw Error('Git submodules are unsupported for execution.');

}
