import type { Polygon } from "../../types";
import type { SeamOverlapDiagnostics } from "../seamRepair";
import { polygonRenderCost } from "./geometry";
import {
  collectTopologyEdgeStats,
  seamDiagnosticsWorse,
  TOPOLOGY_GAP_TOLERANCE,
  topologyGapDiagnosticsWorse,
  topologySelfDiagnostics,
  trySeamOverlapSafetyDiagnostics,
} from "./topology";
import type {
  BestSafetyDiagnostics,
  MeshCandidateSubmission,
  TopologyEdgeStats,
  TopologyGapDiagnostics,
} from "./types";

const AGGRESSIVE_LOSSY_MIN_RENDER_COST_GAIN = 4;
const AGGRESSIVE_LOSSY_MIN_SOURCE_GAIN_RATIO = 0.003;

export class MeshCandidateAcceptor {
  private best: Polygon[];
  private bestCost: number;
  private bestDiagnostics: BestSafetyDiagnostics;
  private readonly requiredMaxPolygonCount?: number;

  constructor(baseline: Polygon[], requiredMaxPolygonCount?: number) {
    this.best = baseline;
    this.bestCost = polygonRenderCost(baseline);
    this.bestDiagnostics = { polygons: baseline };
    this.requiredMaxPolygonCount = requiredMaxPolygonCount;
  }

  get polygons(): Polygon[] {
    return this.best;
  }

  get cost(): number {
    return this.bestCost;
  }

  accept(candidate: MeshCandidateSubmission): boolean {
    if (candidate.mode === "cost") {
      return this.acceptCostCandidate(candidate.polygons, candidate.cost);
    }
    if (candidate.mode === "dom") {
      return this.acceptDomCandidate(candidate.polygons, candidate.cost, candidate.maxPolygonCount);
    }
    return this.acceptSeamSafeCandidate(
      candidate.polygons,
      candidate.sourcePolygonCount ?? candidate.polygons.length,
      candidate.cost,
      candidate.maxPolygonCount,
    );
  }

  private acceptCostCandidate(
    candidate: Polygon[],
    cost = polygonRenderCost(candidate),
  ): boolean {
    if (cost >= this.bestCost) return false;
    this.commit(candidate, cost);
    return true;
  }

  private acceptDomCandidate(
    candidate: Polygon[],
    cost = polygonRenderCost(candidate),
    maxPolygonCount?: number,
  ): boolean {
    if (candidate.length >= this.best.length) return false;
    if (!this.withinMaxPolygonCount(candidate, maxPolygonCount)) return false;
    this.commit(candidate, cost);
    return true;
  }

  private acceptSeamSafeCandidate(
    candidate: Polygon[],
    sourcePolygonCount: number,
    cost?: number,
    maxPolygonCount?: number,
  ): boolean {
    if (candidate.length >= this.best.length) return false;
    if (!this.withinMaxPolygonCount(candidate, maxPolygonCount)) return false;
    const minGain = aggressiveLossyMinRenderCostGain(sourcePolygonCount);
    if (this.bestCost - candidate.length < minGain) return false;
    const candidateCost = cost ?? polygonRenderCost(candidate);
    const gain = this.bestCost - candidateCost;
    if (gain <= 0) return false;
    if (gain < minGain) return false;
    const candidateSeam = trySeamOverlapSafetyDiagnostics(candidate);
    if (!candidateSeam) return false;
    const baselineSeam = this.bestSeamDiagnostics();
    if (!baselineSeam) return false;
    if (seamDiagnosticsWorse(candidateSeam, baselineSeam)) return false;
    if (topologyGapDiagnosticsWorse(
      this.bestTopologyEdges(),
      this.bestTopologySelfDiagnostics(),
      candidate,
    )) return false;
    this.commit(candidate, candidateCost, candidateSeam);
    return true;
  }

  private withinMaxPolygonCount(candidate: Polygon[], maxPolygonCount?: number): boolean {
    const limit = maxPolygonCount ?? this.requiredMaxPolygonCount;
    return limit === undefined || candidate.length <= limit;
  }

  private commit(candidate: Polygon[], cost: number, seam?: SeamOverlapDiagnostics): void {
    this.best = candidate;
    this.bestCost = cost;
    this.bestDiagnostics = { polygons: candidate, seam };
  }

  private resetBestDiagnostics(seam?: SeamOverlapDiagnostics): void {
    this.bestDiagnostics = { polygons: this.best, seam };
  }

  private bestSeamDiagnostics(): SeamOverlapDiagnostics | null {
    if (this.bestDiagnostics.polygons !== this.best) this.resetBestDiagnostics();
    if (!this.bestDiagnostics.seam) {
      const seam = trySeamOverlapSafetyDiagnostics(this.best);
      if (!seam) return null;
      this.bestDiagnostics.seam = seam;
    }
    return this.bestDiagnostics.seam;
  }

  private bestTopologyEdges(): TopologyEdgeStats {
    if (this.bestDiagnostics.polygons !== this.best) this.resetBestDiagnostics();
    if (!this.bestDiagnostics.topologyEdges) {
      this.bestDiagnostics.topologyEdges = collectTopologyEdgeStats(this.best);
    }
    return this.bestDiagnostics.topologyEdges;
  }

  private bestTopologySelfDiagnostics(): TopologyGapDiagnostics {
    if (this.bestDiagnostics.polygons !== this.best) this.resetBestDiagnostics();
    if (!this.bestDiagnostics.topologySelf) {
      this.bestDiagnostics.topologySelf = topologySelfDiagnostics(this.bestTopologyEdges(), TOPOLOGY_GAP_TOLERANCE);
    }
    return this.bestDiagnostics.topologySelf;
  }
}

function aggressiveLossyMinRenderCostGain(sourcePolygonCount: number): number {
  return Math.max(
    AGGRESSIVE_LOSSY_MIN_RENDER_COST_GAIN,
    sourcePolygonCount * AGGRESSIVE_LOSSY_MIN_SOURCE_GAIN_RATIO,
  );
}
