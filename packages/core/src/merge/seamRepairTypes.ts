export interface SeamOverlapDiagnostics {
  exactPairs: number;
  nearPairs: number;
  patchedPolygons: number;
  patchedEdges: number;
  maxMeasuredGapPx: number;
  maxAppliedAmountPx: number;
  unclosedPairs: number;
  maxResidualGapPx: number;
}

export interface SeamOverlapOptions {
  overlapPx?: number;
  maxGapPx?: number;
  capacityScale?: number;
}
