import type { AppAuthorizationIdentity } from './app.js';

/** Explicit test-only identity. Production startup never imports this adapter. */
export function allowTestAuthorization(): AppAuthorizationIdentity {
  const principal = Object.freeze({ id: 'test-human', kind: 'human_user' as const, issuer: 'aecc-test-adapter' });
  return {
    resolvePrincipal: () => principal,
    authorize: () => true,
    authorizeMany: (_principal, _projectId, permissions) => permissions,
    authorizeProjects: (_principal, projectIds, _permissions) => projectIds,
    authorizeSystem: () => true
  };
}
