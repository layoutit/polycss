import type { MeshResolution, Polygon } from "../types";
import type { CoverPlanarPolygonsOptions } from "./coverPlanarPolygons";
import { MeshCandidateAcceptor } from "./optimize/acceptor";
import { polygonRenderCost } from "./optimize/geometry";
import {
  applyRectCoverCandidate,
  automaticLargeLossyRectCoverCandidate,
  automaticLossyRectCoverOptions,
  automaticWideLossyVariantCandidate,
  DEFAULT_RECT_COVER_OPTIONS,
  hasSourceVertexKeys,
  preprocessModelPolygons,
  resolveStaticSimplificationPlan,
  shouldTryStaticSimplification,
  simplifyTriangleMeshCandidate,
  staticSimplificationEarlyStopTarget,
} from "./optimize/preprocess";
import type {
  LossyApproximateOptions,
  MeshCandidateAcceptanceMode,
  MeshCandidateSubmission,
  MeshOptimizationPlan,
  MeshOptimizationStep,
  OptimizeMeshPolygonsOptions,
  OptimizeMeshPolygonsRunOptions,
  OptimizeMeshPolygonsRunResult,
  OptimizeParseMeshPolygonsOptions,
  OptimizeStaticSimplificationOptions,
  PreprocessCache,
  StaticSimplificationPlan,
} from "./optimize/types";

export type {
  OptimizeMeshPolygonsOptions,
  OptimizeParseMeshPolygonsOptions,
  OptimizeStaticSimplificationOptions,
};

interface MeshCandidateEngineConfig {
  acceptor?: MeshCandidateAcceptor;
  costCandidateMode?: Extract<MeshCandidateAcceptanceMode, "cost" | "dom">;
  seamCandidateMode?: Extract<MeshCandidateAcceptanceMode, "dom" | "seamSafe">;
  offerBaseline?: boolean;
}

const DEFAULT_LOSSY_APPROXIMATE_OPTIONS: Required<LossyApproximateOptions> = {
  maxAngleDeg: 15,
  maxPlaneDisplacement: 0.35,
  maxBoundaryDisplacement: 0.04,
  isolatedPairs: true,
};

const AGGRESSIVE_LOSSY_APPROXIMATE_VARIANTS: ReadonlyArray<Required<LossyApproximateOptions>> = [
  {
    ...DEFAULT_LOSSY_APPROXIMATE_OPTIONS,
    maxAngleDeg: 30,
  },
  {
    ...DEFAULT_LOSSY_APPROXIMATE_OPTIONS,
    maxAngleDeg: 45,
  },
  {
    ...DEFAULT_LOSSY_APPROXIMATE_OPTIONS,
    maxAngleDeg: 60,
    maxBoundaryDisplacement: 0.06,
  },
];

const AUTOMATIC_APPROXIMATE_RECT_COVER_MIN_SOURCE_POLYGONS = 500;
const AUTOMATIC_APPROXIMATE_RECT_COVER_MAX_SOURCE_POLYGONS = 2200;
const LARGE_BASELINE_AGGRESSIVE_SKIP_MIN_POLYGONS = 4000;
const LARGE_BASELINE_AGGRESSIVE_SKIP_MAX_BEST_POLYGONS = 3000;
const SIMPLIFIED_CANDIDATE_AGGRESSIVE_MAX_POLYGONS = 4500;
const SIMPLIFIED_CANDIDATE_CHAINED_AGGRESSIVE_MIN_POLYGONS = 2400;
const SIMPLIFIED_CANDIDATE_REUSE_CULL_MAX_POLYGONS = 4200;
const REUSED_SNAPPED_CULL_ALWAYS_MAX_BASELINE_POLYGONS = 1800;
const REUSED_SNAPPED_CULL_EXTENDED_MAX_BASELINE_POLYGONS = 5000;
const REUSED_SNAPPED_CULL_EXTENDED_MIN_BASELINE_SOURCE_RATIO = 0.28;
const SOURCE_FIRST_MIN_BASELINE_POLYGONS = 2000;
const SOURCE_FIRST_MAX_RELAXED_RAW_DROP = 16;
const VISIBLE_FIRST_MIN_SOURCE_POLYGONS = 4000;
const VISIBLE_FIRST_MIN_CULLED_POLYGONS = 900;
const VISIBLE_FIRST_MAX_RELAXED_RAW_DROP = 16;
const VISIBLE_FIRST_MIN_CULL_TO_RELAXED_DROP_RATIO = 1.5;

const AUTOMATIC_APPROXIMATE_RECT_COVER_OPTIONS: CoverPlanarPolygonsOptions = {
  ...DEFAULT_RECT_COVER_OPTIONS,
  maxCandidateAxes: 2,
};

const FULL_OPTIMIZATION_PLAN: MeshOptimizationPlan = {
  steps: [
    { kind: "baselineCandidates" },
    { kind: "initialLossyCandidates" },
    { kind: "finalLossyCandidates" },
  ],
};

export function optimizeMeshPolygons(
  polygons: Polygon[],
  options: OptimizeMeshPolygonsOptions = {},
): Polygon[] {
  return optimizeMeshPolygonsInternal(polygons, options).polygons;
}

export function optimizeParseMeshPolygons(
  polygons: Polygon[],
  options: OptimizeParseMeshPolygonsOptions = {},
): Polygon[] {
  const optimizeOptions: OptimizeMeshPolygonsOptions = {
    meshResolution: options.meshResolution,
    stopAtPolygonCount: options.stopAtPolygonCount,
    rectCover: options.rectCover,
  };
  const graph = new MeshOptimizationArtifactGraph();
  const runOptions: OptimizeMeshPolygonsRunOptions = {
    captureVisiblePolygons: true,
    skipInteriorCull: options.skipInteriorCull === true,
  };
  return graph.workspaceFor(polygons, runOptions)
    .createRun(optimizeOptions, runOptions)
    .optimizeParse({
      staticSimplification: options.staticSimplification,
      useCandidateFirst: options.useCandidateFirst === true,
    })
    .polygons;
}

function optimizeMeshPolygonsInternal(
  polygons: Polygon[],
  options: OptimizeMeshPolygonsOptions = {},
  runOptions: OptimizeMeshPolygonsRunOptions = {},
): OptimizeMeshPolygonsRunResult {
  const graph = new MeshOptimizationArtifactGraph();
  return graph.workspaceFor(polygons, runOptions)
    .createRun(options, runOptions)
    .optimize();
}

class MeshOptimizationArtifactGraph {
  private readonly workspaces = new Map<string, WeakMap<Polygon[], MeshOptimizationWorkspace>>();

  workspaceFor(source: Polygon[], runOptions: OptimizeMeshPolygonsRunOptions): MeshOptimizationWorkspace {
    const key = workspaceCacheKey(runOptions);
    let workspacesBySource = this.workspaces.get(key);
    if (!workspacesBySource) {
      workspacesBySource = new WeakMap();
      this.workspaces.set(key, workspacesBySource);
    }
    let workspace = workspacesBySource.get(source);
    if (!workspace) {
      workspace = new MeshOptimizationWorkspace(source, runOptions, this);
      workspacesBySource.set(source, workspace);
    }
    return workspace;
  }
}

function workspaceCacheKey(runOptions: OptimizeMeshPolygonsRunOptions): string {
  return [
    runOptions.skipInteriorCull === true ? "skip-cull" : "cull",
    runOptions.simplifiedCandidate === true ? "simplified" : "source",
  ].join(":");
}

class MeshOptimizationWorkspace {
  private readonly source: Polygon[];
  private readonly preprocessCache: PreprocessCache;
  private readonly graph: MeshOptimizationArtifactGraph;

  constructor(
    source: Polygon[],
    runOptions: OptimizeMeshPolygonsRunOptions,
    graph: MeshOptimizationArtifactGraph,
  ) {
    this.source = source;
    this.graph = graph;
    this.preprocessCache = {
      skipInteriorCull: runOptions.skipInteriorCull === true,
    };
  }

  polygons(): Polygon[] {
    return this.source;
  }

  preprocess(normalizeGeometry: boolean | LossyApproximateOptions): Polygon[] {
    return preprocessModelPolygons(this.source, normalizeGeometry, this.preprocessCache);
  }

  configureSnappedCullReuse(baseline: Polygon[], runOptions: OptimizeMeshPolygonsRunOptions): void {
    const baselineSourceRatio = baseline.length / Math.max(1, this.source.length);
    this.preprocessCache.reuseSnappedInteriorCull = runOptions.simplifiedCandidate === true
      ? this.source.length <= SIMPLIFIED_CANDIDATE_REUSE_CULL_MAX_POLYGONS
      : baseline.length <= REUSED_SNAPPED_CULL_ALWAYS_MAX_BASELINE_POLYGONS ||
        (
          baseline.length <= REUSED_SNAPPED_CULL_EXTENDED_MAX_BASELINE_POLYGONS &&
          baselineSourceRatio >= REUSED_SNAPPED_CULL_EXTENDED_MIN_BASELINE_SOURCE_RATIO
        );
  }

  visiblePolygons(): Polygon[] {
    return this.preprocessCache.interior ?? this.preprocessCache.deduped ?? this.source;
  }

  createRun(
    options: OptimizeMeshPolygonsOptions,
    runOptions: OptimizeMeshPolygonsRunOptions,
  ): MeshCandidateEngine {
    return new MeshCandidateEngine(this, options, runOptions);
  }

  workspaceFor(source: Polygon[], runOptions: OptimizeMeshPolygonsRunOptions): MeshOptimizationWorkspace {
    return this.graph.workspaceFor(source, runOptions);
  }
}

class MeshCandidateEngine {
  private readonly workspace: MeshOptimizationWorkspace;
  private readonly source: Polygon[];
  private readonly options: OptimizeMeshPolygonsOptions;
  private readonly runOptions: OptimizeMeshPolygonsRunOptions;
  private readonly meshResolution: MeshResolution;
  private readonly stopAtPolygonCount?: number;
  private readonly requiredMaxPolygonCount?: number;
  private readonly baseline: Polygon[];
  private readonly visiblePolygons?: Polygon[];
  private readonly acceptor: MeshCandidateAcceptor;
  private readonly costCandidateMode: Extract<MeshCandidateAcceptanceMode, "cost" | "dom">;
  private readonly seamCandidateMode: Extract<MeshCandidateAcceptanceMode, "dom" | "seamSafe">;
  private readonly offerBaseline: boolean;
  private baselineCandidatesComplete = false;
  private initialLossyCandidatesComplete = false;
  private finalLossyCandidatesComplete = false;

  constructor(
    workspace: MeshOptimizationWorkspace,
    options: OptimizeMeshPolygonsOptions,
    runOptions: OptimizeMeshPolygonsRunOptions,
    config: MeshCandidateEngineConfig = {},
  ) {
    this.workspace = workspace;
    this.source = workspace.polygons();
    this.options = options;
    this.runOptions = runOptions;
    this.costCandidateMode = config.costCandidateMode ?? "cost";
    this.seamCandidateMode = config.seamCandidateMode ?? "seamSafe";
    this.offerBaseline = config.offerBaseline === true;
    this.meshResolution = options.meshResolution ?? "lossy";
    this.stopAtPolygonCount = Number.isFinite(options.stopAtPolygonCount)
      ? Math.max(0, Math.floor(options.stopAtPolygonCount!))
      : undefined;
    this.requiredMaxPolygonCount = Number.isFinite(runOptions.requiredMaxPolygonCount)
      ? Math.max(0, Math.floor(runOptions.requiredMaxPolygonCount!))
      : undefined;
    this.baseline = this.preprocess(false);
    this.workspace.configureSnappedCullReuse(this.baseline, runOptions);
    this.visiblePolygons = runOptions.captureVisiblePolygons
      ? this.workspace.visiblePolygons()
      : undefined;
    this.acceptor = config.acceptor ?? new MeshCandidateAcceptor(this.baseline, this.requiredMaxPolygonCount);
  }

  optimize(): OptimizeMeshPolygonsRunResult {
    return this.runPlan(FULL_OPTIMIZATION_PLAN);
  }

  optimizeParse(options: {
    staticSimplification?: OptimizeStaticSimplificationOptions | false;
    useCandidateFirst: boolean;
  }): OptimizeMeshPolygonsRunResult {
    const staticSimplification = options.staticSimplification === false
      ? null
      : options.staticSimplification ?? {};
    const steps: MeshOptimizationStep[] = [
      { kind: "baselineCandidates" },
      { kind: "initialLossyCandidates" },
    ];
    if (!options.useCandidateFirst) steps.push({ kind: "finalLossyCandidates" });
    if (staticSimplification) {
      steps.push({
        kind: "staticSimplificationCandidates",
        options: staticSimplification,
        stopOnAccept: options.useCandidateFirst,
      });
    }
    if (options.useCandidateFirst) steps.push({ kind: "finalLossyCandidates" });
    return this.runPlan({ steps });
  }

  private get best(): Polygon[] {
    return this.acceptor.polygons;
  }

  private get bestCost(): number {
    return this.acceptor.cost;
  }

  private runStaticSimplificationCandidates(options: OptimizeStaticSimplificationOptions = {}): boolean {
    if (this.meshResolution !== "lossy") return false;
    if (!shouldTryStaticSimplification(this.source, this.best)) return false;
    const rawRelaxed = simplifyTriangleMeshCandidate(this.source, options);
    if (!rawRelaxed) return false;

    for (const plan of this.staticSimplificationPlans(rawRelaxed)) {
      const simplified = resolveStaticSimplificationPlan(plan, options);
      if (!simplified) continue;
      if (this.generateStaticSimplificationCandidate(
        simplified,
        options,
        plan.skipInteriorCull,
      )) return true;
    }
    return false;
  }

  private staticSimplificationPlans(rawRelaxed: Polygon[]): StaticSimplificationPlan[] {
    const relaxedRawDrop = this.source.length - rawRelaxed.length;
    const plans: StaticSimplificationPlan[] = [];
    const visibleCullDrop = this.visiblePolygons && this.visiblePolygons !== this.source
      ? this.source.length - this.visiblePolygons.length
      : 0;

    if (
      this.visiblePolygons &&
      this.visiblePolygons !== this.source &&
      this.source.length >= VISIBLE_FIRST_MIN_SOURCE_POLYGONS &&
      visibleCullDrop >= VISIBLE_FIRST_MIN_CULLED_POLYGONS &&
      (
        relaxedRawDrop <= VISIBLE_FIRST_MAX_RELAXED_RAW_DROP ||
        visibleCullDrop >= relaxedRawDrop * VISIBLE_FIRST_MIN_CULL_TO_RELAXED_DROP_RATIO
      )
    ) {
      plans.push({
        source: this.visiblePolygons,
        skipInteriorCull: true,
      });
    }

    if (
      this.best.length >= SOURCE_FIRST_MIN_BASELINE_POLYGONS &&
      relaxedRawDrop <= SOURCE_FIRST_MAX_RELAXED_RAW_DROP &&
      hasSourceVertexKeys(this.source)
    ) {
      plans.push({
        source: this.source,
        vertexKeyMode: "source",
      });
    }

    plans.push({
      source: this.source,
      precomputed: rawRelaxed,
    });
    return plans;
  }

  private generateStaticSimplificationCandidate(
    candidate: Polygon[],
    options: OptimizeStaticSimplificationOptions,
    skipInteriorCull = false,
  ): boolean {
    const runOptions: OptimizeMeshPolygonsRunOptions = {
      requiredMaxPolygonCount: this.best.length - 1,
      skipExactRectCover: true,
      skipInteriorCull,
      simplifiedCandidate: true,
    };
    const workspace = this.workspace.workspaceFor(candidate, runOptions);
    const before = this.best;
    new MeshCandidateEngine(
      workspace,
      {
        meshResolution: "lossy",
        stopAtPolygonCount: staticSimplificationEarlyStopTarget(this.best.length, options),
      },
      runOptions,
      {
        acceptor: this.acceptor,
        costCandidateMode: "dom",
        seamCandidateMode: "dom",
        offerBaseline: true,
      },
    ).optimize();
    return this.best !== before;
  }

  private runPlan(plan: MeshOptimizationPlan): OptimizeMeshPolygonsRunResult {
    for (const step of plan.steps) {
      let stopAfterStep = false;
      if (step.kind === "baselineCandidates") {
        this.runBaselineCandidates();
      } else if (step.kind === "staticSimplificationCandidates") {
        stopAfterStep = this.runStaticSimplificationCandidates(step.options) && step.stopOnAccept;
      } else {
        if (!this.shouldRunLossyPipeline()) break;
        if (step.kind === "initialLossyCandidates") this.runInitialLossyPipeline();
        else this.runFinalLossyPipeline();
      }
      if (stopAfterStep || this.shouldStop()) break;
    }
    return this.result();
  }

  private runBaselineCandidates(): void {
    if (this.baselineCandidatesComplete) return;
    this.baselineCandidatesComplete = true;

    if (this.offerBaseline) {
      this.acceptCandidate(this.baseline);
      if (this.shouldStop()) return;
    }

    const initialRectCover = this.runOptions.skipExactRectCover === true
      ? false
      : this.meshResolution === "lossy" && this.options.rectCover === undefined
      ? automaticLossyRectCoverOptions(this.baseline)
      : this.options.rectCover;
    if (this.shouldStop()) return;

    const rectCovered = applyRectCoverCandidate(this.baseline, initialRectCover);
    if (rectCovered !== this.baseline) this.acceptCandidate(rectCovered);
    if (this.shouldStop()) return;

    if (
      this.meshResolution === "lossy" &&
      this.options.rectCover === undefined &&
      this.runOptions.skipExactRectCover !== true
    ) {
      const losslessRectCovered = applyRectCoverCandidate(this.baseline, undefined);
      if (losslessRectCovered !== this.baseline) this.acceptCandidate(losslessRectCovered);
    }
  }

  private shouldRunLossyPipeline(): boolean {
    return this.meshResolution === "lossy" &&
      !this.shouldStop() &&
      this.best.length > 1 &&
      this.bestCost > 1 + 1e-9;
  }

  private runInitialLossyPipeline(): void {
    if (this.initialLossyCandidatesComplete) return;
    this.initialLossyCandidatesComplete = true;

    const approximate = this.preprocess(DEFAULT_LOSSY_APPROXIMATE_OPTIONS);
    this.acceptCandidate(approximate);
    if (this.shouldStop()) return;

    if (
      this.options.rectCover === undefined &&
      this.source.length >= AUTOMATIC_APPROXIMATE_RECT_COVER_MIN_SOURCE_POLYGONS &&
      this.source.length <= AUTOMATIC_APPROXIMATE_RECT_COVER_MAX_SOURCE_POLYGONS
    ) {
      this.acceptCandidate(applyRectCoverCandidate(approximate, AUTOMATIC_APPROXIMATE_RECT_COVER_OPTIONS));
      if (this.shouldStop()) return;
    }

    if (this.options.rectCover !== undefined && this.options.rectCover !== false) {
      this.acceptCandidate(applyRectCoverCandidate(approximate, this.options.rectCover));
      if (this.shouldStop()) return;
    }
  }

  private runFinalLossyPipeline(): void {
    if (this.finalLossyCandidatesComplete) return;
    this.finalLossyCandidatesComplete = true;

    if (
      this.runOptions.simplifiedCandidate === true &&
      this.source.length > SIMPLIFIED_CANDIDATE_AGGRESSIVE_MAX_POLYGONS
    ) {
      return;
    }

    this.runAggressiveLossyVariants();
    if (this.shouldStop()) return;
    this.runLargeRectCoverCandidate();
  }

  private runAggressiveLossyVariants(): void {
    const skipLargeBaselineAggressive = (
      this.stopAtPolygonCount === undefined &&
      this.source.length >= LARGE_BASELINE_AGGRESSIVE_SKIP_MIN_POLYGONS &&
      this.best.length <= LARGE_BASELINE_AGGRESSIVE_SKIP_MAX_BEST_POLYGONS
    );
    let acceptedBaseAggressive = false;
    for (
      let variantIndex = skipLargeBaselineAggressive ? AGGRESSIVE_LOSSY_APPROXIMATE_VARIANTS.length : 0;
      variantIndex < AGGRESSIVE_LOSSY_APPROXIMATE_VARIANTS.length;
      variantIndex += 1
    ) {
      if (
        variantIndex === 1 &&
        !acceptedBaseAggressive
      ) continue;
      if (
        variantIndex === 1 &&
        this.runOptions.simplifiedCandidate === true &&
        this.source.length < SIMPLIFIED_CANDIDATE_CHAINED_AGGRESSIVE_MIN_POLYGONS
      ) continue;
      if (
        variantIndex === 2 &&
        !automaticWideLossyVariantCandidate(this.source)
      ) continue;
      const aggressive = this.preprocess(AGGRESSIVE_LOSSY_APPROXIMATE_VARIANTS[variantIndex]);
      let aggressiveCandidate = aggressive;
      if (
        this.options.rectCover === undefined &&
        this.source.length >= AUTOMATIC_APPROXIMATE_RECT_COVER_MIN_SOURCE_POLYGONS &&
        this.source.length <= AUTOMATIC_APPROXIMATE_RECT_COVER_MAX_SOURCE_POLYGONS
      ) {
        aggressiveCandidate = applyRectCoverCandidate(aggressive, AUTOMATIC_APPROXIMATE_RECT_COVER_OPTIONS);
      }
      if (this.options.rectCover !== undefined && this.options.rectCover !== false) {
        aggressiveCandidate = applyRectCoverCandidate(aggressive, this.options.rectCover);
      }
      const accepted = this.acceptSeamSafeCandidate(aggressiveCandidate, this.source.length);
      if (variantIndex === 0 && accepted) acceptedBaseAggressive = true;
      if (this.shouldStop()) return;
    }
  }

  private runLargeRectCoverCandidate(): void {
    if (this.options.rectCover !== undefined) return;
    const largeRectCovered = applyRectCoverCandidate(this.best, automaticLargeLossyRectCoverCandidate(this.best));
    if (largeRectCovered !== this.best) {
      this.acceptSeamSafeCandidate(largeRectCovered, this.best.length);
    }
  }

  private preprocess(normalizeGeometry: boolean | LossyApproximateOptions): Polygon[] {
    return this.workspace.preprocess(normalizeGeometry);
  }

  private result(): OptimizeMeshPolygonsRunResult {
    return { polygons: this.best, visiblePolygons: this.visiblePolygons };
  }

  private shouldStop(): boolean {
    return this.stopAtPolygonCount !== undefined &&
      this.best.length <= this.stopAtPolygonCount;
  }

  private acceptCandidate(candidate: Polygon[], cost = polygonRenderCost(candidate)): boolean {
    return this.emitCandidate({
      mode: this.costCandidateMode,
      polygons: candidate,
      cost,
    });
  }

  private acceptDomCandidate(candidate: Polygon[]): boolean {
    return this.emitCandidate({
      mode: "dom",
      polygons: candidate,
    });
  }

  private acceptSeamSafeCandidate(
    candidate: Polygon[],
    sourcePolygonCount: number,
    cost?: number,
  ): boolean {
    return this.emitCandidate({
      mode: this.seamCandidateMode,
      polygons: candidate,
      sourcePolygonCount,
      cost,
    });
  }

  private emitCandidate(candidate: MeshCandidateSubmission): boolean {
    return this.acceptor.accept({
      ...candidate,
      maxPolygonCount: candidate.maxPolygonCount ?? this.requiredMaxPolygonCount,
    });
  }
}
