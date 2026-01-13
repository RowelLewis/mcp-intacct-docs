export interface MetricsSnapshot {
  totalRequests: number;
  totalErrors: number;
  toolCalls: Record<string, number>;
  startupMs?: number;
}

export class Metrics {
  private totalRequests = 0;
  private totalErrors = 0;
  private toolCalls: Record<string, number> = {};
  private startupMs?: number;

  recordStartup(durationMs: number): void {
    this.startupMs = durationMs;
  }

  recordToolCall(tool: string): void {
    this.totalRequests += 1;
    this.toolCalls[tool] = (this.toolCalls[tool] || 0) + 1;
  }

  recordError(): void {
    this.totalErrors += 1;
  }

  snapshot(): MetricsSnapshot {
    return {
      totalRequests: this.totalRequests,
      totalErrors: this.totalErrors,
      toolCalls: { ...this.toolCalls },
      startupMs: this.startupMs,
    };
  }
}