/**
 * PolyMesh — thin Adopt-DOM React binding over `@layoutit/polycss/runtime`.
 *
 * Mounts its own `<div className="polycss-mesh">` wrapper (preserving JSX
 * nesting, synthetic pointer events, static children, and nested `<PolyMesh>`
 * trees) and delegates leaf emission, atlas rasterization, voxel fast-path,
 * lighting, shadows, and stable-topology animation to the shared runtime.
 */
import {
  forwardRef,
  useContext,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
} from "react";
import type { CSSProperties, ReactNode } from "react";
import type {
  MeshResolution,
  ParseResult,
  PolySeamBleed,
  Polygon,
  PolyTextureBackend,
  PolyTextureImageRendering,
  PolyTextureLeafSizing,
  PolyTextureLightingMode,
  PolyTextureProjection,
} from "@layoutit/polycss-core";
import { buildPolyMeshTransform } from "@layoutit/polycss-core";
import {
  renderPolygonsWithTextureAtlas,
  type PolyMeshHandle as RuntimeMeshHandle,
  type PolySceneHandle,
  type TextureQuality,
} from "@layoutit/polycss/runtime";
import type { TransformProps } from "../shapes/types";
import type { UseMeshOptions } from "./useMesh";
import { useSceneContextValue } from "./sceneContext";
import { PolyCameraContext } from "../camera/context";
import {
  registerMeshElement,
  unregisterMeshElement,
  type InteractionProps,
  type PolyMeshHandle,
} from "./events";
import { recenterPolygons, useMeshGeometry } from "./mesh/useMeshGeometry";
import { useMeshEvents } from "./mesh/useMeshEvents";

export interface PolyMeshProps extends TransformProps, InteractionProps {
  /** Stable identifier — exposed on the mesh handle and reflected as `data-poly-mesh-id`. */
  id?: string;
  /** URL to .obj / .glb / .gltf. Mutually exclusive with `polygons`. */
  src?: string;
  /** Companion `.mtl` URL for OBJ models. */
  mtl?: string;
  /** Pre-parsed polygons. Mutually exclusive with `src`. */
  polygons?: Polygon[];
  /** Optional `parseResult.voxelSource` companion for `.vox` meshes. */
  voxelSource?: ParseResult["voxelSource"];
  /** Translate so mesh's bbox center is at local origin before applying `position`. */
  autoCenter?: boolean;
  excludeFromAutoCenter?: boolean;
  /** Textured polygon lighting mode override. */
  textureLighting?: PolyTextureLightingMode;
  /** Atlas bitmap budget and CSS sprite size override. */
  textureQuality?: TextureQuality;
  /** Atlas leaf CSS primitive sizing override. */
  textureLeafSizing?: PolyTextureLeafSizing;
  /** Default image filtering override. */
  textureImageRendering?: PolyTextureImageRendering;
  /** Default texture backend override. */
  textureBackend?: PolyTextureBackend;
  /** Default texture projection override. */
  textureProjection?: PolyTextureProjection;
  /** Solid seam overscan in CSS px override. */
  seamBleed?: PolySeamBleed;
  /** Hold previous frame until next atlas decodes, then swap atomically. */
  atomicAtlas?: boolean;
  /** Fires when an atomic frame swap lands in the DOM. */
  onFrameReady?: () => void;
  /** Per-polygon override render, or static children mounted inside the mesh wrapper. */
  children?: ((polygon: Polygon, index: number) => ReactNode) | ReactNode;
  /** Loading slot — rendered while `src` is being fetched/parsed. */
  fallback?: ReactNode;
  /** Error slot — rendered if parse fails. */
  errorFallback?: (error: Error) => ReactNode;
  /** Parser options forwarded to parseObj/parseGltf. */
  parseOptions?: UseMeshOptions;
  /** Mesh optimization intent. Defaults to "lossy". */
  meshResolution?: MeshResolution;
  /** Emit cast shadow onto receivers (or scene ground fallback when no receiver exists). */
  castShadow?: boolean;
  /** Act as a shadow receiver surface. */
  receiveShadow?: boolean;
  /** Per-mesh parametric-shadow detail override. */
  shadowDefinition?: number;
  /** Apply coplanar merge + interior cull before rendering. Defaults to `true`. */
  merge?: boolean;
  className?: string;
  style?: CSSProperties;
}

const RESOLVED_PROMISE = Promise.resolve();

export const PolyMesh = forwardRef<PolyMeshHandle, PolyMeshProps>(function PolyMesh(
  {
    id,
    src,
    mtl,
    polygons: polygonsProp,
    voxelSource: voxelSourceProp,
    autoCenter,
    excludeFromAutoCenter,
    textureLighting,
    textureQuality,
    textureLeafSizing,
    textureImageRendering,
    textureBackend,
    textureProjection,
    seamBleed,
    atomicAtlas,
    onFrameReady,
    castShadow,
    receiveShadow,
    shadowDefinition,
    merge = true,
    children,
    fallback,
    errorFallback,
    parseOptions,
    meshResolution,
    position,
    scale,
    rotation,
    className,
    style,
    onClick,
    onContextMenu,
    onDoubleClick,
    onWheel,
    onPointerDown,
    onPointerUp,
    onPointerMove,
    onPointerOver,
    onPointerOut,
    onPointerEnter,
    onPointerLeave,
    onPointerCancel,
  }: PolyMeshProps,
  forwardedRef,
) {
  const { fetched, externalVoxelSource, localPolygons, setLocalPolygons, polygons } = useMeshGeometry({
    src,
    mtl,
    parseOptions,
    meshResolution,
    polygonsProp,
    voxelSourceProp,
    merge,
    autoCenter,
  });

  const hasRenderProp = typeof children === "function";
  const renderPolygon = hasRenderProp
    ? (children as (polygon: Polygon, index: number) => ReactNode)
    : null;
  const staticChildren: ReactNode = hasRenderProp ? null : (children as ReactNode);
  const hasStaticChildren =
    staticChildren !== null && staticChildren !== undefined && staticChildren !== false;

  const transform = buildPolyMeshTransform({ position, scale, rotation });
  const cameraCtx = useContext(PolyCameraContext);
  const sceneCtx = useSceneContextValue();
  const runtimeScene = sceneCtx?.runtimeScene ?? null;

  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const runtimeMeshRef = useRef<RuntimeMeshHandle | null>(null);
  const standaloneOwnedRef = useRef<Set<Node>>(new Set());
  const standaloneReadyRef = useRef<Promise<void>>(RESOLVED_PROMISE);

  const propsRef = useRef({
    id,
    position,
    scale,
    rotation,
    autoCenter,
    excludeFromAutoCenter,
    renderPolygon,
    meshResolution,
    castShadow,
    receiveShadow,
    shadowDefinition,
    textureLighting,
    textureQuality,
    textureLeafSizing,
    textureImageRendering,
    textureBackend,
    textureProjection,
    seamBleed,
    atomicAtlas,
    onFrameReady,
  });
  propsRef.current = {
    id,
    position,
    scale,
    rotation,
    autoCenter,
    excludeFromAutoCenter,
    renderPolygon,
    meshResolution,
    castShadow,
    receiveShadow,
    shadowDefinition,
    textureLighting,
    textureQuality,
    textureLeafSizing,
    textureImageRendering,
    textureBackend,
    textureProjection,
    seamBleed,
    atomicAtlas,
    onFrameReady,
  };
  const polygonsRef = useRef(polygons);
  polygonsRef.current = polygons;

  const isLoadingSlot = Boolean(src && fetched.loading && fetched.polygons.length === 0);
  const isErrorSlot = Boolean(src && !isLoadingSlot && fetched.error && fetched.polygons.length === 0);

  const handle = useMemo<PolyMeshHandle>(
    () => ({
      get element() { return wrapperRef.current; },
      id,
      getPosition: () => propsRef.current.position,
      getRotation: () => propsRef.current.rotation,
      getScale: () => propsRef.current.scale,
      getPolygons: () => polygonsRef.current,
      setPolygons(nextPolygons: Polygon[]) {
        const nextRendered = propsRef.current.autoCenter
          ? recenterPolygons(nextPolygons)
          : nextPolygons;
        polygonsRef.current = nextRendered;
        const rm = runtimeMeshRef.current;
        if (rm && !propsRef.current.renderPolygon) {
          rm.setPolygons(nextRendered, {
            merge: false,
            stableDom: true,
            recomputeAutoCenter: false,
          });
          return;
        }
        setLocalPolygons([...nextPolygons]);
      },
      rebakeAtlas() {
        runtimeMeshRef.current?.rebakeAtlas();
      },
      whenTexturesReady() {
        return runtimeMeshRef.current?.whenTexturesReady() ?? standaloneReadyRef.current;
      },
      updatePolygon(target: Polygon | number, partial: Partial<Polygon>) {
        const current = polygonsRef.current;
        const idx = typeof target === "number" ? target : current.indexOf(target);
        if (idx < 0 || idx >= current.length) return;
        Object.assign(current[idx]!, partial);
        const rm = runtimeMeshRef.current;
        if (rm && !propsRef.current.renderPolygon) {
          rm.updatePolygon(idx, partial);
          return;
        }
        setLocalPolygons([...current]);
      },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [id],
  );

  useImperativeHandle(forwardedRef, () => handle, [handle]);

  useEffect(() => {
    const el = wrapperRef.current;
    if (!el) return;
    registerMeshElement(el, handle);
    return () => unregisterMeshElement(el);
  }, [handle]);

  const { wrapperHandlers } = useMeshEvents({
    cameraCtx,
    handle,
    onClick,
    onContextMenu,
    onDoubleClick,
    onWheel,
    onPointerDown,
    onPointerUp,
    onPointerMove,
    onPointerOver,
    onPointerOut,
    onPointerEnter,
    onPointerLeave,
    onPointerCancel,
  });

  // Pass voxelSource only when direct voxel rendering is eligible (matching
  // previous React/vanilla gate: no render-prop, no static children, no local edits).
  const activeVoxelSource =
    externalVoxelSource && localPolygons === null && !renderPolygon && !hasStaticChildren
      ? externalVoxelSource
      : undefined;

  // Mount & adopt wrapper into the parent `<PolyScene>` runtime instance.
  // Uses `runtimeSceneSlot` so child meshes attach synchronously during commit 1
  // as soon as `<PolyScene>` creates its runtime scene (before any passive useEffect).
  const runtimeSceneSlot = sceneCtx?.runtimeSceneSlot ?? null;
  useLayoutEffect(() => {
    const el = wrapperRef.current;
    const teardown = () => {
      const existing = runtimeMeshRef.current;
      if (existing) {
        runtimeMeshRef.current = null;
        if (didInitTransformRef.current === existing) didInitTransformRef.current = null;
        if (prevTransformMeshRef.current === existing) prevTransformMeshRef.current = null;
        mountedPolygonsRef.current = null;
        existing.remove();
        existing.dispose();
      }
    };

    if (!runtimeSceneSlot || !el || renderPolygon || isLoadingSlot || isErrorSlot) {
      teardown();
      return;
    }

    const mountInto = (scene: PolySceneHandle | null) => {
      teardown();
      if (!scene) return;
      const p = propsRef.current;
      const mesh = scene.add(
        {
          polygons: polygonsRef.current,
          voxelSource: activeVoxelSource,
          objectUrls: [],
          warnings: [],
          dispose: () => {},
        },
        {
          wrapper: el,
          id: p.id,
          position: p.position,
          scale: p.scale,
          rotation: p.rotation,
          merge: false,
          meshResolution: p.meshResolution,
          autoCenter: false,
          excludeFromAutoCenter: p.excludeFromAutoCenter,
          castShadow: p.castShadow,
          receiveShadow: p.receiveShadow,
          shadowDefinition: p.shadowDefinition,
          textureLighting: p.textureLighting,
          textureQuality: p.textureQuality,
          textureLeafSizing: p.textureLeafSizing,
          textureImageRendering: p.textureImageRendering,
          textureBackend: p.textureBackend,
          textureProjection: p.textureProjection,
          seamBleed: p.seamBleed,
          atomicAtlas: p.atomicAtlas,
          onFrameReady: p.onFrameReady,
        },
      );
      runtimeMeshRef.current = mesh;
      mountedPolygonsRef.current = polygonsRef.current;
      didInitTransformRef.current = mesh;
      prevTransformMeshRef.current = mesh;
    };

    if (runtimeSceneSlot.current) {
      mountInto(runtimeSceneSlot.current);
    }
    const unsub = runtimeSceneSlot.subscribe(mountInto);

    return () => {
      unsub();
      teardown();
    };
    // Re-create the runtime entry only when scene slot, render mode, or
    // voxelSource identity changes; geometry & transform updates flow via
    // setPolygons / setTransform below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runtimeSceneSlot, renderPolygon !== null, isLoadingSlot, isErrorSlot, activeVoxelSource]);

  // Sync polygon array updates without tearing down the mesh entry.
  const mountedPolygonsRef = useRef<Polygon[] | null>(null);
  useLayoutEffect(() => {
    const mesh = runtimeMeshRef.current;
    if (!mesh) {
      mountedPolygonsRef.current = null;
      return;
    }
    if (mountedPolygonsRef.current === polygons) return;
    const sameCount =
      mountedPolygonsRef.current !== null &&
      mountedPolygonsRef.current.length === polygons.length;
    mountedPolygonsRef.current = polygons;
    mesh.setPolygons(polygons, {
      merge: false,
      stableDom: sameCount && !atomicAtlas,
      recomputeAutoCenter: false,
    });
  }, [polygons, atomicAtlas, runtimeSceneSlot, activeVoxelSource, renderPolygon !== null, isLoadingSlot, isErrorSlot]);

  // Sync transform, shadow, and per-mesh render override prop updates.
  const didInitTransformRef = useRef<RuntimeMeshHandle | null>(null);
  const prevTransformMeshRef = useRef<RuntimeMeshHandle | null>(null);
  useLayoutEffect(() => {
    const mesh = runtimeMeshRef.current;
    if (!mesh) {
      prevTransformMeshRef.current = null;
      return;
    }
    if (prevTransformMeshRef.current !== mesh) {
      prevTransformMeshRef.current = mesh;
      return;
    }
    mesh.setTransform({
      id,
      position,
      scale,
      rotation,
      castShadow,
      receiveShadow,
      shadowDefinition,
      textureLighting,
      textureQuality,
      textureLeafSizing,
      textureImageRendering,
      textureBackend,
      textureProjection,
      seamBleed,
      atomicAtlas,
      onFrameReady,
    });
  }, [
    runtimeSceneSlot,
    id,
    position,
    scale,
    rotation,
    castShadow,
    receiveShadow,
    shadowDefinition,
    textureLighting,
    textureQuality,
    textureLeafSizing,
    textureImageRendering,
    textureBackend,
    textureProjection,
    seamBleed,
    atomicAtlas,
    onFrameReady,
  ]);

  // Standalone fallback when `<PolyMesh>` is rendered outside `<PolyScene>`
  // (e.g. isolated unit tests). Uses the same `@layoutit/polycss/runtime`
  // `renderPolygonsWithTextureAtlas` so zero atlas code is duplicated.
  useLayoutEffect(() => {
    const el = wrapperRef.current;
    if (sceneCtx || runtimeScene || !el || renderPolygon || isLoadingSlot || isErrorSlot) {
      for (const node of standaloneOwnedRef.current) {
        if (node.parentNode === el) el?.removeChild(node);
      }
      standaloneOwnedRef.current.clear();
      return;
    }
    const effectiveLighting = textureLighting ?? "baked";
    const result = renderPolygonsWithTextureAtlas(polygons, {
      doc: el.ownerDocument ?? document,
      textureLighting: effectiveLighting,
      textureQuality,
      textureLeafSizing,
      textureImageRendering,
      textureBackend,
      textureProjection,
    });
    standaloneReadyRef.current = result.pagesReady ?? RESOLVED_PROMISE;
    const firstStatic = Array.from(el.childNodes).find((n) => !standaloneOwnedRef.current.has(n)) ?? null;
    const frag = (el.ownerDocument ?? document).createDocumentFragment();
    for (const item of result.rendered) {
      standaloneOwnedRef.current.add(item.element);
      frag.appendChild(item.element);
    }
    el.insertBefore(frag, firstStatic);
    return () => {
      for (const node of standaloneOwnedRef.current) {
        if (node.parentNode === el) el.removeChild(node);
      }
      standaloneOwnedRef.current.clear();
      result.dispose();
    };
  }, [
    runtimeScene,
    renderPolygon,
    isLoadingSlot,
    isErrorSlot,
    polygons,
    textureLighting,
    textureQuality,
    textureLeafSizing,
    textureImageRendering,
    textureBackend,
    textureProjection,
    seamBleed,
    sceneCtx,
  ]);

  const wrapperStyle: CSSProperties = {
    transform,
    ...style,
  };

  if (isLoadingSlot) {
    return (
      <div
        ref={wrapperRef}
        data-poly-mesh-id={id}
        className={`polycss-mesh polycss-mesh-loading${className ? ` ${className}` : ""}`}
        style={wrapperStyle}
        {...wrapperHandlers}
      >
        {fallback ?? null}
      </div>
    );
  }

  if (isErrorSlot && fetched.error) {
    return (
      <div
        ref={wrapperRef}
        data-poly-mesh-id={id}
        className={`polycss-mesh polycss-mesh-error${className ? ` ${className}` : ""}`}
        style={wrapperStyle}
        {...wrapperHandlers}
      >
        {errorFallback ? errorFallback(fetched.error) : null}
      </div>
    );
  }

  const renderedPropChildren = renderPolygon
    ? polygons.map((p, i) => (
        <RenderPropPolygon key={i} polygon={p} index={i}>
          {renderPolygon}
        </RenderPropPolygon>
      ))
    : null;

  return (
    <div
      ref={wrapperRef}
      data-poly-mesh-id={id}
      className={`polycss-mesh${className ? ` ${className}` : ""}`}
      style={wrapperStyle}
      {...wrapperHandlers}
    >
      {renderedPropChildren}
      {staticChildren}
    </div>
  );
});

function RenderPropPolygon({
  polygon,
  index,
  children,
}: {
  polygon: Polygon;
  index: number;
  children: (polygon: Polygon, index: number) => ReactNode;
}) {
  return <>{children(polygon, index)}</>;
}
