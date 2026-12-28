import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { chmod, mkdtemp, mkdir, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import test from 'node:test';
import { inspectGitWorktree } from './git-worktree-identity.js';

const exec = promisify(execFile);
const git = async (root: string, ...args: string[]) => {
  await exec('/usr/bin/git', ['-C', root, ...args], {
    env: { PATH: '/usr/bin:/bin', HOME: '/tmp', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' },
  });
};

test('inspects main and linked worktrees, common directory, status and branch identity', async () => {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'aecc-worktree-')));
  const main = join(dir, 'repo'); const linked = join(dir, 'linked');
  try {
    await mkdir(main);
    await git(dir, 'init', main);
    await git(main, 'config', 'user.email', 'test@example.invalid');
    await git(main, 'config', 'user.name', 'Test');
    await writeFile(join(main, '.gitignore'), 'ignored.txt\n');
    await writeFile(join(main, 'tracked.txt'), 'tracked\n');
    await git(main, 'add', '.gitignore', 'tracked.txt'); await git(main, 'commit', '-m', 'initial');
    await git(main, 'remote', 'add', 'origin', 'https://github.com/zwdjoin/aecc.git');
    await git(main, 'branch', 'feature/linked');
    await git(main, 'worktree', 'add', linked, 'feature/linked');

    const mainId = await inspectGitWorktree({ path: main, allowedRoot: dir });
    const linkedId = await inspectGitWorktree({ path: linked, allowedRoot: dir, expectedCommonDirectory: join(main, '.git') });
    assert.equal(mainId.worktreePath, main);
    assert.equal(mainId.gitDirectory, await realpath(join(main, '.git')));
    assert.equal(mainId.commonDirectory, mainId.gitDirectory);
    assert.equal(mainId.originRepository, 'zwdjoin/aecc');
    assert.equal(linkedId.gitDirectory, await realpath(join(main, '.git', 'worktrees', 'linked')));
    assert.equal(linkedId.commonDirectory, mainId.commonDirectory);
    assert.equal(linkedId.branch, 'feature/linked');
    assert.equal(linkedId.dirty, false);

    await writeFile(join(linked, 'untracked.txt'), 'keep me');
    await writeFile(join(linked, 'ignored.txt'), 'also keep me');
    const dirty = await inspectGitWorktree({ path: linked, allowedRoot: dir });
    assert.equal(dirty.dirty, true);
    assert.equal(dirty.untracked, true);
    assert.equal(dirty.ignoredUntracked, true);
    assert.equal(await (await import('node:fs/promises')).readFile(join(linked, 'untracked.txt'), 'utf8'), 'keep me');
    assert.equal(await (await import('node:fs/promises')).readFile(join(linked, 'ignored.txt'), 'utf8'), 'also keep me');
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('does not execute a repository-local fsmonitor helper while reading status', async () => {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'aecc-worktree-fsmonitor-')));
  const main = join(dir, 'repo'); const marker = join(dir, 'helper-ran'); const helper = join(dir, 'fsmonitor-helper');
  try {
    await mkdir(main); await git(dir, 'init', main);
    await git(main, 'config', 'user.email', 'test@example.invalid'); await git(main, 'config', 'user.name', 'Test');
    await writeFile(join(main, 'tracked.txt'), 'x'); await git(main, 'add', 'tracked.txt'); await git(main, 'commit', '-m', 'initial');
    await writeFile(helper, `#!/bin/sh\nprintf ran > '${marker}'\nprintf "\n"\n`); await chmod(helper, 0o700);
    await git(main, 'config', 'core.fsmonitor', helper);
    await inspectGitWorktree({ path: main, allowedRoot: dir });
    await assert.rejects((await import('node:fs/promises')).stat(marker));
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('rejects symlink aliases, escaped roots and a different repository common directory', async () => {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'aecc-worktree-boundary-')));
  const main = join(dir, 'repo'); const other = join(dir, 'other'); const alias = join(dir, 'alias');
  try {
    await mkdir(main); await mkdir(other);
    await git(dir, 'init', main); await git(dir, 'init', other);
    await symlink(main, alias);
    await assert.rejects(inspectGitWorktree({ path: alias, allowedRoot: dir }));
    await assert.rejects(inspectGitWorktree({ path: main, allowedRoot: other }));
    await assert.rejects(inspectGitWorktree({ path: main, allowedRoot: dir, expectedCommonDirectory: other }));
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('rejects a linked worktree outside the approved path root', async () => {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'aecc-worktree-escape-')));
  const approved = join(dir, 'approved'); const main = join(approved, 'repo'); const outside = join(dir, 'outside');
  try {
    await mkdir(approved); await mkdir(main, { recursive: true });
    await git(dir, 'init', main); await git(main, 'config', 'user.email', 'test@example.invalid');
    await git(main, 'config', 'user.name', 'Test'); await writeFile(join(main, 'file'), 'x');
    await git(main, 'add', 'file'); await git(main, 'commit', '-m', 'initial');
    await git(main, 'branch', 'feature/outside'); await git(main, 'worktree', 'add', outside, 'feature/outside');
    await assert.rejects(inspectGitWorktree({ path: outside, allowedRoot: approved }));
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('rejects a linked worktree whose common directory escapes unless identity is explicit', async () => {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'aecc-worktree-common-')));
  const approved = join(dir, 'approved'); const main = join(dir, 'repo'); const linked = join(approved, 'linked');
  try {
    await mkdir(approved); await mkdir(main);
    await git(dir, 'init', main); await git(main, 'config', 'user.email', 'test@example.invalid');
    await git(main, 'config', 'user.name', 'Test'); await writeFile(join(main, 'file'), 'x');
    await git(main, 'add', 'file'); await git(main, 'commit', '-m', 'initial');
    await git(main, 'branch', 'feature/contained-path'); await git(main, 'worktree', 'add', linked, 'feature/contained-path');
    await assert.rejects(inspectGitWorktree({ path: linked, allowedRoot: approved }));
    await assert.rejects(inspectGitWorktree({ path: linked, allowedRoot: approved, expectedCommonDirectory: '' }));
    const identity = await inspectGitWorktree({ path: linked, allowedRoot: approved, expectedCommonDirectory: join(main, '.git') });
    assert.equal(identity.commonDirectory, await realpath(join(main, '.git')));
  } finally { await rm(dir, { recursive: true, force: true }); }
});
