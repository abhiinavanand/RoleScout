/** Keeps an asynchronous search submission bound to the URL that started it. */
export class SearchSubmissionGuard {
  private nextId = 0;
  private active: { id: number; criteria: string; controller: AbortController } | null = null;

  start(criteria: string): { id: number; signal: AbortSignal } {
    this.cancel();
    const controller = new AbortController();
    const id = ++this.nextId;
    this.active = { id, criteria, controller };
    return { id, signal: controller.signal };
  }

  navigate(pathname: string, search: string): boolean {
    if (this.active && (pathname !== "/jobs" || search.replace(/^\?/, "") !== this.active.criteria)) {
      this.cancel();
      return true;
    }
    return false;
  }

  complete(id: number, pathname: string, search: string): boolean {
    if (!this.active || this.active.id !== id || pathname !== "/jobs" || search.replace(/^\?/, "") !== this.active.criteria) return false;
    this.active = null;
    return true;
  }

  cancel(): void {
    this.active?.controller.abort();
    this.active = null;
  }
}
