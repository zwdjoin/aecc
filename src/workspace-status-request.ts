export interface WorkspaceStatusRequestToken {
  projectId: string;
  generation: number;
}

export class WorkspaceStatusRequestFence {
  private generation = 0;
  private selectedProjectId: string | undefined;

  selectProject(projectId: string | undefined): void {
    if (projectId === this.selectedProjectId) return;
    this.selectedProjectId = projectId;
    this.generation++;
  }

  begin(projectId: string): WorkspaceStatusRequestToken {
    if (projectId !== this.selectedProjectId) this.selectProject(projectId);
    return { projectId, generation: ++this.generation };
  }

  isCurrent(token: WorkspaceStatusRequestToken): boolean {
    return token.projectId === this.selectedProjectId && token.generation === this.generation;
  }
}

export interface WorkspaceStatusRequestHandlers<T> {
  success(value: T): void;
  failure(error: unknown): void;
  complete(): void;
}

export async function runLatestWorkspaceStatusRequest<T>(
  fence: WorkspaceStatusRequestFence,
  projectId: string,
  request: () => Promise<T>,
  handlers: WorkspaceStatusRequestHandlers<T>,
): Promise<boolean> {
  const token = fence.begin(projectId);
  try {
    const result = await request();
    if (!fence.isCurrent(token)) return false;
    handlers.success(result);
    return true;
  } catch (error) {
    if (fence.isCurrent(token)) handlers.failure(error);
    return false;
  } finally {
    if (fence.isCurrent(token)) handlers.complete();
  }
}
