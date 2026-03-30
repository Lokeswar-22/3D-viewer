/**
 * Point budget enforcement.
 *
 * Trims nodes with the lowest screen-space error until the total point
 * count is within the budget.
 */

import { createVisibleSet, type VisibleSet } from '../scene/visible-set';

/**
 * Enforce a point budget by removing the least-important nodes.
 * Nodes are sorted by lodMetric ascending, and the lowest are removed
 * until totalPoints <= budget.
 *
 * Always keeps at least 1 node (the root).
 */
export function enforcePointBudget(
  visibleSet: VisibleSet,
  budget: number,
): VisibleSet {
  if (visibleSet.totalPoints <= budget || visibleSet.nodes.length <= 1) {
    return visibleSet;
  }

  // Sort ascending by lodMetric (least important first)
  const sorted = [...visibleSet.nodes].sort((a, b) => a.lodMetric - b.lodMetric);

  let total = visibleSet.totalPoints;

  // Remove from the front (lowest priority) until under budget
  let removeCount = 0;
  while (
    total > budget &&
    removeCount < sorted.length - 1 // always keep at least 1
  ) {
    total -= sorted[removeCount].hierarchyInfo.pointCount;
    removeCount++;
  }

  const remaining = sorted.slice(removeCount);
  return createVisibleSet(remaining, visibleSet.frameNumber);
}
