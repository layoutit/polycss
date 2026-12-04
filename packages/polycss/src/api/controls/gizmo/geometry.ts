import {
  ALPHA_DRAGGING,
  ALPHA_HOVER,
  ALPHA_IDLE,
  ARROW_SPECS,
  HEAD_HALF_THICKNESS_RATIO,
  HEAD_LENGTH_RATIO,
  PLANE_HALF_SIZE_RATIO,
  PLANE_OFFSET_RATIO,
  PLANE_SPECS,
  RING_QUAD_OUTER_RATIO,
  RING_RADIUS_RATIO,
  RING_SPECS,
  SCENE_TILE_SIZE,
  SHAFT_HALF_THICKNESS_RATIO,
  WORLD_AXIS_FOR_CSS,
  arrowPolygons,
  gizmoCenterForMesh,
  gizmoLengthForMesh,
  isAxisBackFacing,
  planePolygons,
  ringQuadPolygons,
  userAxisLetterOf,
  withAlpha,
} from "@layoutit/polycss-core";
import type { Polygon, Vec3 } from "@layoutit/polycss-core";
import type {
  GizmoArrowSpec,
  GizmoMode,
  GizmoPlaneSpec,
  GizmoRingSpec,
  GizmoVisibility,
  TransformGizmoCache,
  TransformGizmoEntries,
} from "./types";

export function gizmoAlphaForKey(
  key: string,
  hoveredKey: string | null,
  draggingKey: string | null,
): number {
  if (draggingKey === key) return ALPHA_DRAGGING;
  if (hoveredKey === key) return ALPHA_HOVER;
  return ALPHA_IDLE;
}

export function buildArrowGizmoPolygons(
  spec: { cssAxis: 0 | 1 | 2; sign: 1 | -1; color: string },
  lengthWorld: number,
  alpha: number,
  rotX: number,
  rotY: number,
): Polygon[] {
  const backFacing = isAxisBackFacing(spec.cssAxis, spec.sign, rotX, rotY);
  return arrowPolygons({
    axis: WORLD_AXIS_FOR_CSS[spec.cssAxis],
    sign: spec.sign,
    shaftLength: lengthWorld,
    shaftHalfThickness: lengthWorld * SHAFT_HALF_THICKNESS_RATIO,
    headLength: lengthWorld * HEAD_LENGTH_RATIO,
    headHalfThickness: lengthWorld * HEAD_HALF_THICKNESS_RATIO,
    color: withAlpha(spec.color, alpha),
    shaft: !backFacing,
  });
}

export function buildPlaneGizmoPolygons(
  spec: { perpAxis: 0 | 1 | 2; color: string },
  lengthWorld: number,
  alpha: number,
  rotX: number,
  rotY: number,
): Polygon[] {
  const worldPerp = WORLD_AXIS_FOR_CSS[spec.perpAxis];
  const worldA = ((worldPerp + 1) % 3) as 0 | 1 | 2;
  const worldB = ((worldPerp + 2) % 3) as 0 | 1 | 2;
  const cssAForOffset = WORLD_AXIS_FOR_CSS[worldA];
  const cssBForOffset = WORLD_AXIS_FOR_CSS[worldB];
  const signA = isAxisBackFacing(cssAForOffset, 1, rotX, rotY) ? -1 : 1;
  const signB = isAxisBackFacing(cssBForOffset, 1, rotX, rotY) ? -1 : 1;
  const mag = lengthWorld * PLANE_OFFSET_RATIO;
  return planePolygons({
    axis: worldPerp,
    size: lengthWorld * PLANE_HALF_SIZE_RATIO,
    offset: [signA * mag, signB * mag],
    color: withAlpha(spec.color, alpha),
  });
}

export function buildRingGizmoPolygons(
  spec: { cssAxis: 0 | 1 | 2; color: string },
  shaftLengthCss: number,
  alpha: number,
): Polygon[] {
  const radiusWorld = (shaftLengthCss * RING_RADIUS_RATIO) / SCENE_TILE_SIZE;
  const outerWorld = radiusWorld * RING_QUAD_OUTER_RATIO;
  return ringQuadPolygons({
    axis: WORLD_AXIS_FOR_CSS[spec.cssAxis],
    outerRadius: outerWorld,
    color: withAlpha(spec.color, alpha),
  });
}

export function isArrowSpecVisible(
  spec: GizmoArrowSpec,
  vis: GizmoVisibility,
): boolean {
  const show = {
    x: vis.showX !== false,
    y: vis.showY !== false,
    z: vis.showZ !== false,
  };
  return show[userAxisLetterOf(spec.key)];
}

export function isPlaneSpecVisible(
  spec: GizmoPlaneSpec,
  vis: GizmoVisibility,
): boolean {
  const show = {
    x: vis.showX !== false,
    y: vis.showY !== false,
    z: vis.showZ !== false,
  };
  const axes = ["x", "y", "z"] as const;
  return show[axes[spec.axisA]] && show[axes[spec.axisB]];
}

export function isRingSpecVisible(
  spec: GizmoRingSpec,
  vis: GizmoVisibility,
): boolean {
  const show = {
    x: vis.showX !== false,
    y: vis.showY !== false,
    z: vis.showZ !== false,
  };
  return show[spec.key as "x" | "y" | "z"];
}

export interface BuildTransformGizmoEntriesOptions extends GizmoVisibility {
  mode: GizmoMode;
  polygons: Polygon[];
  size: number;
  rotX: number;
  rotY: number;
  hoveredKey: string | null;
  draggingKey: string | null;
  /** Optional per-instance handle cache so unchanged handles keep stable Polygon[] identity across camera ticks. */
  cache?: TransformGizmoCache;
}

function cachedHandlePolygons(
  cache: TransformGizmoCache | undefined,
  cacheKey: string,
  sig: string,
  build: () => Polygon[],
): Polygon[] {
  const hit = cache?.get(cacheKey);
  if (hit && hit.sig === sig) return hit.polygons;
  const polygons = build();
  cache?.set(cacheKey, { sig, polygons });
  return polygons;
}

export function buildTransformGizmoEntries(
  opts: BuildTransformGizmoEntriesOptions,
): TransformGizmoEntries {
  const shaftLengthCss = gizmoLengthForMesh(opts.polygons) * opts.size;
  const lengthWorld = shaftLengthCss / SCENE_TILE_SIZE;

  if (opts.mode === "translate") {
    const arrows = ARROW_SPECS.filter((spec) =>
      isArrowSpecVisible(spec, opts),
    ).map((spec) => {
      const alpha = gizmoAlphaForKey(
        spec.key,
        opts.hoveredKey,
        opts.draggingKey,
      );
      const backFacing = isAxisBackFacing(
        spec.cssAxis,
        spec.sign,
        opts.rotX,
        opts.rotY,
      );
      const sig = `${lengthWorld}|${alpha}|${backFacing ? 1 : 0}`;
      return {
        spec,
        polygons: cachedHandlePolygons(opts.cache, `arrow:${spec.key}`, sig, () =>
          buildArrowGizmoPolygons(
            spec,
            lengthWorld,
            alpha,
            opts.rotX,
            opts.rotY,
          ),
        ),
      };
    });
    const planes = PLANE_SPECS.filter((spec) =>
      isPlaneSpecVisible(spec, opts),
    ).map((spec) => {
      const alpha = gizmoAlphaForKey(
        spec.key,
        opts.hoveredKey,
        opts.draggingKey,
      );
      const worldPerp = WORLD_AXIS_FOR_CSS[spec.perpAxis];
      const worldA = ((worldPerp + 1) % 3) as 0 | 1 | 2;
      const worldB = ((worldPerp + 2) % 3) as 0 | 1 | 2;
      const signA = isAxisBackFacing(
        WORLD_AXIS_FOR_CSS[worldA],
        1,
        opts.rotX,
        opts.rotY,
      )
        ? -1
        : 1;
      const signB = isAxisBackFacing(
        WORLD_AXIS_FOR_CSS[worldB],
        1,
        opts.rotX,
        opts.rotY,
      )
        ? -1
        : 1;
      const sig = `${lengthWorld}|${alpha}|${signA}|${signB}`;
      return {
        spec,
        polygons: cachedHandlePolygons(opts.cache, `plane:${spec.key}`, sig, () =>
          buildPlaneGizmoPolygons(
            spec,
            lengthWorld,
            alpha,
            opts.rotX,
            opts.rotY,
          ),
        ),
      };
    });
    return { shaftLengthCss, arrows, planes, rings: [] };
  }

  const rings = RING_SPECS.filter((spec) => isRingSpecVisible(spec, opts)).map(
    (spec) => {
      const alpha = gizmoAlphaForKey(
        spec.key,
        opts.hoveredKey,
        opts.draggingKey,
      );
      const sig = `${shaftLengthCss}|${alpha}`;
      return {
        spec,
        polygons: cachedHandlePolygons(opts.cache, `ring:${spec.key}`, sig, () =>
          buildRingGizmoPolygons(spec, shaftLengthCss, alpha),
        ),
      };
    },
  );
  return { shaftLengthCss, arrows: [], planes: [], rings };
}

/**
 * Compute the gizmo wrapper's CSS-pixel `translate3d` position from a target's
 * world-unit `position` and mesh polygons (applying the world→CSS axis swap +
 * `SCENE_TILE_SIZE` scale + mesh bbox center).
 */
export function computeGizmoWrapperPositionCss(
  position: Vec3 | undefined,
  polygons: Polygon[],
): Vec3 {
  const pos = position ?? ([0, 0, 0] as Vec3);
  const bboxCenter = gizmoCenterForMesh(polygons);
  return [
    pos[1] * SCENE_TILE_SIZE + bboxCenter[0],
    pos[0] * SCENE_TILE_SIZE + bboxCenter[1],
    pos[2] * SCENE_TILE_SIZE + bboxCenter[2],
  ];
}
