import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { chromium } from '@playwright/test';

const base = process.env.AECC_LIVE_BASE_URL || 'http://127.0.0.1:3214';
const configPath = process.env.AECC_LIVE_WORKSPACE_CONFIG;
if (!configPath) throw new Error('AECC_LIVE_WORKSPACE_CONFIG is required');
const bindings = JSON.parse(await readFile(configPath, 'utf8'));

async function treeDigest(root) {
  const dir = join(root, '.maef');
  const files = [];
  async function walk(path) {
    for (const entry of await readdir(path, { withFileTypes: true })) {
      const absolute = join(path, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) await walk(absolute);
      else if (entry.isFile()) files.push(absolute);
    }
  }
  try { await walk(dir); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  const rows = [];
  for (const file of files.sort()) rows.push([relative(dir, file), createHash('sha256').update(await readFile(file)).digest('hex')]);
  return createHash('sha256').update(JSON.stringify(rows)).digest('hex');
}

const before = {};
for (const [project, binding] of Object.entries(bindings)) before[project] = await treeDigest(binding.root);
const projects = await (await fetch(`${base}/api/projects`)).json();
const projectResults = [];
for (const project of projects) {
  const response = await fetch(`${base}/api/projects/${encodeURIComponent(project.id)}/maef-tasks?limit=50&offset=0&evidence_limit=20&max_bytes=1048576`);
  if (!response.ok) throw new Error(`MAEF tasks API failed for ${project.id}: ${response.status}`);
  const data = await response.json();
  const recoveryResponse = await fetch(`${base}/api/projects/${encodeURIComponent(project.id)}/maef-recovery`);
  if (!recoveryResponse.ok) throw new Error(`MAEF recovery API failed for ${project.id}: ${recoveryResponse.status}`);
  const recovery = await recoveryResponse.json();
  if (!['available', 'diagnostic'].includes(data.adapterStatus) || data.maefVersion !== '0.5.14' || data.querySchemaVersion !== 1 || !Array.isArray(data.native?.tasks) || data.nativeExitCode !== data.native?.exit_code) throw new Error(`MAEF 0.5.14 task contract failed for ${project.id}`);
  if (!['available', 'diagnostic'].includes(recovery.adapterStatus) || recovery.maefVersion !== '0.5.14') throw new Error(`MAEF 0.5.14 recovery contract failed for ${project.id}`);
  projectResults.push({ project: project.id, repository: data.repository, adapterStatus: data.adapterStatus, maefVersion: data.maefVersion, querySchemaVersion: data.querySchemaVersion, nativeStatus: data.native?.status, nativeExitCode: data.nativeExitCode, taskCount: data.native?.tasks?.length ?? 0, recoveryStatus: recovery.native?.status, recoveryExitCode: recovery.nativeExitCode });
}

const exactResponse = await fetch(`${base}/api/projects/aecc/maef-tasks?task_id=TASK-PROJECT-TASK-VIEW&limit=1&evidence_limit=20`);
if (!exactResponse.ok) throw new Error(`Exact MAEF task query failed: ${exactResponse.status}`);
const exact = await exactResponse.json();
if (exact.native?.tasks?.[0]?.task_id !== 'TASK-PROJECT-TASK-VIEW') throw new Error('MAEF task ID query did not return the exact task');

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage();
const pageErrors = [];
page.on('pageerror', error => pageErrors.push(error.message));
const ui = [];
for (const project of projects) {
  await page.goto(`${base}/projects/${encodeURIComponent(project.id)}`);
  await page.getByRole('button', { name: /MAEF 任务/ }).click();
  await page.getByText('progress tasks', { exact: true }).waitFor();
  await page.getByText(/\d+ 条当前页匹配/).waitFor();
  const text = await page.locator('body').innerText();
  ui.push({ project: project.id, taskCount: Number(text.match(/(\d+) 条当前页匹配/)?.[1]) });
}
await page.goto(`${base}/projects/aecc`);
await page.getByRole('button', { name: /MAEF 任务/ }).click();
await page.getByRole('button', { name: /TASK-PROJECT-TASK-VIEW · VERIFYING/ }).click();
await page.getByRole('dialog', { name: /MAEF 任务 TASK-PROJECT-TASK-VIEW 详情/ }).waitFor();
await page.goto(`${base}/agents`);
await page.getByRole('heading', { name: '平台接口状态', exact: true }).waitFor();
const agentText = await page.locator('body').innerText();
const agentSafeUnknown = agentText.includes('Codex App Server / CLI JSON') && agentText.includes('allowlisted_only') && agentText.includes('not_configured');
await browser.close();

const after = {};
for (const [project, binding] of Object.entries(bindings)) after[project] = await treeDigest(binding.root);
const result = { base, projects: projectResults, exactTaskId: exact.native.tasks[0].task_id, ui, aeccDetailOpened: true, agentSafeUnknown, workspaceLedgerHashes: { before, after, unchanged: JSON.stringify(before) === JSON.stringify(after) }, pageErrors };
console.log(JSON.stringify(result, null, 2));
if (!agentSafeUnknown || pageErrors.length || JSON.stringify(before) !== JSON.stringify(after)) process.exitCode = 1;
