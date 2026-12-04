import type { Polygon } from "../types";
import type {
  SeamFacetSplitOptions as SplitOptions,
  SeamFacetSplitReport as SplitReport,
  SeamOverlapCandidate as OverlapCandidate,
  SeamOverlapDiagnostics as OverlapDiagnostics,
  SeamOverlapOptions as OverlapOptions,
} from "./seamRepairTypes";
import {
  DEFAULT_SEAM_SPLIT_BUDGET,
  DEFAULT_TRUE_GAP_OVERLAP_PX,
  MAX_NEAR_SEAM_GAP_PX,
  resolveSeamFacetSplitOptions,
  resolveSeamOverlapOptions,
  seamOverlapEnabled,
} from "./seamRepair/geometry";
import {
  buildSeamEdgeAmounts,
  emptyDiagnostics,
  patchPolygon,
} from "./seamRepair/nearSeam";
import {
  applySeamFacetSplitSelection,
  seamFacetSplitPlan,
  seamFacetSplitPublicCandidate,
  splitPlanFollowUpContext,
} from "./seamRepair/facetSplit";
import type { FollowUp } from "./seamRepair/facetSplit";

export type * from "./seamRepairTypes";

export const DEFAULT_SEAM_OVERLAP_OPTIONS = {
  overlapPx: DEFAULT_TRUE_GAP_OVERLAP_PX,
  maxGapPx: MAX_NEAR_SEAM_GAP_PX,
  capacityScale: 1,
} as const satisfies OverlapOptions;

export const DEFAULT_SEAM_FACET_SPLIT_OPTIONS = {
  budget: DEFAULT_SEAM_SPLIT_BUDGET,
} as const satisfies SplitOptions;

export function seamFacetSplitPolygons(
  polygons: Polygon[],
  seamOptions?: number | OverlapOptions,
  splitOptions?: SplitOptions,
) {
  const resolved = resolveSeamOverlapOptions(seamOptions);
  const split = resolveSeamFacetSplitOptions(splitOptions);
  if (!seamOverlapEnabled(resolved, seamOptions) || polygons.length === 0) return polygons;
  let current = polygons;
  let followUpContext: FollowUp | undefined;
  let remainingBudget = split.budget;
  for (let pass = 0; pass < split.passes; pass += 1) {
    const plan = seamFacetSplitPlan(current, resolved, split, remainingBudget, followUpContext);
    if (pass === 0) remainingBudget = Math.min(remainingBudget, plan.budgetLimit);
    if (plan.selected.size === 0) break;
    const next = applySeamFacetSplitSelection(current, plan.selected);
    if (next.length === current.length) break;
    remainingBudget -= plan.selected.size;
    if (remainingBudget <= 0) {
      current = next;
      break;
    }
    followUpContext = splitPlanFollowUpContext(plan.candidates);
    current = next;
  }
  return current;
}

export function seamFacetSplitReport(
  polygons: Polygon[],
  seamOptions?: number | OverlapOptions,
  splitOptions?: SplitOptions,
): SplitReport {
  const resolved = resolveSeamOverlapOptions(seamOptions);
  const split = resolveSeamFacetSplitOptions(splitOptions);
  if (!seamOverlapEnabled(resolved, seamOptions) || polygons.length === 0) {
    return { candidates: [], selectedPolygons: 0, selectedEdges: 0, addedPolygons: 0 };
  }

  const plan = seamFacetSplitPlan(polygons, resolved, split, split.budget);
  let selectedEdges = 0;
  for (const edges of plan.selected.values()) selectedEdges += edges.size;
  return {
    candidates: plan.candidates.map(seamFacetSplitPublicCandidate),
    selectedPolygons: plan.selected.size,
    selectedEdges,
    addedPolygons: plan.selected.size,
  };
}

export function seamOverlapPolygons(
  polygons: Polygon[],
  options?: number | OverlapOptions,
) {
  const resolved = resolveSeamOverlapOptions(options);
  if (!seamOverlapEnabled(resolved, options) || polygons.length === 0) return polygons;
  const { edgeRepairs } = buildSeamEdgeAmounts(polygons, resolved);
  if (!edgeRepairs.some((edges) => edges.size > 0)) return polygons;
  return polygons.map((polygon, index) => patchPolygon(polygon, edgeRepairs[index], resolved.capacityScale));
}

export function repairMeshSeams(
  polygons: Polygon[],
  seamOptions: number | OverlapOptions = DEFAULT_SEAM_OVERLAP_OPTIONS,
  splitOptions: SplitOptions = DEFAULT_SEAM_FACET_SPLIT_OPTIONS,
) {
  if (polygons.length === 0) return polygons;
  const split = seamFacetSplitPolygons(polygons, seamOptions, splitOptions);
  return seamOverlapPolygons(split, seamOptions);
}

export function seamOverlapDiagnostics(
  polygons: Polygon[],
  options?: number | OverlapOptions,
): OverlapDiagnostics {
  const resolved = resolveSeamOverlapOptions(options);
  if (!seamOverlapEnabled(resolved, options) || polygons.length === 0) return emptyDiagnostics();
  return buildSeamEdgeAmounts(polygons, resolved).diagnostics;
}

export function seamOverlapSafetyDiagnostics(
  polygons: Polygon[],
  options?: number | OverlapOptions,
): OverlapDiagnostics {
  const resolved = resolveSeamOverlapOptions(options);
  if (!seamOverlapEnabled(resolved, options) || polygons.length === 0) return emptyDiagnostics();
  return buildSeamEdgeAmounts(polygons, resolved, false, true).diagnostics;
}

export function seamOverlapReport(
  polygons: Polygon[],
  options?: number | OverlapOptions,
): { diagnostics: OverlapDiagnostics; candidates: OverlapCandidate[] } {
  const resolved = resolveSeamOverlapOptions(options);
  if (!seamOverlapEnabled(resolved, options) || polygons.length === 0) {
    return { diagnostics: emptyDiagnostics(), candidates: [] };
  }
  const result = buildSeamEdgeAmounts(polygons, resolved, true);
  return {
    diagnostics: result.diagnostics,
    candidates: result.candidates ?? [],
  };
}
