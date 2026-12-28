import test from 'node:test';
import assert from 'node:assert/strict';
import { runLatestWorkspaceStatusRequest, WorkspaceStatusRequestFence } from '../src/workspace-status-request.js';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => { resolve = resolvePromise; reject = rejectPromise; });
  return { promise, resolve, reject };
}

test('Workspace Status UI applies the newest refresh when responses complete out of order', async () => {
  const fence = new WorkspaceStatusRequestFence();
  fence.selectProject('project-a');
  const older = deferred<string>();
  const newer = deferred<string>();
  let displayed = '';
  let busy = false;
  const handlers = {
    success: (value: string) => { displayed = value; },
    failure: (error: unknown) => { throw error; },
    complete: () => { busy = false; },
  };
  busy = true;
  const olderRequest = runLatestWorkspaceStatusRequest(fence, 'project-a', () => older.promise, handlers);
  busy = true;
  const newerRequest = runLatestWorkspaceStatusRequest(fence, 'project-a', () => newer.promise, handlers);

  newer.resolve('new status');
  assert.equal(await newerRequest, true);
  assert.equal(displayed, 'new status');
  assert.equal(busy, false);
  older.resolve('old status');
  assert.equal(await olderRequest, false);
  assert.equal(displayed, 'new status');
  assert.equal(busy, false);
});

test('stale Workspace Status completion cannot clear busy while the latest request is pending', async () => {
  const fence = new WorkspaceStatusRequestFence();
  fence.selectProject('project-a');
  const stale = deferred<string>();
  const latest = deferred<string>();
  let busy = true;
  let displayed = '';
  const handlers = {
    success: (value: string) => { displayed = value; },
    failure: (error: unknown) => { throw error; },
    complete: () => { busy = false; },
  };
  const staleRequest = runLatestWorkspaceStatusRequest(fence, 'project-a', () => stale.promise, handlers);
  const latestRequest = runLatestWorkspaceStatusRequest(fence, 'project-a', () => latest.promise, handlers);

  stale.resolve('stale status');
  assert.equal(await staleRequest, false);
  assert.equal(displayed, '');
  assert.equal(busy, true);
  latest.resolve('latest status');
  assert.equal(await latestRequest, true);
  assert.equal(displayed, 'latest status');
  assert.equal(busy, false);
});

test('Workspace Status UI ignores stale failure and completion after switching projects', async () => {
  const fence = new WorkspaceStatusRequestFence();
  fence.selectProject('project-a');
  const oldRequest = deferred<string>();
  const errors: string[] = [];
  let completed = 0;
  const first = runLatestWorkspaceStatusRequest(fence, 'project-a', () => oldRequest.promise, {
    success: () => assert.fail('obsolete project response must not be applied'),
    failure: error => errors.push(String(error)),
    complete: () => { completed++; },
  });
  fence.selectProject('project-b');
  oldRequest.reject(new Error('old project failed'));

  assert.equal(await first, false);
  assert.deepEqual(errors, []);
  assert.equal(completed, 0);
});

test('Workspace Status UI reports an error and clears busy only for the current failed request', async () => {
  const fence = new WorkspaceStatusRequestFence();
  fence.selectProject('project-a');
  const current = deferred<string>();
  const errors: string[] = [];
  let completed = 0;
  const request = runLatestWorkspaceStatusRequest(fence, 'project-a', () => current.promise, {
    success: () => assert.fail('failed request must not be applied'),
    failure: error => errors.push(error instanceof Error ? error.message : String(error)),
    complete: () => { completed++; },
  });
  current.reject(new Error('current request failed'));
  assert.equal(await request, false);
  assert.deepEqual(errors, ['current request failed']);
  assert.equal(completed, 1);
});
