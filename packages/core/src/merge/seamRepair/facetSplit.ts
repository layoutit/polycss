import { rotateVec3 as rotateCssVec3 } from "../../math/rotation";
import type { Polygon } from "../../types";
import type { SeamFacetSplitCandidateReason as SplitReason } from "../seamRepairTypes";
import {
  buildEdgeRecords,
  buildPolygonMetas,
  compatibleRepairMaterials,
  dot,
  EPS,
  pointKey,
} from "./geometry";
import type { Edge, Meta, Overlap, Split } from "./geometry";
import {
  isRefinableSeamQuad,
  quadShapeRisk,
  splitQuadIntoTriangles,
} from "./quadSplit";

type Cand = {
  key: string;
  e: [string, string];
  o: Edge[];
  r: Edge[];
  len: number;
  rank: number;
  proj: number;
  s: number;
  nr: number;
  sr: number;
  vr: number;
  comp: number;
  sel: boolean;
  why: SplitReason;
  cost: number;
};

export type FollowUp = { endpoints: ReadonlySet<string> };

type SplitMode = "primary" | "follow-up";

type Dist = {
  q1: number;
  median: number;
  q3: number;
  p70: number;
  p80: number;
  p88: number;
  p95: number;
  p97: number;
  max: number;
};

function numericDistribution(values: number[]) {
  if (values.length === 0) {
    return {
      q1: Infinity,
      median: Infinity,
      q3: Infinity,
      p70: Infinity,
      p80: Infinity,
      p88: Infinity,
      p95: Infinity,
      p97: Infinity,
      max: Infinity,
    };
  }
  const sorted = [...values].sort((a, b) => a - b);
  const at = (ratio: number) => sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * ratio))] ?? 0;
  return {
    q1: at(0.25),
    median: at(0.5),
    q3: at(0.75),
    p70: at(0.7),
    p80: at(0.8),
    p88: at(0.88),
    p95: at(0.95),
    p97: at(0.97),
    max: sorted[sorted.length - 1] ?? 0,
  };
}

function unionFindRoot(parents: number[], index: number): number {
  const parent = parents[index];
  if (parent === index) return index;
  const root = unionFindRoot(parents, parent);
  parents[index] = root;
  return root;
}

export function splitPlanFollowUpContext(candidates: Cand[]) {
  const endpoints = new Set<string>();
  const components = new Set<number>();
  for (const candidate of candidates) {
    if (!candidate.sel) continue;
    components.add(candidate.comp);
  }
  for (const candidate of candidates) {
    if (!components.has(candidate.comp)) continue;
    for (const endpoint of candidate.e) endpoints.add(endpoint);
  }
  return { endpoints };
}

function splitCandidateTouchesFollowUp(
  candidate: Cand,
  context: FollowUp | undefined,
) {
  if (!context) return true;
  return candidate.e.some((endpoint) => context.endpoints.has(endpoint));
}

function buildSeamFacetSplitCandidates(
  polygons: Polygon[],
  metas: Meta[],
  edgeOwners: ReadonlyMap<string, Edge[]>,
  splitOptions: Split,
) {
  const candidates: Cand[] = [];
  for (const [key, owners] of edgeOwners) {
    if (owners.length !== 2) continue;
    const [a, b] = owners;
    if (!compatibleRepairMaterials(a, b)) continue;
    const refinable = owners.filter((record) => isRefinableSeamQuad(polygons[record.polygon]));
    if (refinable.length === 0) continue;
    const firstRefinable = refinable[0];

    const normalRisk = 1 - Math.min(1, Math.abs(dot(a.normal, b.normal)));
    const seamLength = Math.max(a.length, b.length);
    if (normalRisk < 0.01 && seamLength < 64) continue;

    const shapeRisk = Math.max(...refinable.map((record) => quadShapeRisk(metas[record.polygon])));
    const bothSidesRefinable = refinable.length === 2 ? 1.18 : 1;
    const seamRisk = Math.max(0.08, normalRisk);
    const projected = splitOptions.viewAware
      ? splitCandidateViewMetrics(a, b, splitOptions.rotX, splitOptions.rotY)
      : { proj: seamLength, vr: 1 };
    const rankLength = splitOptions.viewAware ? Math.max(projected.proj, seamLength * 0.12) : seamLength;
    const viewWeight = splitOptions.viewAware ? 0.18 + projected.vr * 1.82 : 1;
    candidates.push({
      key,
      e: [pointKey(firstRefinable.a), pointKey(firstRefinable.b)],
      o: owners,
      r: refinable,
      len: seamLength,
      rank: rankLength,
      proj: projected.proj,
      s: rankLength * (0.58 + seamRisk * 2.8) * shapeRisk * bothSidesRefinable * viewWeight,
      nr: normalRisk,
      sr: shapeRisk,
      vr: projected.vr,
      comp: -1,
      sel: false,
      why: "below-threshold",
      cost: refinable.length,
    });
  }

  const parents = Array.from({ length: candidates.length }, (_, index) => index);
  const byEndpoint = new Map<string, number>();
  for (let index = 0; index < candidates.length; index += 1) {
    for (const endpoint of candidates[index].e) {
      const previous = byEndpoint.get(endpoint);
      if (previous === undefined) {
        byEndpoint.set(endpoint, index);
      } else {
        const rootA = unionFindRoot(parents, previous);
        const rootB = unionFindRoot(parents, index);
        if (rootA !== rootB) parents[rootB] = rootA;
      }
    }
  }

  const componentIds = new Map<number, number>();
  for (let index = 0; index < candidates.length; index += 1) {
    const root = unionFindRoot(parents, index);
    let component = componentIds.get(root);
    if (component === undefined) {
      component = componentIds.size;
      componentIds.set(root, component);
    }
    candidates[index].comp = component;
  }

  return candidates;
}

function splitCandidateViewMetrics(
  a: Edge,
  b: Edge,
  rotX: number,
  rotY: number,
) {
  const p0 = rotateCssVec3(a.a, rotX, 0, rotY);
  const p1 = rotateCssVec3(a.b, rotX, 0, rotY);
  const projectedLength = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
  const depthA = rotateCssVec3(a.normal, rotX, 0, rotY)[2];
  const depthB = rotateCssVec3(b.normal, rotX, 0, rotY)[2];
  const frontness = Math.max(0, depthA, depthB);
  const silhouette = Math.min(1, Math.abs(depthA - depthB));
  return {
    proj: projectedLength,
    vr: Math.max(0.04, Math.min(1, frontness * 0.85 + silhouette * 0.45)),
  };
}

function strongestCandidatesByComponent(
  candidates: Cand[],
) {
  const strongest = new Map<number, Cand>();
  for (const candidate of candidates) {
    const current = strongest.get(candidate.comp);
    if (!current || candidate.s > current.s || (candidate.s === current.s && candidate.len > current.len)) {
      strongest.set(candidate.comp, candidate);
    }
  }
  return new Set(strongest.values());
}

function splitCandidateBudgetPriority(candidate: Cand) {
  const coplanar = Math.max(0, 1 - Math.min(1, candidate.nr));
  const coplanarWeight = 0.35 + coplanar * coplanar * coplanar * 3.65;
  const oneSidedWeight = candidate.r.length === 1 ? 1.08 : 1;
  return (candidate.rank * coplanarWeight * oneSidedWeight) / Math.sqrt(Math.max(1, candidate.r.length));
}

function splitCandidateLikelyCrackPriority(candidate: Cand) {
  const coplanar = Math.max(0, 1 - Math.min(1, candidate.nr));
  const visibleWeight = 0.35 + Math.min(1, candidate.vr) * 1.65;
  const shapeWeight = 0.7 + Math.min(2.6, candidate.sr) * 0.3;
  const oneSidedWeight = candidate.r.length === 1 ? 1.1 : 1;
  const visiblePriority = (
    candidate.rank *
    (0.6 + coplanar * coplanar * 1.4) *
    visibleWeight *
    shapeWeight *
    oneSidedWeight
  ) / Math.sqrt(Math.max(1, candidate.r.length));
  return Math.max(visiblePriority, splitCandidateBudgetPriority(candidate) * 0.75);
}

function uniqueSplitPolygonCost(candidates: Cand[]) {
  const polygons = new Set<number>();
  for (const candidate of candidates) {
    for (const record of candidate.r) polygons.add(record.polygon);
  }
  return polygons.size;
}

function splitCandidateLikelyCrack(candidate: Cand, lengthStats: Dist) {
  return candidate.nr <= 0.25 &&
    candidate.rank >= lengthStats.median * 1.08 &&
    candidate.proj >= 24;
}

function splitCandidateGlobalSeed(
  candidate: Cand,
  strongScore: number,
  strongLength: number,
) {
  return candidate.s >= strongScore || candidate.rank >= strongLength;
}

function seamFacetSplitBudgetPlan(
  candidates: Cand[],
  mode: SplitMode,
  maxBudget: number,
  scoreStats: Dist,
  lengthStats: Dist,
  strongScore: number,
  strongLength: number,
) {
  const budgetLimit = Math.max(0, Math.floor(maxBudget));
  if (budgetLimit <= 0 || candidates.length === 0 || mode === "follow-up") {
    return { budgetLimit, componentBudgets: null };
  }

  const byComponent = new Map<number, Cand[]>();
  for (const candidate of candidates) {
    const group = byComponent.get(candidate.comp);
    if (group) group.push(candidate);
    else byComponent.set(candidate.comp, [candidate]);
  }

  const componentBudgets = new Map<number, number>();
  const scoreSpread = Math.max(EPS, scoreStats.q3 - scoreStats.q1);
  const fallbackSeedScore = Math.min(scoreStats.max, Math.max(scoreStats.p95, scoreStats.q3 + scoreSpread));
  let total = 0;
  for (const [component, group] of byComponent) {
    const primary = group.filter((candidate) =>
      splitCandidateGlobalSeed(candidate, strongScore, strongLength) ||
      candidate.s >= fallbackSeedScore
    );
    if (primary.length === 0) continue;

    const likely = group.filter((candidate) => splitCandidateLikelyCrack(candidate, lengthStats));
    const primaryCost = uniqueSplitPolygonCost(primary);
    const likelyCost = uniqueSplitPolygonCost(likely);
    const followUpAllowance = Math.ceil(Math.sqrt(Math.max(0, likelyCost - primaryCost)) * 3);
    const componentBudget = Math.min(
      uniqueSplitPolygonCost(group),
      primaryCost + followUpAllowance,
    );
    if (componentBudget <= 0) continue;
    componentBudgets.set(component, componentBudget);
    total += componentBudget;
  }

  if (componentBudgets.size === 0) return { budgetLimit: 0, componentBudgets };
  return {
    budgetLimit: Math.min(budgetLimit, total),
    componentBudgets,
  };
}

function selectSeamFacetSplitCandidates(
  candidates: Cand[],
  mode: SplitMode,
  budget: number,
) {
  const selected = new Map<number, Set<number>>();
  if (candidates.length === 0 || budget <= 0) return { selected, budgetLimit: 0 };

  const scoreStats = numericDistribution(candidates.map((candidate) => candidate.s));
  const lengthStats = numericDistribution(candidates.map((candidate) => candidate.rank));
  const scoreSpread = Math.max(EPS, scoreStats.q3 - scoreStats.q1);
  const strongScore = Math.min(scoreStats.max, Math.max(scoreStats.p95, scoreStats.q3 + scoreSpread * 0.85));
  const anchorScore = Math.min(scoreStats.max, Math.max(scoreStats.p80, scoreStats.q3 + scoreSpread * 0.15));
  const sharedPolygonScore = Math.min(scoreStats.max, Math.max(scoreStats.p70, scoreStats.q3));
  const strongLength = Math.max(lengthStats.p97, lengthStats.median * 1.8);
  const anchorLength = Math.max(lengthStats.p88, lengthStats.median * 1.35);
  const budgetPlan = seamFacetSplitBudgetPlan(
    candidates,
    mode,
    budget,
    scoreStats,
    lengthStats,
    strongScore,
    strongLength,
  );
  let remainingBudget = budgetPlan.budgetLimit;
  if (remainingBudget <= 0) return { selected, budgetLimit: 0 };

  const anchors = strongestCandidatesByComponent(candidates);
  const alreadySplit = new Set<number>();
  const selectedEndpoints = new Set<string>();
  const selectedComponents = new Set<number>();
  const componentSpend = new Map<number, number>();
  const localReserve = mode === "primary"
    ? Math.min(Math.max(0, budgetPlan.budgetLimit - 1), Math.max(2, Math.floor(budgetPlan.budgetLimit * 0.28)))
    : 0;

  const sorted = [...candidates].sort((a, b) =>
    splitCandidateBudgetPriority(b) - splitCandidateBudgetPriority(a) ||
    (b.s / Math.max(1, b.r.length)) - (a.s / Math.max(1, a.r.length)) ||
    b.len - a.len
  );
  const likelyCrackSorted = [...candidates].sort((a, b) =>
    splitCandidateLikelyCrackPriority(b) - splitCandidateLikelyCrackPriority(a) ||
    splitCandidateBudgetPriority(b) - splitCandidateBudgetPriority(a) ||
    b.len - a.len
  );

  const selectCandidate = (candidate: Cand, reason: SplitReason) => {
    candidate.sel = true;
    candidate.why = reason;
    selectedComponents.add(candidate.comp);
    for (const endpoint of candidate.e) selectedEndpoints.add(endpoint);
    for (const record of candidate.r) {
      alreadySplit.add(record.polygon);
      const edges = selected.get(record.polygon);
      if (edges) edges.add(record.edge);
      else selected.set(record.polygon, new Set([record.edge]));
    }
  };

  const withinComponentBudget = (candidate: Cand, marginalCost: number) => {
    const componentBudgets = budgetPlan.componentBudgets;
    if (marginalCost <= 0 || !componentBudgets) return true;
    const componentBudget = componentBudgets.get(candidate.comp) ?? 0;
    return (componentSpend.get(candidate.comp) ?? 0) + marginalCost <= componentBudget;
  };

  const recordComponentSpend = (candidate: Cand, marginalCost: number) => {
    if (marginalCost <= 0 || !budgetPlan.componentBudgets) return;
    componentSpend.set(candidate.comp, (componentSpend.get(candidate.comp) ?? 0) + marginalCost);
  };

  for (const candidate of likelyCrackSorted) {
    const marginalCost = candidate.r.reduce(
      (total, record) => total + (alreadySplit.has(record.polygon) ? 0 : 1),
      0,
    );
    candidate.cost = marginalCost;
    if (marginalCost > remainingBudget) continue;
    if (!withinComponentBudget(candidate, marginalCost)) continue;
    if (marginalCost > 0 && remainingBudget - marginalCost < localReserve) continue;
    const isLikelyCrack = splitCandidateLikelyCrack(candidate, lengthStats);
    if (!isLikelyCrack) continue;
    selectCandidate(candidate, "global-outlier");
    recordComponentSpend(candidate, marginalCost);
    remainingBudget -= marginalCost;
    if (remainingBudget <= 0) return { selected, budgetLimit: budgetPlan.budgetLimit };
  }

  for (const candidate of sorted) {
    if (candidate.sel) continue;
    const marginalCost = candidate.r.reduce(
      (total, record) => total + (alreadySplit.has(record.polygon) ? 0 : 1),
      0,
    );
    candidate.cost = marginalCost;
    if (marginalCost > remainingBudget) continue;
    if (!withinComponentBudget(candidate, marginalCost)) continue;
    if (marginalCost > 0 && remainingBudget - marginalCost < localReserve) continue;

    const twoSided = candidate.r.length === 2;
    const isAnchor = anchors.has(candidate) && (
      mode === "primary" ||
      (mode === "follow-up" && candidate.s >= anchorScore * 1.08 && candidate.rank >= anchorLength)
    ) && (
      twoSided
        ? candidate.s >= anchorScore || candidate.rank >= anchorLength
        : candidate.s >= anchorScore * 1.18 || candidate.rank >= anchorLength * 1.12
    );
    const isGlobalOutlier = twoSided
      ? candidate.s >= strongScore || candidate.rank >= strongLength
      : candidate.s >= strongScore * 1.35 || candidate.rank >= strongLength * 1.2;
    const isSharedPolygonFollowUp = marginalCost === 0 && (
      twoSided
        ? candidate.s >= sharedPolygonScore || candidate.rank >= anchorLength
        : candidate.s >= sharedPolygonScore * 1.25 || candidate.rank >= anchorLength * 1.12
    );
    if (!isAnchor && !isGlobalOutlier && !isSharedPolygonFollowUp) continue;

    selectCandidate(candidate, isAnchor
      ? "component-anchor"
      : isGlobalOutlier
        ? "global-outlier"
        : "shared-polygon");
    recordComponentSpend(candidate, marginalCost);
    remainingBudget -= marginalCost;
    if (remainingBudget <= 0) return { selected, budgetLimit: budgetPlan.budgetLimit };
  }

  for (const candidate of sorted) {
    if (candidate.sel) continue;
    const marginalCost = candidate.r.reduce(
      (total, record) => total + (alreadySplit.has(record.polygon) ? 0 : 1),
      0,
    );
    candidate.cost = marginalCost;
    if (marginalCost > 1 || marginalCost > remainingBudget) continue;
    if (!withinComponentBudget(candidate, marginalCost)) continue;
    const touchesSelectedPolygon = candidate.r.some((record) => alreadySplit.has(record.polygon));
    const touchesSelectedEndpoint = candidate.e.some((endpoint) => selectedEndpoints.has(endpoint));
    const isOneSidedTail = mode === "primary" &&
      candidate.r.length === 1 &&
      marginalCost === 1 &&
      (selectedComponents.has(candidate.comp) || touchesSelectedEndpoint || touchesSelectedPolygon) &&
      candidate.rank >= anchorLength * 1.05 &&
      candidate.nr >= 0.16 &&
      candidate.vr <= 0.32;
    if (isOneSidedTail) {
      selectCandidate(candidate, "local-follow-up");
      recordComponentSpend(candidate, marginalCost);
      remainingBudget -= marginalCost;
      if (remainingBudget <= 0) return { selected, budgetLimit: budgetPlan.budgetLimit };
      continue;
    }
    if (candidate.r.length !== 2) continue;
    const isProjectedNeighbor = touchesSelectedPolygon &&
      marginalCost === 1 &&
      candidate.proj >= anchorLength * 1.45 &&
      candidate.vr <= 0.18;
    if (!touchesSelectedEndpoint && !isProjectedNeighbor) continue;
    const isLocalFollowUp = (
      candidate.s >= sharedPolygonScore * 0.42 ||
      candidate.rank >= anchorLength * 0.62
    ) && candidate.s <= sharedPolygonScore * 1.1 && candidate.proj >= 24;
    if (isLocalFollowUp) {
      selectCandidate(candidate, "local-follow-up");
      recordComponentSpend(candidate, marginalCost);
      remainingBudget -= marginalCost;
      if (remainingBudget <= 0) return { selected, budgetLimit: budgetPlan.budgetLimit };
    }
  }

  return { selected, budgetLimit: budgetPlan.budgetLimit };
}

export function seamFacetSplitPlan(
  polygons: Polygon[],
  seamOptions: Overlap,
  splitOptions: Split,
  budget: number,
  followUpContext?: FollowUp,
) {
  const metas = buildPolygonMetas(polygons);
  const records = buildEdgeRecords(polygons, metas, seamOptions.capacityScale);
  const edgeOwners = new Map<string, Edge[]>();
  for (const record of records) {
    const owners = edgeOwners.get(record.key);
    if (owners) owners.push(record);
    else edgeOwners.set(record.key, [record]);
  }

  const candidates = buildSeamFacetSplitCandidates(polygons, metas, edgeOwners, splitOptions)
    .filter((candidate) => splitCandidateTouchesFollowUp(candidate, followUpContext));
  const selection = selectSeamFacetSplitCandidates(candidates, followUpContext ? "follow-up" : "primary", budget);
  return { selected: selection.selected, candidates, budgetLimit: selection.budgetLimit };
}

export function applySeamFacetSplitSelection(
  polygons: Polygon[],
  selected: ReadonlyMap<number, ReadonlySet<number>>,
) {
  const out: Polygon[] = [];
  for (let i = 0; i < polygons.length; i += 1) {
    const polygon = polygons[i];
    const edges = selected.get(i);
    if (edges && isRefinableSeamQuad(polygon)) out.push(...splitQuadIntoTriangles(polygon, edges));
    else out.push(polygon);
  }
  return out;
}

export function seamFacetSplitPublicCandidate(candidate: Cand) {
  const [a, b] = candidate.o;
  const first = a ?? b;
  const second = b ?? a;
  return {
    key: candidate.key,
    aPolygon: first?.polygon ?? -1,
    aEdge: first?.edge ?? -1,
    bPolygon: second?.polygon ?? -1,
    bEdge: second?.edge ?? -1,
    color: first?.color ?? second?.color,
    materialKey: first?.materialKey ?? second?.materialKey ?? "",
    lengthPx: candidate.len,
    projectedLengthPx: candidate.proj,
    score: candidate.s,
    normalRisk: candidate.nr,
    shapeRisk: candidate.sr,
    viewRisk: candidate.vr,
    component: candidate.comp,
    marginalCost: candidate.cost,
    selected: candidate.sel,
    reason: candidate.why,
  };
}
