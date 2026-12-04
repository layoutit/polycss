import type { Polygon } from "../types";
import type {
  SeamOverlapDiagnostics as OverlapDiagnostics,
  SeamOverlapOptions as OverlapOptions,
} from "./seamRepairTypes";
import {
  DEFAULT_TRUE_GAP_OVERLAP_PX,
  MAX_NEAR_SEAM_GAP_PX,
  resolveSeamOverlapOptions,
  seamOverlapEnabled,
} from "./seamRepair/geometry";
import {
  buildSeamEdgeAmounts,
  emptyDiagnostics,
} from "./seamRepair/nearSeam";

export type * from "./seamRepairTypes";

export const DEFAULT_SEAM_OVERLAP_OPTIONS = {
  overlapPx: DEFAULT_TRUE_GAP_OVERLAP_PX,
  maxGapPx: MAX_NEAR_SEAM_GAP_PX,
  capacityScale: 1,
} as const satisfies OverlapOptions;

export function seamOverlapDiagnostics(
  polygons: Polygon[],
  options?: number | OverlapOptions,
): OverlapDiagnostics {
  const resolved = resolveSeamOverlapOptions(options);
  if (!seamOverlapEnabled(resolved, options) || polygons.length === 0) return emptyDiagnostics();
  return buildSeamEdgeAmounts(polygons, resolved, false).diagnostics;
}

export function seamOverlapSafetyDiagnostics(
  polygons: Polygon[],
  options?: number | OverlapOptions,
): OverlapDiagnostics {
  const resolved = resolveSeamOverlapOptions(options);
  if (!seamOverlapEnabled(resolved, options) || polygons.length === 0) return emptyDiagnostics();
  return buildSeamEdgeAmounts(polygons, resolved, true).diagnostics;
}
