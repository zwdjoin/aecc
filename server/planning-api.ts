import { randomUUID } from 'node:crypto';
import { Router, type Request, type Response, type NextFunction } from 'express';
import type { ProjectRepository } from './core-database.js';
import type { DomainEventQuery } from './domain-events.js';
import {
  AcceptanceEngineService, DomainEventService, EvidenceRegistryService, GoalDependencyService, GoalService, GoalTreeService, PlanningError, RequirementService, TaskService, VisionService,
  type PlanningAuthorization, type PlanningPermission, type ProjectContext, type RequirementObservationPolicy, type RequirementObservationProvider
} from './planning-application.js';
import { EvidenceRegistryRepository, type EvidenceQuery } from './evidence-registry.js';
import { AcceptanceEngineRepository, type AcceptanceDecisionInput, type AcceptanceEvaluationInput } from './acceptance-engine.js';
import { PlanningRepository } from './planning-repository.js';
import { HumanInterventionRepository } from './human-interventions.js';
import { ExecutionRunRepository } from './execution-runs.js';
import { parseAuthenticatedPrincipal, type AuthenticatedPrincipal } from './principal-contract.js';
import { ProjectMembershipAdministrationService, type ProjectMembershipRepository } from './project-memberships.js';

export interface PlanningPrincipalResolver {
  resolvePrincipal(request: Request): Promise<unknown> | unknown;
}

export interface PlanningProjectAuthorization {
  authorize(principal: AuthenticatedPrincipal, projectId: string, permission: PlanningPermission): Promise<boolean> | boolean;
  /** Optional atomic authorization snapshot for request-level consistency. */
  authorizeMany?(principal: AuthenticatedPrincipal, projectId: string,
    permissions: readonly PlanningPermission[]): Promise<readonly PlanningPermission[]> | readonly PlanningPermission[];
}

export interface PlanningApiIdentity extends PlanningPrincipalResolver, PlanningProjectAuthorization {}

/** Host-level actions, such as first-project provisioning, cannot be authorized by project membership. */
export interface PlanningSystemAuthorization {
  authorizeSystem(principal: AuthenticatedPrincipal, permission: PlanningPermission): Promise<boolean> | boolean;
}

export interface RunAttemptObservationVerifier {
  verifyObservation(request: Request, context: ProjectContext, runId: string, attemptId: string): Promise<boolean> | boolean;
}

export interface PlanningApiDependencies {
  projects: ProjectRepository;
  planning: PlanningRepository;
  evidence: EvidenceRegistryRepository;
  acceptance: AcceptanceEngineRepository;
  interventions: HumanInterventionRepository;
  executionRuns: ExecutionRunRepository;
  memberships: ProjectMembershipRepository;
  identity: PlanningApiIdentity;
  runAttemptObservationVerifier?: RunAttemptObservationVerifier;
  observationProvider?: RequirementObservationProvider;
  observationPolicy?: RequirementObservationPolicy;
}

function bodyObject(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new PlanningError('INVALID_INPUT', 400, 'Request body must be an object');
  return value as Record<string, unknown>;
}

function stringField(body: Record<string, unknown>, field: string): string {
  const value = body[field];
  if (typeof value !== 'string') throw new PlanningError('INVALID_INPUT', 400, `${field} must be text`);
  return value;
}

function nullableStringField(body: Record<string, unknown>, field: string, required = false): string | null {
  const value = body[field];
  if (required && value === undefined) throw new PlanningError('INVALID_INPUT', 400, `${field} is required`);
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') throw new PlanningError('INVALID_INPUT', 400, `${field} must be text or null`);
  return value;
}

function intField(body: Record<string, unknown>, field: string): number {
  const value = body[field];
  if (!Number.isSafeInteger(value) || (value as number) < 1) throw new PlanningError('INVALID_INPUT', 400, `${field} must be a positive integer`);
  return value as number;
}

function positivePathVersion(request: Request, name: string): number {
  const value = param(request, name);
  if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value))) throw new PlanningError('INVALID_INPUT', 400, `${name} is invalid`);
  return Number(value);
}

function pageQuery(request: Request): { offset?: number; limit?: number } {
  const integer = (name: string): number | undefined => {
    const value = request.query[name];
    if (value === undefined) return undefined;
    if (typeof value !== 'string' || !/^(0|[1-9]\d*)$/.test(value)) throw new PlanningError('INVALID_INPUT', 400, `${name} is invalid`);
    return Number(value);
  };
  return { offset: integer('offset'), limit: integer('limit') };
}

function taskStatusQuery(request: Request): string | undefined {
  const value = request.query.status;
  if (value === undefined) return undefined;
  if (typeof value !== 'string') throw new PlanningError('INVALID_INPUT', 400, 'status is invalid');
  return value;
}

function jsonField(body: Record<string, unknown>, field: string): Record<string, unknown> {
  const value = body[field];
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new PlanningError('INVALID_INPUT', 400, `${field} must be an object`);
  return value as Record<string, unknown>;
}

function param(request: Request, name: string): string {
  const value = request.params[name];
  if (typeof value !== 'string' || !value) throw new PlanningError('INVALID_INPUT', 400, `${name} is invalid`);
  return value;
}

function eventQuery(request: Request): DomainEventQuery {
  const integer = (name: string): number | undefined => {
    const value = request.query[name];
    if (value === undefined) return undefined;
    if (typeof value !== 'string' || !/^(0|[1-9]\d*)$/.test(value)) throw new PlanningError('INVALID_INPUT', 400, `${name} is invalid`);
    return Number(value);
  };
  const text = (name: string): string | undefined => {
    const value = request.query[name];
    if (value === undefined) return undefined;
    if (typeof value !== 'string') throw new PlanningError('INVALID_INPUT', 400, `${name} is invalid`);
    return value;
  };
  return { offset: integer('offset'), limit: integer('limit'), eventType: text('eventType'),
    aggregateType: text('aggregateType'), aggregateId: text('aggregateId'), taskId: text('taskId'),
    requirementId: text('requirementId'), runId: text('runId') };
}

function evidenceQuery(request: Request): EvidenceQuery {
  const integer = (name: string): number | undefined => {
    const value = request.query[name];
    if (value === undefined) return undefined;
    if (typeof value !== 'string' || !/^(0|[1-9]\d*)$/.test(value)) throw new PlanningError('INVALID_INPUT', 400, `${name} is invalid`);
    return Number(value);
  };
  const text = (name: string): string | undefined => {
    const value = request.query[name];
    if (value === undefined) return undefined;
    if (typeof value !== 'string') throw new PlanningError('INVALID_INPUT', 400, `${name} is invalid`);
    return value;
  };
  return { offset: integer('offset'), limit: integer('limit'), verificationStatus: text('verificationStatus') as EvidenceQuery['verificationStatus'],
    subjectType: text('subjectType') as EvidenceQuery['subjectType'], subjectId: text('subjectId'), sourceKind: text('sourceKind') as EvidenceQuery['sourceKind'] };
}

function objectArray(body: Record<string, unknown>, field: string): Array<Record<string, unknown>> {
  const value = body[field];
  if (!Array.isArray(value)) throw new PlanningError('INVALID_INPUT', 400, `${field} must be an array`);
  return value.map(item => bodyObject(item));
}

function failResponse(res: Response, error: unknown): void {
  const expected = error instanceof PlanningError ? error : new PlanningError('INTERNAL_ERROR', 500, 'Request failed');
  res.status(expected.status).json({ error: { code: expected.code, message: expected.message, requestId: String(res.locals.requestId ?? '') } });
}

function interventionApiError(error: unknown): PlanningError {
  if (error instanceof PlanningError) return error;
  const message = error instanceof Error ? error.message : '';
  const code = (error as { code?: string } | null)?.code ?? '';
  if (/not found/i.test(message) || code.includes('FOREIGNKEY')) return new PlanningError('NOT_FOUND', 404, 'Project resource not found');
  if (/stale|terminal|idempotency|conflicts|already decided/i.test(message) || code.includes('CONSTRAINT_UNIQUE')) {
    return new PlanningError('CONFLICT', 409, 'Intervention conflicts with current state');
  }
  if (/invalid|required|must be|duplicate|is invalid/i.test(message)) return new PlanningError('INVALID_INPUT', 400, 'Intervention input is invalid');
  return new PlanningError('INTERNAL_ERROR', 500, 'Intervention could not be recorded');
}
function runApiError(error: unknown): PlanningError {
  if (error instanceof PlanningError) return error;
  const message = error instanceof Error ? error.message : '';
  const code = (error as { code?: string } | null)?.code ?? '';
  if (/not found/i.test(message) || code.includes('FOREIGNKEY')) return new PlanningError('NOT_FOUND', 404, 'Project resource not found');
  if (/stale|cannot be|idempotency|conflicts|already exists|must be reconciled/i.test(message) || code.includes('CONSTRAINT_UNIQUE')) {
    return new PlanningError('CONFLICT', 409, 'Run command conflicts with current state');
  }
  if (/invalid|required|must be|is invalid|too large/i.test(message)) return new PlanningError('INVALID_INPUT', 400, 'Run input is invalid');
  return new PlanningError('INTERNAL_ERROR', 500, 'Run command could not be recorded');
}

export function createPlanningApi(dependencies: PlanningApiDependencies): Router {
  const router = Router();
  type Services = { visions: VisionService; goals: GoalService; dependencies: GoalDependencyService; events: DomainEventService;
    evidence: EvidenceRegistryService;
    acceptance: AcceptanceEngineService;
    memberships: ProjectMembershipAdministrationService;
    tree: GoalTreeService; requirements: RequirementService; tasks: TaskService; interventions: HumanInterventionRepository;
    executionRuns: ExecutionRunRepository };

  router.use((_req, res, next) => {
    res.locals.requestId = randomUUID();
    res.setHeader('X-Request-Id', res.locals.requestId);
    next();
  });

  async function withContext<T>(req: Request, res: Response, permission: PlanningPermission,
    work: (context: ProjectContext, services: Services) => Promise<T> | T): Promise<T> {
    const principal = parseAuthenticatedPrincipal(await dependencies.identity.resolvePrincipal(req));
    if (!principal) throw new PlanningError('UNAUTHENTICATED', 401, 'Authentication required');
    const projectId = param(req, 'projectId');
    const requestedPermissions: PlanningPermission[] = [permission];
    // Services can verify scoped related resources with their own read permission.
    for (const other of ['vision:read','vision:write','goal:read','goal:write','requirement:read','requirement:write','event:read','task:read','task:write',
      'evidence:read','evidence:write','evidence:verify','intervention:read','intervention:write','membership:read','membership:manage',
      'run:read','run:write','run:observe'] as PlanningPermission[]) {
      if (other !== permission) requestedPermissions.push(other);
    }
    for (const other of ['acceptance:read','acceptance:evaluate','acceptance:decide'] as PlanningPermission[]) {
      if (other !== permission) requestedPermissions.push(other);
    }
    let snapshot: readonly PlanningPermission[];
    if (dependencies.identity.authorizeMany) {
      snapshot = await dependencies.identity.authorizeMany(principal, projectId, requestedPermissions);
    } else {
      if (!await dependencies.identity.authorize(principal, projectId, permission)) {
        throw new PlanningError('FORBIDDEN', 403, 'Project permission denied');
      }
      const fallbackSnapshot: PlanningPermission[] = [permission];
      for (const requested of requestedPermissions.slice(1)) {
        if (await dependencies.identity.authorize(principal, projectId, requested)) fallbackSnapshot.push(requested);
      }
      snapshot = fallbackSnapshot;
    }
    const permissions = new Set(snapshot);
    if (!permissions.has(permission)) throw new PlanningError('FORBIDDEN', 403, 'Project permission denied');
    const authorization: PlanningAuthorization = {
      assertAllowed(_context, requested) {
        if (!permissions.has(requested)) throw new PlanningError('FORBIDDEN', 403, 'Project permission denied');
      }
    };
    const services: Services = {
      visions: new VisionService(dependencies.projects, dependencies.planning, authorization),
      goals: new GoalService(dependencies.projects, dependencies.planning, authorization),
      dependencies: new GoalDependencyService(dependencies.projects, dependencies.planning, authorization),
      events: new DomainEventService(dependencies.projects, dependencies.planning, authorization),
      evidence: new EvidenceRegistryService(dependencies.projects, dependencies.planning, authorization, dependencies.evidence),
      acceptance: new AcceptanceEngineService(dependencies.projects, dependencies.planning, authorization, dependencies.acceptance),
      memberships: new ProjectMembershipAdministrationService(dependencies.projects, dependencies.memberships, authorization),
      tree: new GoalTreeService(dependencies.projects, dependencies.planning, authorization),
      requirements: new RequirementService(dependencies.projects, dependencies.planning, authorization,
        dependencies.observationProvider, dependencies.observationPolicy),
      tasks: new TaskService(dependencies.projects, dependencies.planning, authorization),
      interventions: dependencies.interventions,
      executionRuns: dependencies.executionRuns
    };

    return work({ principalId: principal.id, principalKind: principal.kind, projectId, correlationId: String(res.locals.requestId) }, services);
  }

  type RouteContext = ProjectContext & Services;
  const route = (permission: PlanningPermission, handler: (req: Request, res: Response, context: RouteContext) => Promise<unknown> | unknown) =>
    (req: Request, res: Response, next: NextFunction) => {
      void withContext(req, res, permission, (context, services) => handler(req, res, Object.assign(context, services)))
        .catch(error => failResponse(res, error)).then(() => undefined, next);
    };

  router.get('/:projectId/memberships', route('membership:read', (_req, res, context) =>
    res.json({ memberships: context.memberships.list(context) })));
  router.patch('/:projectId/memberships/:membershipId', route('membership:manage', (req, res, context) => {
    const body = bodyObject(req.body);
    const status = stringField(body, 'status');
    if (status !== 'suspended' && status !== 'revoked') throw new PlanningError('INVALID_INPUT', 400, 'status is invalid');
    res.json(context.memberships.transition(context, param(req, 'membershipId'), intField(body, 'expectedVersion'),
      status, stringField(body, 'reason')));
  }));

  router.get('/:projectId/visions', route('vision:read', (_req, res, context) => res.json({ visions: context.visions.list(context) })));
  router.post('/:projectId/visions', route('vision:write', (req, res, context) => {
    const body = bodyObject(req.body);
    const record = context.visions.create(context, { content: jsonField(body, 'content') as any,
      status: body.status as 'candidate' | 'approved_main' | undefined, sourceRef: nullableStringField(body, 'sourceRef') });
    res.status(201).json(record);
  }));
  router.get('/:projectId/visions/:visionId', route('vision:read', (req, res, context) => res.json(context.visions.get(context, param(req, 'visionId')))));
  router.patch('/:projectId/visions/:visionId', route('vision:write', (req, res, context) => {
    const body = bodyObject(req.body);
    res.json(context.visions.revise(context, param(req, 'visionId'), intField(body, 'expectedVersion'), jsonField(body, 'content') as any,
      nullableStringField(body, 'sourceRef')));
  }));
  router.post('/:projectId/visions/:visionId/approve-main', route('vision:write', (req, res, context) => {
    res.json(context.visions.approveMain(context, param(req, 'visionId'), intField(bodyObject(req.body), 'expectedVersion')));
  }));
  router.post('/:projectId/visions/:visionId/archive', route('vision:write', (req, res, context) => {
    res.json(context.visions.archive(context, param(req, 'visionId'), intField(bodyObject(req.body), 'expectedVersion')));
  }));
  router.get('/:projectId/visions/:visionId/versions', route('vision:read', (req, res, context) => res.json({ versions: context.visions.versions(context, param(req, 'visionId')) })));

  router.get('/:projectId/goals', route('goal:read', (_req, res, context) => res.json({ goals: context.goals.list(context) })));
  router.post('/:projectId/goals', route('goal:write', (req, res, context) => {
    const body = bodyObject(req.body);
    const record = context.goals.create(context, { visionId: body.visionId as string | null | undefined,
      parentGoalId: body.parentGoalId as string | null | undefined, kind: body.kind as any,
      maturity: body.maturity as any, executionStatus: body.executionStatus as any,
      version: jsonField(body, 'version') as any });
    res.status(201).json(record);
  }));
  router.get('/:projectId/goals/:goalId', route('goal:read', (req, res, context) => res.json(context.goals.get(context, param(req, 'goalId')))));
  router.patch('/:projectId/goals/:goalId', route('goal:write', (req, res, context) => {
    const body = bodyObject(req.body);
    res.json(context.goals.revise(context, param(req, 'goalId'), intField(body, 'expectedVersion'), jsonField(body, 'version') as any));
  }));
  router.post('/:projectId/goals/:goalId/archive', route('goal:write', (req, res, context) => {
    res.json(context.goals.archive(context, param(req, 'goalId'), intField(bodyObject(req.body), 'expectedVersion')));
  }));
  router.get('/:projectId/goals/:goalId/versions', route('goal:read', (req, res, context) => res.json({ versions: context.goals.versions(context, param(req, 'goalId')) })));
  router.get('/:projectId/tasks', route('task:read', (req, res, context) => {
    const page = pageQuery(req); res.json(context.tasks.list(context, page.offset, page.limit, taskStatusQuery(req)));
  }));
  router.post('/:projectId/tasks', route('task:write', (req, res, context) => {
    const body = bodyObject(req.body);
    const record = context.tasks.create(context, { title: stringField(body, 'title'), description: stringField(body, 'description'),
      workType: stringField(body, 'workType') as any, priority: stringField(body, 'priority') as any,
      scope: jsonField(body, 'scope') as any, definitionOfDone: jsonField(body, 'definitionOfDone') as any,
      acceptanceCriteria: jsonField(body, 'acceptanceCriteria') as any,
      goalLinks: body.goalLinks as any, requirementLinks: body.requirementLinks as any });
    res.status(201).json(record);
  }));
  router.get('/:projectId/tasks/:taskId', route('task:read', (req, res, context) =>
    res.json(context.tasks.get(context, param(req, 'taskId')))));
  router.patch('/:projectId/tasks/:taskId', route('task:write', (req, res, context) => {
    const body = bodyObject(req.body);
    res.json(context.tasks.revise(context, param(req, 'taskId'), intField(body, 'expectedVersion'), {
      title: stringField(body, 'title'), description: stringField(body, 'description'),
      workType: stringField(body, 'workType') as any, priority: stringField(body, 'priority') as any,
      scope: jsonField(body, 'scope') as any, definitionOfDone: jsonField(body, 'definitionOfDone') as any,
      acceptanceCriteria: jsonField(body, 'acceptanceCriteria') as any,
      goalLinks: body.goalLinks as any, requirementLinks: body.requirementLinks as any
    }));
  }));
  router.post('/:projectId/tasks/:taskId/complete', route('task:write', (req,res,context)=>{
    const body=bodyObject(req.body);
    res.json(context.tasks.complete(context,param(req,'taskId'),intField(body,'expectedVersion'),
      stringField(body,'decisionId'),objectArray(body,'criterionEvidence').map(e=>({criterionId:stringField(e,'criterionId'),
        evidenceId:stringField(e,'evidenceId'),versionNo:intField(e,'versionNo')})),stringField(body,'reason')));
  }));
  router.post('/:projectId/tasks/:taskId/status', route('task:write', (req, res, context) => {
    const body = bodyObject(req.body);
    res.json(context.tasks.changeStatus(context, param(req, 'taskId'), intField(body, 'expectedVersion'),
      stringField(body, 'status') as any, stringField(body, 'reason')));
  }));
  router.get('/:projectId/tasks/:taskId/versions', route('task:read', (req, res, context) =>
    res.json({ versions: context.tasks.versions(context, param(req, 'taskId')) })));
  router.get('/:projectId/tasks/:taskId/dependencies', route('task:read', (req, res, context) =>
    res.json(context.tasks.dependencies(context, param(req, 'taskId')))));
  router.post('/:projectId/tasks/:taskId/dependencies', route('task:write', (req, res, context) => {
    const body = bodyObject(req.body);
    res.status(201).json(context.tasks.addDependency(context, param(req, 'taskId'), {
      prerequisiteTaskId: stringField(body, 'prerequisiteTaskId'), condition: stringField(body, 'condition') as any,
      expectedVersion: intField(body, 'expectedVersion'), idempotencyKey: stringField(body, 'idempotencyKey')
    }));
  }));
  router.delete('/:projectId/tasks/:taskId/dependencies/:dependencyId', route('task:write', (req, res, context) => {
    const body = bodyObject(req.body);
    context.tasks.removeDependency(context, param(req, 'taskId'), param(req, 'dependencyId'), intField(body, 'expectedVersion'),
      stringField(body, 'idempotencyKey'));
    res.status(204).end();
  }));
  router.get('/:projectId/interventions', route('intervention:read', (req, res, context) => {
    const page = pageQuery(req);
    res.json(context.interventions.list(context.projectId, page.offset, page.limit));
  }));
  router.post('/:projectId/interventions', route('intervention:write', (req, res, context) => {
    const body = bodyObject(req.body);
    try {
      const record = context.interventions.create(context.projectId, {
        taskId: nullableStringField(body, 'taskId'), category: stringField(body, 'category') as any,
        priority: stringField(body, 'priority') as any, title: stringField(body, 'title'),
        description: stringField(body, 'description'), requestedDecision: stringField(body, 'requestedDecision'),
        evidence: body.evidence as any, idempotencyKey: stringField(body, 'idempotencyKey')
      }, { actor: { type: 'principal', id: context.principalId }, correlationId: context.correlationId ?? randomUUID(),
        causationId: context.causationId ?? null });
      res.status(201).json(record);
    } catch (error) { throw interventionApiError(error); }
  }));
  router.get('/:projectId/interventions/:interventionId', route('intervention:read', (req, res, context) => {
    const record = context.interventions.get(context.projectId, param(req, 'interventionId'));
    if (!record) throw new PlanningError('NOT_FOUND', 404, 'Intervention not found');
    res.json(record);
  }));
  router.get('/:projectId/execution-plans', route('run:read', (req, res, context) => {
    const page = pageQuery(req);
    try { res.json(context.executionRuns.listPlans(context.projectId, page.offset, page.limit)); }
    catch (error) { throw runApiError(error); }
  }));
  router.post('/:projectId/execution-plans', route('run:write', (req, res, context) => {
    const body = bodyObject(req.body);
    try {
      res.status(201).json(context.executionRuns.createPlan(context.projectId, {
        taskId: stringField(body, 'taskId'), taskVersionId: stringField(body, 'taskVersionId'),
        sourceBaseSha: nullableStringField(body, 'sourceBaseSha'), providerRef: nullableStringField(body, 'providerRef'),
        profileRef: nullableStringField(body, 'profileRef'), runtimeRef: nullableStringField(body, 'runtimeRef'),
        workspaceRef: nullableStringField(body, 'workspaceRef'), permissions: jsonField(body, 'permissions') as any,
        budget: jsonField(body, 'budget') as any, context: jsonField(body, 'context') as any,
        idempotencyKey: stringField(body, 'idempotencyKey')
      }, { actor: { type: 'principal', id: context.principalId }, correlationId: context.correlationId ?? randomUUID(),
        causationId: context.causationId ?? null }));
    } catch (error) { throw runApiError(error); }
  }));
  router.get('/:projectId/execution-plans/:planId', route('run:read', (req, res, context) => {
    const plan = context.executionRuns.getPlan(context.projectId, param(req, 'planId'));
    if (!plan) throw new PlanningError('NOT_FOUND', 404, 'ExecutionPlan not found');
    res.json(plan);
  }));
  router.get('/:projectId/runs', route('run:read', (req, res, context) => {
    const page = pageQuery(req);
    try { res.json(context.executionRuns.listRuns(context.projectId, page.offset, page.limit)); }
    catch (error) { throw runApiError(error); }
  }));
  router.post('/:projectId/runs', route('run:write', (req, res, context) => {
    const body = bodyObject(req.body);
    try {
      res.status(201).json(context.executionRuns.createRun(context.projectId, stringField(body, 'planId'),
        stringField(body, 'idempotencyKey'), { actor: { type: 'principal', id: context.principalId },
          correlationId: context.correlationId ?? randomUUID(), causationId: context.causationId ?? null }));
    } catch (error) { throw runApiError(error); }
  }));
  router.get('/:projectId/runs/:runId', route('run:read', (req, res, context) => {
    const run = context.executionRuns.getRun(context.projectId, param(req, 'runId'));
    if (!run) throw new PlanningError('NOT_FOUND', 404, 'Run not found');
    res.json(run);
  }));
  router.get('/:projectId/runs/:runId/transitions', route('run:read', (req, res, context) => {
    const page = pageQuery(req);
    try {
      const result = context.executionRuns.listRunTransitions(context.projectId, param(req, 'runId'), page.offset, page.limit);
      if (!result) throw new PlanningError('NOT_FOUND', 404, 'Run not found');
      res.json(result);
    } catch (error) { throw runApiError(error); }
  }));
  router.get('/:projectId/runs/:runId/attempts', route('run:read', (req, res, context) => {
    const page = pageQuery(req);
    try {
      const result = context.executionRuns.listAttempts(context.projectId, param(req, 'runId'), page.offset, page.limit);
      if (!result) throw new PlanningError('NOT_FOUND', 404, 'Run not found');
      res.json(result);
    } catch (error) { throw runApiError(error); }
  }));
  router.get('/:projectId/runs/:runId/attempts/:attemptId', route('run:read', (req, res, context) => {
    const attempt = context.executionRuns.getAttempt(context.projectId, param(req, 'runId'), param(req, 'attemptId'));
    if (!attempt) throw new PlanningError('NOT_FOUND', 404, 'Run Attempt not found');
    res.json(attempt);
  }));
  router.get('/:projectId/runs/:runId/attempts/:attemptId/events', route('run:read', (req, res, context) => {
    const page = pageQuery(req);
    try {
      const result = context.executionRuns.listAttemptEvents(context.projectId, param(req, 'runId'), param(req, 'attemptId'), page.offset, page.limit);
      if (!result) throw new PlanningError('NOT_FOUND', 404, 'Run Attempt not found');
      res.json(result);
    } catch (error) { throw runApiError(error); }
  }));
  router.post('/:projectId/runs/:runId/prepare', route('run:write', (req, res, context) => {
    const body = bodyObject(req.body);
    try {
      res.json(context.executionRuns.prepareRun(context.projectId, param(req, 'runId'), intField(body, 'expectedVersion'), {
        baseSha: stringField(body, 'baseSha'), context: jsonField(body, 'context') as any
      }, stringField(body, 'idempotencyKey'), { actor: { type: 'principal', id: context.principalId },
        correlationId: context.correlationId ?? randomUUID(), causationId: context.causationId ?? null }));
    } catch (error) { throw runApiError(error); }
  }));
  router.post('/:projectId/runs/:runId/cancel', route('run:write', (req, res, context) => {
    const body = bodyObject(req.body);
    try {
      res.json(context.executionRuns.cancelRun(context.projectId, param(req, 'runId'), intField(body, 'expectedVersion'),
        stringField(body, 'reason'), stringField(body, 'idempotencyKey'), { actor: { type: 'principal', id: context.principalId },
          correlationId: context.correlationId ?? randomUUID(), causationId: context.causationId ?? null }));
    } catch (error) { throw runApiError(error); }
  }));
  router.post('/:projectId/runs/:runId/attempts', route('run:write', (req, res, context) => {
    const body = bodyObject(req.body);
    try {
      res.status(201).json(context.executionRuns.startAttempt(context.projectId, param(req, 'runId'),
        intField(body, 'expectedRunVersion'), stringField(body, 'idempotencyKey'), {
          actor: { type: 'principal', id: context.principalId }, correlationId: context.correlationId ?? randomUUID(),
          causationId: context.causationId ?? null
        }));
    } catch (error) { throw runApiError(error); }
  }));
  router.post('/:projectId/runs/:runId/attempts/:attemptId/observations', route('run:observe', async (req, res, context) => {
    if (!dependencies.runAttemptObservationVerifier) {
      throw new PlanningError('RUNTIME_OBSERVATION_UNAVAILABLE', 503, 'Trusted Runtime observation verification is unavailable');
    }
    const runId = param(req, 'runId'); const attemptId = param(req, 'attemptId');
    if (!await dependencies.runAttemptObservationVerifier.verifyObservation(req, context, runId, attemptId)) {
      throw new PlanningError('FORBIDDEN', 403, 'Run Attempt observation source could not be verified');
    }
    const body = bodyObject(req.body);
    try {
      res.json(context.executionRuns.observeAttempt(context.projectId, runId, attemptId,
        intField(body, 'expectedVersion'), {
          status: stringField(body, 'status') as any,
          result: body.result === undefined || body.result === null ? null : jsonField(body, 'result') as any,
          failure: body.failure === undefined || body.failure === null ? null : jsonField(body, 'failure') as any,
          resourceUsage: body.resourceUsage === undefined || body.resourceUsage === null ? null : jsonField(body, 'resourceUsage') as any,
          details: body.details === undefined || body.details === null ? undefined : jsonField(body, 'details') as any
        }, stringField(body, 'idempotencyKey'), {
          actor: { type: 'principal', id: context.principalId }, correlationId: context.correlationId ?? randomUUID(),
          causationId: context.causationId ?? null
        }));
    } catch (error) { throw runApiError(error); }
  }));
  router.post('/:projectId/runs/:runId/attempts/:attemptId/cancel', route('run:write', (req, res, context) => {
    const body = bodyObject(req.body);
    try {
      res.json(context.executionRuns.observeAttempt(context.projectId, param(req, 'runId'), param(req, 'attemptId'),
        intField(body, 'expectedVersion'), {
          status: 'cancel_requested', details: { schema_version: 1, reason: stringField(body, 'reason') }
        }, stringField(body, 'idempotencyKey'), {
          actor: { type: 'principal', id: context.principalId }, correlationId: context.correlationId ?? randomUUID(),
          causationId: context.causationId ?? null
        }));
    } catch (error) { throw runApiError(error); }
  }));
  router.post('/:projectId/interventions/:interventionId/decision', route('intervention:write', (req, res, context) => {
    const body = bodyObject(req.body);
    try {
      const record = context.interventions.decide(context.projectId, param(req, 'interventionId'), {
        status: stringField(body, 'status') as any, rationale: stringField(body, 'rationale'),
        idempotencyKey: stringField(body, 'idempotencyKey'), expectedVersion: intField(body, 'expectedVersion')
      }, context.principalId, { actor: { type: 'principal', id: context.principalId },
        correlationId: context.correlationId ?? randomUUID(), causationId: context.causationId ?? null });
      res.json(record);
    } catch (error) { throw interventionApiError(error); }
  }));
  router.get('/:projectId/goal-dependencies', route('goal:read', (_req, res, context) => res.json(context.dependencies.graph(context))));
  router.get('/:projectId/events', route('event:read', (req, res, context) =>
    res.json(context.events.projectActivity(context, eventQuery(req)))));
  router.get('/:projectId/aggregates/:aggregateType/:aggregateId/events', route('event:read', (req, res, context) =>
    res.json(context.events.aggregateHistory(context, param(req, 'aggregateType'), param(req, 'aggregateId'), eventQuery(req)))));

  router.get('/:projectId/artifacts', route('evidence:read', (req, res, context) =>
    res.json(context.evidence.artifacts(context, Number(req.query.offset ?? 0), Number(req.query.limit ?? 50)))));
  router.post('/:projectId/artifacts', route('evidence:write', (req, res, context) => {
    const body = bodyObject(req.body);
    const artifact = context.evidence.registerArtifact(context, { sourceKind: stringField(body, 'sourceKind') as any,
      locatorKind: stringField(body, 'locatorKind') as any, locator: stringField(body, 'locator'),
      sourceVersion: nullableStringField(body, 'sourceVersion'), mediaType: nullableStringField(body, 'mediaType'),
      contentSummary: nullableStringField(body, 'contentSummary'), claimedSha256: nullableStringField(body, 'claimedSha256'),
      producedAt: nullableStringField(body, 'producedAt'), observedAt: nullableStringField(body, 'observedAt') ?? undefined });
    res.status(201).json(artifact);
  }));
  router.get('/:projectId/artifacts/:artifactId', route('evidence:read', (req, res, context) =>
    res.json(context.evidence.artifact(context, param(req, 'artifactId'), Number(req.query.offset ?? 0), Number(req.query.limit ?? 20)))));
  router.post('/:projectId/artifacts/:artifactId/observations', route('evidence:verify', (req, res, context) => {
    const body = bodyObject(req.body);
    res.status(201).json(context.evidence.observeArtifact(context, param(req, 'artifactId'), {
      outcome: stringField(body, 'outcome') as any, method: stringField(body, 'method'),
      observedSha256: nullableStringField(body, 'observedSha256'), detail: body.detail === undefined ? undefined : jsonField(body, 'detail') as any,
      observedAt: nullableStringField(body, 'observedAt') ?? undefined }));
  }));
  router.get('/:projectId/evidence', route('evidence:read', (req, res, context) => res.json(context.evidence.list(context, evidenceQuery(req)))));
  router.post('/:projectId/evidence', route('evidence:write', (req, res, context) => {
    const body = bodyObject(req.body);
    const record = context.evidence.create(context, { claim: stringField(body, 'claim'),
      sources: objectArray(body, 'sources') as any, subjects: body.subjects === undefined ? [] : objectArray(body, 'subjects') as any,
      artifacts: body.artifacts === undefined ? [] : objectArray(body, 'artifacts') as any,
      producedAt: nullableStringField(body, 'producedAt'), observedAt: nullableStringField(body, 'observedAt') ?? undefined });
    res.status(201).json(record);
  }));
  router.get('/:projectId/evidence/:evidenceId', route('evidence:read', (req, res, context) =>
    res.json(context.evidence.get(context, param(req, 'evidenceId')))));
  router.get('/:projectId/evidence/:evidenceId/versions', route('evidence:read', (req, res, context) =>
    res.json(context.evidence.versions(context, param(req, 'evidenceId'), Number(req.query.offset ?? 0), Number(req.query.limit ?? 50)))));
  router.post('/:projectId/evidence/:evidenceId/attestation', route('evidence:verify', (req, res, context) => {
    const body = bodyObject(req.body);
    res.json(context.evidence.attest(context, param(req, 'evidenceId'), {
      expectedVersion: intField(body, 'expectedVersion'), contentHash: stringField(body, 'contentHash'),
      goalId: stringField(body, 'goalId'), goalVersion: intField(body, 'goalVersion'),
      basis: stringField(body, 'basis'), confirm: body.confirm === true
    }));
  }));

  router.post('/:projectId/evidence/:evidenceId/verification', route('evidence:verify', (req, res, context) => {
    const body = bodyObject(req.body);
    res.json(context.evidence.verify(context, param(req, 'evidenceId'), intField(body, 'expectedVersion'),
      stringField(body, 'status') as any, stringField(body, 'method'), stringField(body, 'result'), stringField(body, 'observedAt')));
  }));

  router.get('/:projectId/goals/:goalId/versions/:goalVersionNo/acceptance/snapshot', route('acceptance:read', (req, res, context) =>
    res.json(context.acceptance.snapshot(context, param(req, 'goalId'), positivePathVersion(req, 'goalVersionNo')))));
  router.post('/:projectId/goals/:goalId/versions/:goalVersionNo/acceptance/snapshot', route('acceptance:evaluate', (req, res, context) =>
    res.status(201).json(context.acceptance.ensureSnapshot(context, param(req, 'goalId'), positivePathVersion(req, 'goalVersionNo')))));
  router.get('/:projectId/goals/:goalId/versions/:goalVersionNo/acceptance/evaluations', route('acceptance:read', (req, res, context) => {
    const page = pageQuery(req);
    res.json(context.acceptance.evaluations(context, param(req, 'goalId'), positivePathVersion(req, 'goalVersionNo'), page.offset, page.limit));
  }));
  router.post('/:projectId/goals/:goalId/versions/:goalVersionNo/acceptance/evaluations', route('acceptance:evaluate', (req, res, context) => {
    const body = bodyObject(req.body);
    const input: AcceptanceEvaluationInput = { goalId: param(req, 'goalId'), goalVersionNo: positivePathVersion(req, 'goalVersionNo'),
      criteriaSnapshotId: stringField(body, 'criteriaSnapshotId'), idempotencyKey: stringField(body, 'idempotencyKey'),
      method: stringField(body, 'method'), summary: stringField(body, 'summary'), evaluatedAt: stringField(body, 'evaluatedAt'),
      results: objectArray(body, 'results').map(item => ({ criterionId: stringField(item, 'criterionId'),
        outcome: stringField(item, 'outcome') as any, rationale: stringField(item, 'rationale'),
        evidence: objectArray(item, 'evidence').map(reference => ({ evidenceId: stringField(reference, 'evidenceId'),
          versionNo: intField(reference, 'versionNo') })) })) };
    res.status(201).json(context.acceptance.evaluate(context, input));
  }));
  router.post('/:projectId/goals/:goalId/versions/:goalVersionNo/acceptance/applicability/revocations', route('acceptance:decide', (req, res, context) => {
    const body = bodyObject(req.body);
    res.status(201).json(context.acceptance.revokeApplicability(context, param(req, 'goalId'),
      positivePathVersion(req, 'goalVersionNo'), stringField(body, 'evaluationId'), stringField(body, 'criterionId'), stringField(body, 'reason')));
  }));
  router.get('/:projectId/goals/:goalId/versions/:goalVersionNo/acceptance/evaluations/:evaluationId', route('acceptance:read', (req, res, context) =>
    res.json(context.acceptance.evaluation(context, param(req, 'goalId'), positivePathVersion(req, 'goalVersionNo'), param(req, 'evaluationId')))));
  router.get('/:projectId/goals/:goalId/versions/:goalVersionNo/acceptance', route('acceptance:read', (req, res, context) =>
    res.json(context.acceptance.currentDecision(context, param(req, 'goalId'), positivePathVersion(req, 'goalVersionNo')))));
  router.get('/:projectId/goals/:goalId/versions/:goalVersionNo/acceptance/records', route('acceptance:read', (req, res, context) => {
    const page = pageQuery(req);
    res.json(context.acceptance.decisions(context, param(req, 'goalId'), positivePathVersion(req, 'goalVersionNo'), page.offset, page.limit));
  }));
  router.post('/:projectId/goals/:goalId/versions/:goalVersionNo/acceptance/records', route('acceptance:decide', (req, res, context) => {
    const body = bodyObject(req.body);
    const input: AcceptanceDecisionInput = { goalId: param(req, 'goalId'), goalVersionNo: positivePathVersion(req, 'goalVersionNo'),
      evaluationId: stringField(body, 'evaluationId'), idempotencyKey: stringField(body, 'idempotencyKey'),
      expectedDecisionVersion: Number.isSafeInteger(body.expectedDecisionVersion) && (body.expectedDecisionVersion as number) >= 0
        ? body.expectedDecisionVersion as number : -1,
      outcome: stringField(body, 'outcome') as any, reason: stringField(body, 'reason'), decidedAt: stringField(body, 'decidedAt') };
    res.status(201).json(context.acceptance.decide(context, input));
  }));
  router.post('/:projectId/goal-dependencies', route('goal:write', (req, res, context) => {
    const body = bodyObject(req.body);
    const graph = context.dependencies.add(context, { predecessorGoalId: body.predecessorGoalId as string,
      successorGoalId: body.successorGoalId as string, type: body.type as any,
      condition: body.condition === undefined ? undefined : jsonField(body, 'condition') as any,
      expectedGraphVersion: intField(body, 'expectedGraphVersion') });
    res.status(201).json(graph);
  }));
  router.delete('/:projectId/goal-dependencies/:dependencyId', route('goal:write', (req, res, context) => {
    const body = bodyObject(req.body);
    res.json(context.dependencies.remove(context, param(req, 'dependencyId'), intField(body, 'expectedGraphVersion')));
  }));
  router.get('/:projectId/goals/:goalId/children', route('goal:read', (req, res, context) => res.json({ goals: context.tree.children(context, param(req, 'goalId')) })));
  router.get('/:projectId/goals/:goalId/ancestors', route('goal:read', (req, res, context) => res.json({ goals: context.tree.ancestors(context, param(req, 'goalId')) })));
  router.get('/:projectId/goals/:goalId/leaves', route('goal:read', (req, res, context) => res.json({ goals: context.tree.leaves(context, param(req, 'goalId')) })));
  router.post('/:projectId/goals/:goalId/move', route('goal:write', (req, res, context) => {
    const body = bodyObject(req.body);
    res.json(context.tree.move(context, param(req, 'goalId'), { expectedVersion: intField(body, 'expectedVersion'),
      parentGoalId: nullableStringField(body, 'parentGoalId', true),
      sourceGoalIds: body.sourceGoalIds as string[], sourceExpectedVersions: body.sourceExpectedVersions as Record<string, number>,
      targetGoalIds: body.targetGoalIds as string[], targetExpectedVersions: body.targetExpectedVersions as Record<string, number> }));
  }));
  router.get('/:projectId/goal-tree', route('goal:read', (req, res, context) => {
    const depth = req.query.depth === undefined ? undefined : Number(req.query.depth);
    res.json({ tree: context.tree.tree(context, typeof req.query.rootGoalId === 'string' ? req.query.rootGoalId : undefined, depth) });
  }));
  router.get('/:projectId/goal-tree/progress', route('goal:read', (req, res, context) => {
    const depth = req.query.depth === undefined ? undefined : Number(req.query.depth);
    res.json({ tree: context.tree.progress(context, typeof req.query.rootGoalId === 'string' ? req.query.rootGoalId : undefined, depth) });
  }));
  router.put('/:projectId/goal-tree/order', route('goal:write', (req, res, context) => {
    const body = bodyObject(req.body);
    res.json({ goals: context.tree.reorder(context, nullableStringField(body, 'parentGoalId', true),
      body.orderedGoalIds as string[], body.expectedVersions as Record<string, number>) });
  }));

  router.get('/:projectId/requirements', route('requirement:read', (_req, res, context) => res.json({ requirements: context.requirements.list(context) })));
  router.post('/:projectId/requirements', route('requirement:write', (req, res, context) => {
    const body = bodyObject(req.body);
    res.status(201).json(context.requirements.create(context, { sourceSystem: stringField(body, 'sourceSystem'),
      externalId: stringField(body, 'externalId'), metadata: jsonField(body, 'metadata') as any }));
  }));
  router.get('/:projectId/requirements/:requirementId', route('requirement:read', (req, res, context) => res.json(context.requirements.get(context, param(req, 'requirementId')))));
  router.patch('/:projectId/requirements/:requirementId', route('requirement:write', (req, res, context) => {
    const body = bodyObject(req.body);
    res.json(context.requirements.updateMetadata(context, param(req, 'requirementId'), intField(body, 'expectedVersion'), jsonField(body, 'metadata') as any));
  }));
  router.get('/:projectId/requirements/:requirementId/snapshots', route('requirement:read', (req, res, context) => res.json({ snapshots: context.requirements.snapshots(context, param(req, 'requirementId')) })));
  router.get('/:projectId/requirements/:requirementId/acceptance', route('requirement:read', (req, res, context) => res.json({ acceptance: context.requirements.acceptance(context, param(req, 'requirementId')) })));
  router.post('/:projectId/requirements/:requirementId/observe', route('requirement:write', async (req, res, context) => res.json(await context.requirements.observe(context, param(req, 'requirementId')))));
  router.get('/:projectId/goals/:goalId/requirements', route('requirement:read', (req, res, context) => res.json({ links: context.requirements.links(context, param(req, 'goalId')) })));
  router.put('/:projectId/goals/:goalId/requirements/:requirementId', route('requirement:write', (req, res, context) => {
    const relation = stringField(bodyObject(req.body), 'relation') as any;
    context.requirements.link(context, param(req, 'goalId'), param(req, 'requirementId'), relation);
    res.status(201).json({ linked: true });
  }));
  router.delete('/:projectId/goals/:goalId/requirements/:requirementId', route('requirement:write', (req, res, context) => {
    const relation = typeof req.query.relation === 'string' ? req.query.relation as any : 'supports';
    res.json({ unlinked: context.requirements.unlink(context, param(req, 'goalId'), param(req, 'requirementId'), relation) });
  }));

  return router;
}
