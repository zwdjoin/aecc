# AECC MVP-1 Evidence Center UI

## Scope

The project Evidence Center is a read-only view over the existing project-scoped
Evidence Registry API. It displays versioned Evidence claims and Artifact
references, including source, subject, verification, and observation metadata.
It does not create, verify, or observe records.

## API and trust boundary

The UI calls `GET /api/v1/projects/:projectId/evidence` and
`GET /api/v1/projects/:projectId/artifacts` with server-side project scope and
pagination. It validates every returned project ID before rendering. The
service remains responsible for resolving the trusted principal and
`evidence:read` permission; the UI does not provide identity or project
authorization claims.

Write operations stay absent while the production identity adapter is
unavailable. An Evidence status of `verified` means an explicit verification
record exists. It does not mean a Goal has been accepted or that Acceptance
Criteria are satisfied. Artifact locators and claimed digests remain metadata;
the UI does not fetch arbitrary paths or URLs.

## Interaction and failure behavior

- Evidence supports server-side source-kind and verification-status filters.
  Artifact lists are paginated; the Evidence-only source filter is disabled on
  the Artifact view because its API does not accept that query parameter.
- Search applies only to currently loaded pages and is labelled accordingly.
- Loading, failed, empty, and paginated states remain distinct.
- A monotonically increasing request generation drops stale list responses when
  project, record type, or filter changes.
- Details show the currently returned immutable Evidence version and append-only
  Artifact observations without implying acceptance.

## Acceptance evidence for this UI slice

- Project isolation: mismatched project IDs from either list are rejected.
- Evidence details preserve the service-provided version, verification
  provenance, typed subjects, sources, and Artifact references.
- Artifact details show registered locator metadata and recent observation
  history. Partial pages show the displayed and total counts; no untrusted
  locator is fetched.
- Empty, permission failure, pagination, and out-of-order refresh behavior are
  exercised in browser tests.

## Engineering dependency boundary

The Evidence Registry API is already integrated in main. This UI slice depends
on that product contract and includes the Evidence Registry API tests in its
full `npm run check`; it does not wait on historical MAEF test records for the
completed backend task. Those historical records remain unchanged and their
revalidation remains a separate engineering task.
