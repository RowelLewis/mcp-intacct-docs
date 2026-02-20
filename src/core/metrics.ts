export interface LatencyStats {
  p50: number;
  p95: number;
  p99: number;
}

export interface MetricsSnapshot {
  totalRequests: number;
  totalErrors: number;
  toolCalls: Record<string, number>;
  startupMs?: number;
  toolLatencies: Record<string, LatencyStats>;
  cacheHits: number;
  cacheMisses: number;
}

export class Metrics {
  private totalRequests = 0;
  private totalErrors = 0;
  private toolCalls: Record<string, number> = {};
  private startupMs?: number;
  private toolLatencies: Record<string, number[]> = {};
  private cacheHitsCount = 0;
  private cacheMissesCount = 0;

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

  recordToolLatency(tool: string, durationMs: number): void {
    if (!this.toolLatencies[tool]) this.toolLatencies[tool] = [];
    this.toolLatencies[tool].push(durationMs);
    // Keep only last 1000 entries per tool to bound memory
    if (this.toolLatencies[tool].length > 1000) {
      this.toolLatencies[tool] = this.toolLatencies[tool].slice(-1000);
    }
  }

  recordCacheHit(): void {
    this.cacheHitsCount++;
  }

  recordCacheMiss(): void {
    this.cacheMissesCount++;
  }

  snapshot(): MetricsSnapshot {
    return {
      totalRequests: this.totalRequests,
      totalErrors: this.totalErrors,
      toolCalls: { ...this.toolCalls },
      startupMs: this.startupMs,
      toolLatencies: this.computeLatencyStats(),
      cacheHits: this.cacheHitsCount,
      cacheMisses: this.cacheMissesCount,
    };
  }

  private computeLatencyStats(): Record<string, LatencyStats> {
    const stats: Record<string, LatencyStats> = {};
    for (const [tool, latencies] of Object.entries(this.toolLatencies)) {
      const sorted = [...latencies].sort((a, b) => a - b);
      stats[tool] = {
        p50: sorted[Math.floor(sorted.length * 0.5)] ?? 0,
        p95: sorted[Math.floor(sorted.length * 0.95)] ?? 0,
        p99: sorted[Math.floor(sorted.length * 0.99)] ?? 0,
      };
    }
    return stats;
  }
}
