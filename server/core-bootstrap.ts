import { join, resolve } from 'node:path';
import { CoreDatabase, ProjectRepository } from './core-database.js';
import { PlanningRepository } from './planning-repository.js';
import { EvidenceRegistryRepository } from './evidence-registry.js';
import { AcceptanceEngineRepository } from './acceptance-engine.js';
import { HumanInterventionRepository } from './human-interventions.js';
import { ExecutionRunRepository } from './execution-runs.js';
import type { PlanningApiDependencies } from './planning-api.js';
import { CoreProjectRegistry, importLegacyProjectRegistry } from './core-project-registry.js';
import { LocalProjectBootstrap } from './local-bootstrap.js';
import { LocalIdentityAdapter, LocalIdentityCredentialRepository, type LocalCredentialVault, type LocalHumanIdentityProvider } from './local-identity.js';
import { ProjectMembershipRepository } from './project-memberships.js';

export interface CoreBootstrap {
  database: CoreDatabase;
  projectRegistry: CoreProjectRegistry;
  planningApi: PlanningApiDependencies;
  localBootstrap: LocalProjectBootstrap;
  close(): void;
}
/** Build the production Core graph without inventing an authenticated identity. */
export function createCoreBootstrap(options: { databasePath?: string; legacyProjectsPath?: string; humanIdentity?: LocalHumanIdentityProvider; credentialVault?: LocalCredentialVault } = {}): CoreBootstrap {
  const dataDirectory = resolve(process.env.AECC_DATA_DIR ?? '.data');
  const databasePath = options.databasePath ?? process.env.AECC_CORE_DATABASE_PATH ?? join(dataDirectory, 'core.sqlite');
  const database = new CoreDatabase(databasePath);
  try {
    importLegacyProjectRegistry(database, options.legacyProjectsPath ?? join(dataDirectory, 'projects.json'));
    const projectRegistry = new CoreProjectRegistry(database);
    const memberships = new ProjectMembershipRepository(database);
    const identity = options.humanIdentity && options.credentialVault
      ? new LocalIdentityAdapter(new LocalIdentityCredentialRepository(database), options.humanIdentity, options.credentialVault) : null;
    const localBootstrap = new LocalProjectBootstrap(database, projectRegistry, identity);
    const projects = new ProjectRepository(database);
    const planningApi: PlanningApiDependencies = {
      projects,
      planning: new PlanningRepository(database),
      evidence: new EvidenceRegistryRepository(database),
      acceptance: new AcceptanceEngineRepository(database),
      interventions: new HumanInterventionRepository(database),
      executionRuns: new ExecutionRunRepository(database),
      memberships,
      identity: identity ? localBootstrap : {
        resolvePrincipal: () => null,
        authorize: () => false
      }
    };
    return { database, projectRegistry, planningApi, localBootstrap, close: () => database.close() };
  } catch (error) {
    database.close();
    throw error;
  }
}
