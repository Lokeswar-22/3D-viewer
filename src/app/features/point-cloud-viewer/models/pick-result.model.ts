/**
 * Pick result type for Angular consumption.
 */

export interface PickResult {
  readonly hit: boolean;
  readonly position?: readonly [number, number, number];
  readonly color?: readonly [number, number, number];
  readonly intensity?: number;
  readonly classification?: number;
  readonly nodeKey?: string;
  readonly pointIndex?: number;
  readonly distance?: number;
}
