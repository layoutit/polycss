/**
 * Small structural-equality predicates used by `createPolyScene` to decide
 * whether a `setOptions` call actually changed something. Extracted so they
 * can be unit-tested in isolation and so the main scene factory stays
 * focused on wiring rather than primitive comparisons.
 */
import type { Vec3 } from "@layoutit/polycss-core";
import type { PolyRenderStrategiesOption } from "../../render/textureAtlas";
import type { PolySceneOptions } from "./types";
import { POLY_DEFAULT_SHADOW_LIFT } from "@layoutit/polycss-core";

export function strategiesEqual(
  a: PolyRenderStrategiesOption | undefined,
  b: PolyRenderStrategiesOption | undefined,
): boolean {
  const da = a?.disable ?? [];
  const db = b?.disable ?? [];
  if (da.length !== db.length) return false;
  for (const s of da) if (!db.includes(s)) return false;
  return true;
}

export function vec3Equal(a: Vec3 | undefined, b: Vec3 | undefined): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
}

export function scaleEqual(
  a: number | Vec3 | undefined,
  b: number | Vec3 | undefined,
): boolean {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
  }
  return false;
}

export function shadowOptionKey(shadow: PolySceneOptions["shadow"] | undefined): string {
  if (!shadow) return "";
  return [
    shadow.color ?? "#000000",
    shadow.opacity ?? 0.25,
    shadow.lift ?? POLY_DEFAULT_SHADOW_LIFT,
    shadow.maxExtend ?? 2000,
    shadow.parametric ?? false,
    shadow.definition ?? 16,
    shadow.dragDefinition ?? -1,
    shadow.style ?? "vector",
    shadow.followAnimation ?? false,
  ].join("|");
}

export function shadowOptsEqual(
  a: PolySceneOptions["shadow"] | undefined,
  b: PolySceneOptions["shadow"] | undefined,
): boolean {
  if (a === b) return true;
  return (
    (a?.color ?? "#000000") === (b?.color ?? "#000000")
    && (a?.opacity ?? 0.25) === (b?.opacity ?? 0.25)
    && (a?.lift ?? POLY_DEFAULT_SHADOW_LIFT) === (b?.lift ?? POLY_DEFAULT_SHADOW_LIFT)
    && (a?.maxExtend ?? 2000) === (b?.maxExtend ?? 2000)
    && (a?.parametric ?? false) === (b?.parametric ?? false)
    && (a?.definition ?? 16) === (b?.definition ?? 16)
    && (a?.dragDefinition ?? -1) === (b?.dragDefinition ?? -1)
    && (a?.style ?? "vector") === (b?.style ?? "vector")
    && (a?.followAnimation ?? false) === (b?.followAnimation ?? false)
  );
}
