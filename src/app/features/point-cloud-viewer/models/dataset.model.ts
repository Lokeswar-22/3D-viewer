/**
 * Dataset metadata types.
 */

export interface DatasetInfo {
  readonly name: string;
  readonly totalPoints: number;
  readonly boundingBox: {
    min: [number, number, number];
    max: [number, number, number];
  };
  readonly attributes: readonly string[];
  readonly hierarchyDepth: number;
}
