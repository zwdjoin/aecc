import { randomUUID } from 'node:crypto';
import type { CoreBootstrap } from './core-bootstrap.js';
import { CliError } from './cli.js';
import { DomainEventService, AcceptanceEngineService, EvidenceRegistryService, GoalService, GoalTreeService, RequirementService, TaskService, VisionService,
  type CreateGoalInput, type PlanningAuthorization, type PlanningPermission } from './planning-application.js';
import type { JsonObject, TaskStatus, TaskVersionInput } from './planning-repository.js';
import type { EvidenceVersionInput } from './evidence-registry.js';
import type { AcceptanceEvaluationInput, AcceptanceDecisionInput } from './acceptance-engine.js';
import type { ExecutionPlanInput } from './execution-runs.js';
import type { AuthenticatedPrincipal } from './principal-contract.js';

const permissions: readonly PlanningPermission[] = ['vision:read', 'vision:write', 'goal:read', 'goal:write',
  'requirement:read', 'requirement:write', 'task:read', 'task:write', 'run:read', 'run:write', 'evidence:read', 'evidence:write', 'evidence:verify', 'acceptance:read', 'acceptance:evaluate', 'acceptance:decide', 'intervention:read', 'event:read'];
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
  const url = new URL(path, 'http://localhost');
  const route = /^\/api\/v1\/projects\/([^/]+)\/(.+)$/.exec(url.pathname);
  if (!route) throw new CliError('USAGE', 'This operation is not supported by the local Core transport.');
  const projectId = decodeURIComponent(route[1]!);
  const parts = route[2]!.split('/').map(decodeURIComponent);
  const [resource, id, action] = parts;
  const method = options.method ?? 'GET';
  return core.database.transaction(() => {
    const granted = new Set(core.localBootstrap.authorizeMany(principal, projectId, permissions));
    const context = { projectId, principalId: principal.id, principalKind: principal.kind, correlationId: randomUUID() };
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
    const evidence = new EvidenceRegistryService(projects, planning, authorization, core.planningApi.evidence);
    const acceptance = new AcceptanceEngineService(projects, planning, authorization, core.planningApi.acceptance);
    if (resource === 'events' && parts.length === 1 && method === 'GET') {
      const query: Record<string, string | number> = {};
      for (const [key,value] of url.searchParams) {
        if (!['offset','limit','eventType','aggregateType','aggregateId','taskId','requirementId','runId'].includes(key) || key in query)
          throw new CliError('USAGE','Invalid activity query.');
        query[key] = ['offset','limit'].includes(key) ? Number(value) : value;
      }
      return new DomainEventService(projects, planning, authorization).projectActivity(context, query);
    }
    if (resource === 'tasks' && action === 'dependencies') {
      if (parts.length === 3 && method === 'GET') return tasks.dependencies(context, id!);
      if (parts.length === 3 && method === 'POST') {
        const input = body(options.body, ['prerequisiteTaskId','condition','expectedVersion','idempotencyKey']);
        return tasks.addDependency(context, id!, input as unknown as {prerequisiteTaskId: string; condition: 'approved' | 'ready'; expectedVersion: number; idempotencyKey: string});
      }
      if (parts.length === 4 && method === 'DELETE') {
        const input = body(options.body, ['expectedVersion','idempotencyKey']);
        tasks.removeDependency(context, id!, parts[3]!, input.expectedVersion as number, input.idempotencyKey as string);
        return {removed: true};
      }
    }
    if (resource === 'runs' && parts.length === 1 && method === 'POST') {
      assertAllowed('run:write');
      const input = body(options.body, ['planId', 'idempotencyKey']);
      return executionRuns.createRun(projectId, input.planId as string, input.idempotencyKey as string,
        { actor: { type: 'principal', id: principal.id }, correlationId: context.correlationId });
    }
    if (resource === 'runs' && parts.length === 3 && action === 'cancel' && method === 'POST') {
      assertAllowed('run:write');
      const input = body(options.body, ['expectedVersion', 'reason', 'idempotencyKey']);
      const run = executionRuns.getRun(projectId, id!);
      if (!run) throw new CliError('NOT_FOUND', 'Run not found.');
      const event = { actor: { type: 'principal' as const, id: principal.id }, correlationId: context.correlationId };
      if (run.latestAttempt && ['starting','dispatched','running','awaiting_input','cancel_requested'].includes(run.latestAttempt.status)) {
        if (run.aggregateVersion !== input.expectedVersion) throw new CliError('REQUEST_FAILED', 'Stale Run version.');
        if (typeof input.reason !== 'string' || !input.reason.trim() || typeof input.idempotencyKey !== 'string' || !input.idempotencyKey.trim()) {
          throw new CliError('USAGE', 'Cancellation requires reason and idempotency key.');
        }
        if (run.latestAttempt.status !== 'cancel_requested') {
          executionRuns.observeAttempt(projectId, id!, run.latestAttempt.id, run.latestAttempt.aggregateVersion,
            { status: 'cancel_requested', details: { schema_version: 1, reason: input.reason } }, input.idempotencyKey, event);
        }
        return executionRuns.getRun(projectId, id!);
      }
      return executionRuns.cancelRun(projectId, id!, input.expectedVersion as number, input.reason as string, input.idempotencyKey as string, event);
    }
    if (resource === 'runs' && method === 'GET' && parts.length >= 3) {
      assertAllowed('run:read');
      let record: unknown = null;
      if (parts.length === 3 && action === 'transitions') record = executionRuns.listRunTransitions(projectId, id!);
      if (parts.length === 3 && action === 'attempts') record = executionRuns.listAttempts(projectId, id!);
      if (parts.length === 4 && action === 'attempts') record = executionRuns.getAttempt(projectId, id!, parts[3]!);
      if (parts.length === 5 && action === 'attempts' && parts[4] === 'events') record = executionRuns.listAttemptEvents(projectId, id!, parts[3]!);
      if (!record) throw new CliError('NOT_FOUND', 'Run or Attempt record not found.');
      return record;
    }
    if (resource === 'evidence') {
      if (parts.length === 1 && method === 'POST') return evidence.create(context, body(options.body, ['claim', 'sources', 'subjects', 'artifacts', 'producedAt', 'observedAt']) as unknown as EvidenceVersionInput);
      if (parts.length === 2 && method === 'GET') return evidence.get(context, id!);
      if (parts.length === 3 && action === 'versions' && method === 'GET') return evidence.versions(context, id!);
      if (parts.length === 3 && action === 'attestation' && method === 'POST') {
        const input = body(options.body, ['expectedVersion','contentHash','goalId','goalVersion','basis','confirm']);
        return evidence.attest(context, id!, input as any);
      }
      if (parts.length === 3 && action === 'verification' && method === 'POST') {
        const input = body(options.body, ['expectedVersion', 'status', 'method', 'result', 'observedAt']);
        return evidence.verify(context, id!, input.expectedVersion as number, input.status as 'verified' | 'rejected' | 'disputed' | 'expired', input.method as string, input.result as string, input.observedAt as string);
      }
    }
    if (resource === 'goals' && action === 'versions' && parts[4] === 'acceptance') {
      const goalVersionNo = Number(parts[3]);
      const goalId = id!;
      if (!/^[1-9]\d*$/.test(parts[3] ?? '') || !Number.isSafeInteger(goalVersionNo)) throw new CliError('USAGE', 'Goal version must be a positive integer.');
      if (parts.length === 5 && method === 'GET') return acceptance.currentDecision(context, goalId, goalVersionNo);
      if (parts.length === 6 && parts[5] === 'snapshot' && method === 'POST') return acceptance.ensureSnapshot(context, goalId, goalVersionNo);
      if (parts.length === 6 && parts[5] === 'records') {
        if (method === 'GET') return acceptance.decisions(context, goalId, goalVersionNo);
        if (method === 'POST') {
          const input = body(options.body, ['evaluationId', 'idempotencyKey', 'expectedDecisionVersion', 'outcome', 'reason', 'decidedAt']);
          return acceptance.decide(context, {...input, goalId, goalVersionNo} as unknown as AcceptanceDecisionInput);
        }
      }
      if (parts.length === 7 && parts[5] === 'applicability' && parts[6] === 'revocations' && method === 'POST') {
        const input = body(options.body, ['evaluationId','criterionId','reason']);
        return acceptance.revokeApplicability(context, goalId, goalVersionNo, input.evaluationId as string,
          input.criterionId as string, input.reason as string);
      }
      if (parts.length === 6 && parts[5] === 'evaluations') {
        if (method === 'GET') return acceptance.evaluations(context, goalId, goalVersionNo);
        if (method === 'POST') {
          const input = body(options.body, ['criteriaSnapshotId', 'idempotencyKey', 'method', 'summary', 'evaluatedAt', 'results']);
          if (!Array.isArray(input.results) || input.results.some(item => !item || typeof item !== 'object' || Array.isArray(item))) throw new CliError('USAGE', 'Evaluation results must be an array.');
          return acceptance.evaluate(context, {...input, goalId, goalVersionNo} as unknown as AcceptanceEvaluationInput);
        }
      }
    }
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
    if (resource === 'tasks' && parts.length === 3 && action === 'complete' && method === 'POST') {
      const input=body(options.body,['expectedVersion','decisionId','criterionEvidence','reason']);
      return tasks.complete(context,id!,input.expectedVersion as number,input.decisionId as string,
        input.criterionEvidence as Array<{criterionId:string;evidenceId:string;versionNo:number}>,input.reason as string);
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
