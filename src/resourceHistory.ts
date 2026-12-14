// Resource history for the diagnostics page (original Diagnostics resource
// history): a short ring buffer of host samples taken while the page is open.
export interface ResourceSample {
  at: number;
  cpuPercent: number | null;
  memoryUsedBytes: number | null;
  memoryTotalBytes: number | null;
  diskFreeBytes: number | null;
  diskTotalBytes: number | null;
}

export const RESOURCE_HISTORY_LIMIT = 30;

/** Pure: append a sample and keep the newest ones (limit defaults to 30). */
export function pushResourceSample(
  samples: readonly ResourceSample[],
  sample: ResourceSample,
  limit = RESOURCE_HISTORY_LIMIT,
): ResourceSample[] {
  const cap = Math.max(1, Math.floor(limit));
  const next = [...samples, sample];
  return next.length > cap ? next.slice(next.length - cap) : next;
}

/** Percent used of a total, rounded, or null when unknown. */
export function usedPercentOf(used: number | null, total: number | null): number | null {
  if (used === null || total === null || total <= 0) return null;
  return Math.min(100, Math.max(0, Math.round((used / total) * 100)));
}

/** A sample from a machine-load snapshot, with unreadable fields null. */
export function sampleFromLoad(
  snapshot: {
    cpuUtilization: number | null;
    totalMemoryBytes: number;
    availableMemoryBytes: number;
    diskFreeBytes: number | null;
    diskTotalBytes: number | null;
  } | null,
  now = Date.now(),
): ResourceSample {
  if (!snapshot) {
    return {
      at: now,
      cpuPercent: null,
      memoryUsedBytes: null,
      memoryTotalBytes: null,
      diskFreeBytes: null,
      diskTotalBytes: null,
    };
  }
  return {
    at: now,
    cpuPercent:
      snapshot.cpuUtilization !== null
        ? Math.max(0, Math.min(100, Math.round(snapshot.cpuUtilization * 100)))
        : null,
    memoryUsedBytes: Math.max(0, snapshot.totalMemoryBytes - snapshot.availableMemoryBytes),
    memoryTotalBytes: snapshot.totalMemoryBytes,
    diskFreeBytes: snapshot.diskFreeBytes,
    diskTotalBytes: snapshot.diskTotalBytes,
  };
}
