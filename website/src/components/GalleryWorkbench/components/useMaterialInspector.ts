import { useCallback, useMemo, useState, type RefObject } from "react";
import type { Polygon } from "@layoutit/polycss-react";
import {
  normalizeSolidColorKey as inspectorColorKey,
  type PolyMeshHandle as VanillaPolyMeshHandle,
} from "@layoutit/polycss";
import type { InspectorColorGroup, InspectorMesh } from "../../Inspector";
import { compareInspectorColors, polygonHasTexturePaint } from "../helpers/galleryDefaults";

export interface UseMaterialInspectorOptions {
  renderModelPolygons: Polygon[];
  loadedLabel: string | undefined;
  activeMeshHandleRef: RefObject<VanillaPolyMeshHandle | null>;
  requestGalleryDomRefresh: () => void;
}

export function useMaterialInspector({
  renderModelPolygons,
  loadedLabel,
  activeMeshHandleRef,
  requestGalleryDomRefresh,
}: UseMaterialInspectorOptions) {
  const [materialEditVersion, setMaterialEditVersion] = useState(0);

  // Materials data — grouped by mesh, then by canonical polygon color.
  const inspectorMeshes = useMemo<InspectorMesh[]>(() => {
    if (renderModelPolygons.length === 0) return [];
    const colorGroups = new Map<string, Polygon[]>();
    const textured: Polygon[] = [];
    for (const p of renderModelPolygons) {
      if (polygonHasTexturePaint(p)) {
        textured.push(p);
        continue;
      }
      if (!p.color) continue;
      const key = inspectorColorKey(p.color);
      let arr = colorGroups.get(key);
      if (!arr) {
        arr = [];
        colorGroups.set(key, arr);
      }
      arr.push(p);
    }
    if (colorGroups.size === 0 && textured.length === 0) return [];
    const sortedColors = [...colorGroups.entries()]
      .sort((a, b) => compareInspectorColors(a[0], b[0]) || b[1].length - a[1].length)
      .map(([color, polys]) => ({
        color,
        count: polys.length,
        editable: true,
        polygons: polys,
      }));
    const groups: InspectorColorGroup[] = sortedColors;
    if (textured.length > 0) {
      groups.push({
        color: "textured",
        count: textured.length,
        editable: false,
        polygons: textured,
      });
    }
    const label = loadedLabel ?? "model";
    return [{ id: label, label, groups }];
  }, [renderModelPolygons, loadedLabel, materialEditVersion]);

  const handleInspectorColorChange = useCallback(
    (
      _mesh: InspectorMesh,
      group: InspectorColorGroup,
      next: string,
    ) => {
      for (const p of group.polygons) p.color = next;
      const handle = activeMeshHandleRef.current;
      // Pass the *source* polygons (pre-merge) — the renderer holds a
      // merged copy that doesn't see in-place edits. setPolygons without
      // an explicit merge flag reuses the mesh's current merge setting
      // (true for static models, false during animation playback).
      if (handle) handle.setPolygons(renderModelPolygons);
      requestGalleryDomRefresh();
      setMaterialEditVersion((version) => version + 1);
    },
    [activeMeshHandleRef, renderModelPolygons, requestGalleryDomRefresh],
  );

  return {
    inspectorMeshes,
    handleInspectorColorChange,
  };
}
