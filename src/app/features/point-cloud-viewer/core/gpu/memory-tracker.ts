/**
 * GPU memory budget tracking.
 */

export class MemoryTracker {
  /** Total allocated GPU bytes. */
  allocatedBytes = 0;

  /** Budget in bytes. */
  budgetBytes: number;

  constructor(budgetMb: number) {
    this.budgetBytes = budgetMb * 1024 * 1024;
  }

  /** Record an allocation. */
  add(bytes: number): void {
    this.allocatedBytes += bytes;
  }

  /** Record a deallocation. */
  remove(bytes: number): void {
    this.allocatedBytes -= bytes;
    if (this.allocatedBytes < 0) {
      this.allocatedBytes = 0;
    }
  }

  /** Whether current usage exceeds the budget. */
  get isOverBudget(): boolean {
    return this.allocatedBytes > this.budgetBytes;
  }

  /** Current usage in megabytes. */
  get usageMb(): number {
    return this.allocatedBytes / (1024 * 1024);
  }

  /** Budget in megabytes. */
  get budgetMb(): number {
    return this.budgetBytes / (1024 * 1024);
  }

  /** Ratio of usage to budget (0 to >1). */
  get usageRatio(): number {
    return this.budgetBytes > 0 ? this.allocatedBytes / this.budgetBytes : 0;
  }
}
