import { MaefAdapter } from '../../../server/maef/adapter.js';

const executable = process.env.AECC_MAEF_BIN || '/home/agent/.local/bin/maef';
const workspace = process.env.AECC_TEST_WORKSPACE || process.cwd();
const roots = (process.env.AECC_WORKSPACE_ROOTS || '/workspace').split(',').filter(Boolean);
const adapter = new MaefAdapter(executable, roots);
const taskId = 'TASK-MVP1-MAEF-0514-COMPAT-20261228';

const tasks = await adapter.tasks('aecc', workspace, { taskId, limit: 1, evidenceLimit: 2 });
const recovery = await adapter.recover('aecc', workspace);
const result = {
  tasks: {
    adapterStatus: tasks.adapterStatus,
    version: tasks.maefVersion,
    querySchemaVersion: tasks.querySchemaVersion,
    exitCode: tasks.nativeExitCode,
    workspace: tasks.workspace,
    taskId: tasks.native?.tasks?.[0]?.task_id,
  },
  recovery: {
    adapterStatus: recovery.adapterStatus,
    version: recovery.maefVersion,
    exitCode: recovery.nativeExitCode,
    status: recovery.native?.status,
    repositoryRoot: recovery.native?.repository_root,
  },
};
console.log(JSON.stringify(result, null, 2));
if (tasks.adapterStatus !== 'available' || tasks.maefVersion !== '0.5.14' ||
    tasks.querySchemaVersion !== 1 || tasks.workspace !== workspace ||
    tasks.native?.tasks?.[0]?.task_id !== taskId || recovery.adapterStatus !== 'diagnostic' ||
    recovery.maefVersion !== '0.5.14' || recovery.native?.status !== 'NEEDS_REVALIDATION' ||
    recovery.native?.repository_root !== workspace) process.exitCode = 1;
