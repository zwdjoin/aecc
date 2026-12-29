import { join, resolve } from 'node:path';
import { CoreDatabase, ProjectRepository } from './core-database.js';
import { PlanningRepository } from './planning-repository.js';
import { EvidenceRegistryRepository } from './evidence-registry.js';
import { AcceptanceEngineRepository } from './acceptance-engine.js';
import { HumanInterventionRepository } from './human-interventions.js';
import { ExecutionRunRepository } from './execution-runs.js';
import type { PlanningApiDependencies } from './planning-api.js';
import { CoreProjectRegistry, importLegacyProjectRegistry } from './core-project-registry.js';

export interface CoreBootstrap {
  database: CoreDatabase;
  projectRegistry: CoreProjectRegistry;
  planningApi: PlanningApiDependencies;
  close(): void;
}
/** Build the production Core graph without inventing an authenticated identity. */
export function createCoreBootstrap(options: { databasePath?: string; legacyProjectsPath?: string } = {}): CoreBootstrap {
  const dataDirectory = resolve(process.env.AECC_DATA_DIR ?? '.data');
  const databasePath = options.databasePath ?? process.env.AECC_CORE_DATABASE_PATH ?? join(dataDirectory, 'core.sqlite');
  const database = new CoreDatabase(databasePath);
  try {
    importLegacyProjectRegistry(database, options.legacyProjectsPath ?? join(dataDirectory, 'projects.json'));
    const projectRegistry = new CoreProjectRegistry(database);
    const projects = new ProjectRepository(database);
    const planningApi: PlanningApiDependencies = {
      projects,
      planning: new PlanningRepository(database),
      evidence: new EvidenceRegistryRepository(database),
      acceptance: new AcceptanceEngineRepository(database),
      interventions: new HumanInterventionRepository(database),
      executionRuns: new ExecutionRunRepository(database),
      identity: {
        resolvePrincipal: () => null,
        authorize: () => false
      }
    };
    return { database, projectRegistry, planningApi, close: () => database.close() };
  } catch (error) {
    database.close();
    throw error;
  }
}
