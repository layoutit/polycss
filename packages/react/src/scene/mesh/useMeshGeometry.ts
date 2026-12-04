/**
 * useMeshGeometry — src loading / parse-options merge, polygon
 * normalization (imperative-override reset, merge optimization, autoCenter
 * recentering). Extracted verbatim from PolyMesh.tsx.
 */
import { useMemo, useRef, useState } from "react";
import type { MeshResolution, ParseResult, Polygon } from "@layoutit/polycss-core";
import { optimizeMeshPolygons, recenterPolygons } from "@layoutit/polycss-core";
import { mergeMeshLoadOptions } from "@layoutit/polycss/internal";
import { usePolyMesh, type UseMeshOptions } from "../useMesh";

export { recenterPolygons };

export interface UseMeshGeometryOptions {
  src?: string;
  mtl?: string;
  parseOptions?: UseMeshOptions;
  meshResolution?: MeshResolution;
  polygonsProp?: Polygon[];
  voxelSourceProp?: ParseResult["voxelSource"];
  merge: boolean;
  autoCenter?: boolean;
}

export function useMeshGeometry({
  src,
  mtl,
  parseOptions,
  meshResolution,
  polygonsProp,
  voxelSourceProp,
  merge,
  autoCenter,
}: UseMeshGeometryOptions) {
  // Compose mtl + meshResolution props into the parser options threaded to
  // useMesh. The top-level meshResolution prop wins over parseOptions.meshResolution
  // when both are present — top-level is the discoverable route; parseOptions is
  // for niche parser flags.
  const mergedOptions = useMemo<UseMeshOptions | undefined>(
    () => mergeMeshLoadOptions(parseOptions, mtl, meshResolution),
    [mtl, parseOptions, meshResolution],
  );

  // Either fetch via useMesh, or use the supplied polygons array.
  // useMesh tolerates an empty src (sits idle) so we always call it for
  // hook-rules consistency.
  const fetched = usePolyMesh(src ?? "", mergedOptions);

  const externalPolygons = src ? fetched.polygons : (polygonsProp ?? []);
  const externalVoxelSource = src ? fetched.voxelSource : voxelSourceProp;

  // Local override array written by updatePolygon(). Null means no
  // imperative edits have been applied — the external source is used as-is.
  // Reset whenever the external source identity changes so stale overrides
  // don't leak across prop/fetch updates.
  const [localPolygons, setLocalPolygons] = useState<Polygon[] | null>(null);
  const prevExternalRef = useRef(externalPolygons);
  if (prevExternalRef.current !== externalPolygons) {
    prevExternalRef.current = externalPolygons;
    // Synchronous state reset during render (safe in React — equivalent to
    // getDerivedStateFromProps). Avoids a stale-override flash on the next
    // paint before a useEffect would fire.
    if (localPolygons !== null) setLocalPolygons(null);
  }

  const rawSourcePolygons = localPolygons ?? externalPolygons;
  // Apply mesh optimization (coplanar merge + interior cull) — mirrors
  // vanilla's scene.add path which always runs optimizeMeshPolygons. Skip
  // when `merge={false}` (helpers, imperative-edit callers that need
  // stable polygon refs).
  const effectiveMeshResolution = mergedOptions?.meshResolution;
  const sourcePolygons = useMemo(
    () => merge
      ? optimizeMeshPolygons(
          rawSourcePolygons,
          effectiveMeshResolution !== undefined ? { meshResolution: effectiveMeshResolution } : undefined,
        )
      : rawSourcePolygons,
    [rawSourcePolygons, merge, effectiveMeshResolution],
  );

  // Re-center vertices into mesh-local space if autoCenter is set. Done
  // once per polygon-list identity — bake into vertices, not per frame.
  const polygons = useMemo(
    () => (autoCenter ? recenterPolygons(sourcePolygons) : sourcePolygons),
    [sourcePolygons, autoCenter]
  );

  return { fetched, externalVoxelSource, localPolygons, setLocalPolygons, polygons };
}
