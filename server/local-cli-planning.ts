import { randomUUID } from 'node:crypto';
import type { CoreBootstrap } from './core-bootstrap.js';
import { CliError } from './cli.js';
import { EvidenceRegistryService, GoalService, GoalTreeService, RequirementService, TaskService, VisionService,
  type CreateGoalInput, type PlanningAuthorization, type PlanningPermission } from './planning-application.js';
import type { JsonObject, TaskStatus, TaskVersionInput } from './planning-repository.js';
import type { ExecutionPlanInput } from './execution-runs.js';
import type { AuthenticatedPrincipal } from './principal-contract.js';

const permissions: readonly PlanningPermission[] = ['vision:read', 'vision:write', 'goal:read', 'goal:write',
  'requirement:read', 'requirement:write', 'task:read', 'task:write', 'run:read', 'run:write', 'evidence:read', 'intervention:read'];
const taskFields = ['title', 'description', 'workType', 'priority', 'scope', 'definitionOfDone', 'acceptanceCriteria', 'goalLinks', 'requirementLinks'];

function body(value: unknown, allowed: readonly string[]): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !allowed.includes(key))) {
    throw new CliError('USAGE', 'Input contains missing or unsupported fields for this command.');
  }
  return value as Record<string, unknown>;
}

/** Calls existing application services inside one authorization/data transaction. Never starts a Provider. */
export function localPlanningRequest(core: CoreBootstrap, principal: AuthenticatedPrincipal, path: string,
  options: { method?: string; body?: unknown }): unknown {
  const route = /^\/api\/v1\/projects\/([^/]+)\/(.+)$/.exec(path);
  if (!route) throw new CliError('USAGE', 'This operation is not supported by the local Core transport.');
  const projectId = decodeURIComponent(route[1]!);
  const parts = route[2]!.split('/').map(decodeURIComponent);
  const [resource, id, action] = parts;
  const method = options.method ?? 'GET';
  return core.database.transaction(() => {
    const granted = new Set(core.localBootstrap.authorizeMany(principal, projectId, permissions));
    const context = { projectId, principalId: principal.id, correlationId: randomUUID() };
    const authorization: PlanningAuthorization = { assertAllowed(candidate, permission) {
      if (candidate.projectId !== projectId || candidate.principalId !== principal.id || !granted.has(permission)) {
        throw new CliError('FORBIDDEN', 'Project membership or operation Grant is missing, expired, or revoked.');
      }
    } };
    const assertAllowed = (permission: PlanningPermission) => authorization.assertAllowed(context, permission);
    const { projects, planning, executionRuns } = core.planningApi;
    const visions = new VisionService(projects, planning, authorization);
    const goals = new GoalService(projects, planning, authorization);
    const requirements = new RequirementService(projects, planning, authorization);
    const tasks = new TaskService(projects, planning, authorization);
    if (parts.length === 1 && method === 'POST') {
      if (resource === 'visions') return visions.create(context, body(options.body, ['content', 'status', 'sourceRef']) as unknown as
        {content: JsonObject; status?: 'candidate' | 'approved_main'; sourceRef?: string | null});
      if (resource === 'goals') return goals.create(context, body(options.body, ['visionId', 'parentGoalId', 'kind', 'maturity', 'executionStatus', 'version']) as unknown as CreateGoalInput);
      if (resource === 'requirements') return requirements.create(context, body(options.body, ['sourceSystem', 'externalId', 'metadata']) as unknown as
        { sourceSystem: string; externalId: string; metadata: JsonObject });
      if (resource === 'tasks') return tasks.create(context, body(options.body, taskFields) as unknown as TaskVersionInput);
      if (resource === 'execution-plans') {
        assertAllowed('run:write');
        const input = body(options.body, ['taskId', 'taskVersionId', 'sourceBaseSha', 'providerRef', 'profileRef', 'runtimeRef', 'workspaceRef',
          'permissions', 'budget', 'context', 'idempotencyKey']) as unknown as ExecutionPlanInput;
        tasks.get(context, input.taskId);
        return executionRuns.createPlan(projectId, input, { actor: { type: 'principal', id: principal.id }, correlationId: context.correlationId });
      }
    }
    if (resource === 'tasks' && parts.length === 3 && action === 'status' && method === 'POST') {
      const input = body(options.body, ['expectedVersion', 'status', 'reason']);
      return tasks.changeStatus(context, id!, input.expectedVersion as number, input.status as TaskStatus, input.reason as string);
    }
    if (resource === 'tasks' && parts.length === 2 && method === 'PATCH') {
      const input = body(options.body, [...taskFields, 'expectedVersion']);
      const { expectedVersion, ...version } = input;
      return tasks.revise(context, id!, expectedVersion as number, version as unknown as TaskVersionInput);
    }
    if (method === 'GET' && parts.length === 1) {
      if (resource === 'visions') return { visions: visions.list(context) };
      if (resource === 'goals') return { goals: goals.list(context) };
      if (resource === 'requirements') return { requirements: requirements.list(context) };
      if (resource === 'tasks') return tasks.list(context);
      if (resource === 'goal-tree') return new GoalTreeService(projects, planning, authorization).tree(context);
      if (resource === 'execution-plans') { assertAllowed('run:read'); return executionRuns.listPlans(projectId); }
      if (resource === 'runs') { assertAllowed('run:read'); return executionRuns.listRuns(projectId); }
      if (resource === 'evidence') return new EvidenceRegistryService(projects, planning, authorization, core.planningApi.evidence).list(context);
      if (resource === 'interventions') { assertAllowed('intervention:read'); return core.planningApi.interventions.list(projectId); }
    }
    if (method === 'GET' && parts.length === 2) {
      if (resource === 'visions') return visions.get(context, id!);
      if (resource === 'goals') return goals.get(context, id!);
      if (resource === 'requirements') return requirements.get(context, id!);
      if (resource === 'tasks') return tasks.get(context, id!);
      if (resource === 'execution-plans' || resource === 'runs') {
        assertAllowed('run:read');
        const record = resource === 'execution-plans' ? executionRuns.getPlan(projectId, id!) : executionRuns.getRun(projectId, id!);
        if (!record) throw new CliError('NOT_FOUND', 'Execution record not found.');
        return record;
      }
    }
    throw new CliError('USAGE', 'This operation is not supported by the local Core transport.');
  });
}
