/**
 * bench/perf-shared.mjs — framework-agnostic helpers for the four
 * perf pages (html / vanilla / react / vue).
 *
 * Each page imports this for:
 *   - PRESETS: mesh preset metadata (url + parser options + camera defaults)
 *   - parseUrlParams(): pull mesh/mode/motion/az/el from window.location.search
 *   - dirFromAzEl(): light-direction vector
 *   - createPerfRecorder(): installs window.__perf__, wires the FPS overlay,
 *     and returns an onFrame() callback the page hands to its rAF loop.
 *
 * Mesh loading and scene mounting are NOT here — those are framework-
 * specific. Each page handles its own mount and its own per-frame state
 * update; this module just provides the measurement surface.
 */
import { BASE_TILE, collectPolyRenderStats } from "./.generated/polycss-render-stats.js";

// These presets were authored against the old bench scene-scale control.
// Runtime camera zoom is now px per world unit, so convert at the fixture
// boundary to preserve the intended visual coverage and perf workload.
const presetZoom = (sceneScale) => sceneScale * BASE_TILE;

export const PRESETS = {
  saucer: {
    url: "/gallery/obj/saucer.obj",
    options: { targetSize: 60, defaultColor: "#94a3b8" },
    zoom: presetZoom(0.2), rotX: 67, rotY: 42.3,
  },
  chicken: {
    url: "/gallery/obj/chicken.obj",
    mtlUrl: "/gallery/obj/chicken.mtl",
    options: { targetSize: 60, defaultColor: "#cccccc" },
    zoom: presetZoom(0.15), rotX: 74.4, rotY: 301.6,
  },
  coliseum: {
    url: "/gallery/obj/coliseum.obj",
    options: { targetSize: 80, palette: ["#c9a876", "#a78760", "#8b6f47", "#6b5538"] },
    zoom: presetZoom(0.15), rotX: 65, rotY: 45,
  },
  castle: {
    url: "/gallery/obj/castle.obj",
    options: { targetSize: 60 },
    zoom: presetZoom(0.15), rotX: 66.9, rotY: 68.5,
  },
  teapot: {
    url: "/gallery/obj/teapot.obj",
    options: { targetSize: 60, defaultColor: "#a3a3a3" },
    zoom: presetZoom(0.2), rotX: 65, rotY: 45,
  },
  rock1: {
    url: "/gallery/obj/rock1.obj",
    mtlUrl: "/gallery/obj/rock1.mtl",
    options: { targetSize: 40, defaultColor: "#8b6f47", excludeObjects: ["Plane"] },
    zoom: presetZoom(0.6), rotX: 65, rotY: 45,
  },
  apple: {
    url: "/gallery/glb/apple.glb",
    options: { targetSize: 60 },
    zoom: presetZoom(0.25), rotX: 74.4, rotY: 301.6,
  },
  ducky: {
    url: "/gallery/glb/poly-pizza/ducky.glb",
    options: { targetSize: 60 },
    zoom: presetZoom(0.4), rotX: 65, rotY: 45,
  },
  "apoc-car": {
    url: "/gallery/glb/apocalypse/car.glb",
    options: { targetSize: 60 },
    zoom: presetZoom(0.4), rotX: 65, rotY: 45,
  },
  "ancient-crash-site": {
    url: "/gallery/vox/AncientCrashSite.vox",
    options: { targetSize: 70 },
    zoom: presetZoom(0.35), rotX: 65, rotY: 45,
  },
  "desert2": {
    url: "/gallery/vox/desert2.vox",
    options: { targetSize: 60 },
    zoom: presetZoom(0.4), rotX: 65, rotY: 45,
  },
  "mecha-golem": {
    url: "/gallery/vox/MechaGolem.vox",
    options: { targetSize: 60 },
    zoom: presetZoom(0.4), rotX: 65, rotY: 45,
  },
  "army": {
    url: "/gallery/vox/army.vox",
    options: { targetSize: 60 },
    zoom: presetZoom(0.4), rotX: 65, rotY: 45,
  },
  "obj-house3": {
    url: "/gallery/vox/obj_house3.vox",
    options: { targetSize: 60 },
    zoom: presetZoom(0.4), rotX: 65, rotY: 45,
  },
  "obj-house5": {
    url: "/gallery/vox/obj_house5.vox",
    options: { targetSize: 60 },
    zoom: presetZoom(0.4), rotX: 65, rotY: 45,
  },
  "scene-mechanic2": {
    url: "/gallery/vox/scene_mechanic2.vox",
    options: { targetSize: 60 },
    zoom: presetZoom(0.4), rotX: 65, rotY: 45,
  },
  "skyscraper": {
    url: "/gallery/vox/skyscraper.vox",
    options: { targetSize: 60 },
    zoom: presetZoom(0.4), rotX: 65, rotY: 45,
  },
  "treasure": {
    url: "/gallery/vox/Treasure.vox",
    options: { targetSize: 60 },
    zoom: presetZoom(0.4), rotX: 65, rotY: 45,
  },
  crate: {
    url: "/gallery/obj/opengameart/crate/Box.obj",
    mtlUrl: "/gallery/obj/opengameart/crate/Box.mtl",
    options: { targetSize: 60 },
    zoom: presetZoom(0.25), rotX: 65, rotY: 45,
  },
};

function parseNumberParam(params, name, fallback) {
  const raw = params.get(name);
  if (raw === null || raw.trim() === "") return fallback;
  const value = Number(raw);
  return Number.isFinite(value) ? value : fallback;
}

function galleryAssetPath(value, extension) {
  const cleaned = value
    .replace(/\\/g, "/")
    .replace(/^\/+/, "")
    .replace(/^gallery\//, "")
    .replace(/^vox\//, "")
    .replace(/^glb\//, "")
    .replace(/^obj\//, "");
  if (!cleaned || cleaned.includes("..")) return null;
  return cleaned.toLowerCase().endsWith(extension) ? cleaned : `${cleaned}${extension}`;
}

function genericGalleryPreset(params, meshId) {
  if (meshId.startsWith("vox:")) {
    const file = galleryAssetPath(meshId.slice("vox:".length), ".vox");
    if (!file) return null;
    return {
      url: `/gallery/vox/${file}`,
      options: {
        targetSize: parseNumberParam(params, "targetSize", 60),
        
      },
      zoom: parseNumberParam(params, "zoom", presetZoom(0.4)),
      rotX: parseNumberParam(params, "rotX", 65),
      rotY: parseNumberParam(params, "rotY", 45),
    };
  }

  if (meshId.startsWith("glb:")) {
    const file = galleryAssetPath(meshId.slice("glb:".length), ".glb");
    if (!file) return null;
    return {
      url: `/gallery/glb/${file}`,
      options: { targetSize: parseNumberParam(params, "targetSize", 60) },
      zoom: parseNumberParam(params, "zoom", presetZoom(0.35)),
      rotX: parseNumberParam(params, "rotX", 65),
      rotY: parseNumberParam(params, "rotY", 45),
    };
  }

  if (meshId.startsWith("obj:")) {
    const file = galleryAssetPath(meshId.slice("obj:".length), ".obj");
    if (!file) return null;
    const mtl = params.get("mtl");
    const mtlFile = mtl ? galleryAssetPath(mtl, ".mtl") : null;
    return {
      url: `/gallery/obj/${file}`,
      ...(mtlFile ? { mtlUrl: `/gallery/obj/${mtlFile}` } : {}),
      options: {
        targetSize: parseNumberParam(params, "targetSize", 60),
        defaultColor: params.get("defaultColor") || "#cccccc",
      },
      zoom: parseNumberParam(params, "zoom", presetZoom(0.25)),
      rotX: parseNumberParam(params, "rotX", 65),
      rotY: parseNumberParam(params, "rotY", 45),
    };
  }

  return null;
}

export function parseUrlParams() {
  const params = new URLSearchParams(window.location.search);
  const meshId = params.get("mesh") || "saucer";
  const genericPreset = genericGalleryPreset(params, meshId);
  const disabledStrategies = (params.get("disableStrategies") || "")
    .split(",")
    .map((value) => value.trim())
    .filter((value) => value === "b" || value === "i" || value === "u");
  const basePreset = genericPreset ?? (meshId.startsWith("synth-")
    ? { url: null, options: {}, zoom: presetZoom(0.2), rotX: 65, rotY: 45 }
    : (PRESETS[meshId] ?? PRESETS.saucer));
  // `?zoom=N` overrides the per-mesh preset zoom (handy for the parity-quad
  // bench when each iframe is narrower than the original 800px viewport).
  const zoomOverride = parseFloat(params.get("zoom"));
  const rotXOverride = parseFloat(params.get("rotX"));
  const rotYOverride = parseFloat(params.get("rotY"));
  const preset = {
    ...basePreset,
    ...(Number.isFinite(zoomOverride) && zoomOverride > 0 ? { zoom: zoomOverride } : null),
    ...(Number.isFinite(rotXOverride) ? { rotX: rotXOverride } : null),
    ...(Number.isFinite(rotYOverride) ? { rotY: rotYOverride } : null),
  };
  // Helpers — coerce to finite number or fall back.
  const num = (key, dflt) => {
    const n = parseFloat(params.get(key));
    return Number.isFinite(n) ? n : dflt;
  };
  const bool = (key, dflt) => {
    const v = params.get(key);
    if (v === null) return dflt;
    return v === "1" || v === "true";
  };
  const str = (key, dflt) => params.get(key) ?? dflt;
  // Backwards compat: keep the old `cast=`/`floor=` keys, but accept the
  // shorter `cs=`/`fv=` aliases shadow-oracle uses.
  const castShadow = bool("cs", null) ?? params.get("cast") === "1";
  const floorVisible = bool("fv", null) ?? params.get("floor") === "1";
  return {
    meshId,
    mode: params.get("mode") === "baked" ? "baked" : "dynamic",
    motion: params.get("motion") || "light", // light | rot | none
    az: num("az", 50),
    el: num("el", 45),
    isSynth: meshId.startsWith("synth-"),
    strategies: disabledStrategies.length > 0 ? { disable: disabledStrategies } : undefined,
    castShadow,
    floor: floorVisible, // legacy alias
    floorVisible,
    /** receive-shadow flag on the main mesh (self-shadow); defaults off so
     *  the legacy perf-bench sweeps stay backward-compatible. */
    selfShadow: bool("ss", false),
    /** receive-shadow flag on the floor mesh; defaults true when floor is on
     *  (most callers want the floor to receive). */
    floorReceives: bool("fr", true),
    /** Scene autoCenter flag. */
    autoCenter: bool("ax", true),
    /** Object transform overlay (parity-quad sliders). All optional. */
    obj: {
      x: num("ox", 0), y: num("oy", 0), z: num("oz", 0),
      scale: num("os", 1),
      rx: num("orx", 0), ry: num("ory", 0), rz: num("orz", 0),
    },
    /** Directional light vector + intensity + color (overrides az/el if
     *  any of dx/dy/dz are present). */
    dir: {
      x: num("dx", null), y: num("dy", null), z: num("dz", null),
      intensity: num("di", 1),
      color: str("dc", "#ffffff"),
    },
    /** Ambient intensity + color. */
    amb: {
      intensity: num("ai", 0.4),
      color: str("ac", "#ffffff"),
    },
    /** Shadow opacity + lift. Lift defaults to `1 / zoom` (one screen pixel
     *  above the floor, which wins the z-fight against the floor quad). */
    shadow: {
      opacity: num("so", 0.25),
      lift: num("sl", null), // null = compute from zoom in the perf page
      // `me=` (max-extend): cap on shadow reach in world units, mirrors the
      // `shadow.maxExtend` scene option. Null means "let the scene default
      // (2000) apply." Bench traces can vary this to stress the reach-clip
      // path in computeReceiverShadowFaces / groundShadow.
      maxExtend: num("me", null),
    },
    /** Hide the perf overlay (for clean screenshot capture). */
    hideOverlay: bool("nohud", false),
    /** `?sync=1` enables the parity-quad postMessage protocol (see
     *  {@link installParitySync}). */
    sync: bool("sync", false),
    preset,
  };
}

/** Build a flat box-cap floor mesh for the perf-bench shadow-receiver path.
 *  Floor sits at z=0 (the same plane the ground-shadow projection uses) and
 *  spans ±halfSize on x and y. 80 world units is wide enough to catch a
 *  castle-class mesh's shadow at typical light angles. Returns a polygons
 *  array shaped like every other parseResult.polygons. */
export function buildFloorPolygons(halfSize = 80) {
  const h = halfSize;
  // World axes: +X right, +Y forward, +Z up. One CCW quad facing +Z.
  return [{
    color: "#d6d6d6",
    vertices: [
      [-h, -h, 0],
      [ h, -h, 0],
      [ h,  h, 0],
      [-h,  h, 0],
    ],
  }];
}

export function dirFromAzEl(azDeg, elDeg) {
  const az = (azDeg * Math.PI) / 180;
  const el = (elDeg * Math.PI) / 180;
  const cosEl = Math.cos(el);
  return [cosEl * Math.sin(az), cosEl * Math.cos(az), Math.sin(el)];
}

/**
 * Parity-quad postMessage protocol — used when `?sync=1` is set on a perf
 * page. Each perf-*.html implements the per-renderer `apply*` callbacks via
 * its own renderer's public API; this helper just routes messages.
 *
 * Message kinds the parent (parity-quad) broadcasts:
 *   {kind: "set-camera",  rotX, rotY, zoom}
 *   {kind: "set-light",   dir: [x,y,z], intensity, color}
 *   {kind: "set-ambient", intensity, color}
 *   {kind: "set-object",  position: [x,y,z], scale, rotation: [x,y,z]}
 *   {kind: "set-shadow",  opacity, lift?}
 *
 * Messages the child posts back:
 *   {kind: "ready"} — on mount, so the parent pushes the initial state
 *   {kind: "camera-changed", rotX, rotY, zoom} — on orbit drag
 */
export function installParitySync(handlers) {
  if (typeof window === "undefined" || window.parent === window) return null;
  const { applyCamera, applyLight, applyAmbient, applyObject, applyShadow, reportCamera } = handlers ?? {};
  window.addEventListener("message", (e) => {
    if (!e.data || typeof e.data !== "object") return;
    switch (e.data.kind) {
      case "set-camera":
        applyCamera?.({
          rotX: typeof e.data.rotX === "number" ? e.data.rotX : null,
          rotY: typeof e.data.rotY === "number" ? e.data.rotY : null,
          zoom: typeof e.data.zoom === "number" ? e.data.zoom : null,
        });
        break;
      case "set-light":
        applyLight?.({
          dir: Array.isArray(e.data.dir) ? e.data.dir : null,
          intensity: typeof e.data.intensity === "number" ? e.data.intensity : null,
          color: typeof e.data.color === "string" ? e.data.color : null,
        });
        break;
      case "set-ambient":
        applyAmbient?.({
          intensity: typeof e.data.intensity === "number" ? e.data.intensity : null,
          color: typeof e.data.color === "string" ? e.data.color : null,
        });
        break;
      case "set-object":
        applyObject?.({
          position: Array.isArray(e.data.position) ? e.data.position : null,
          scale: typeof e.data.scale === "number" ? e.data.scale : null,
          rotation: Array.isArray(e.data.rotation) ? e.data.rotation : null,
        });
        break;
      case "set-shadow":
        applyShadow?.({
          opacity: typeof e.data.opacity === "number" ? e.data.opacity : null,
          lift: typeof e.data.lift === "number" ? e.data.lift : null,
        });
        break;
    }
  });
  if (reportCamera) {
    reportCamera((state) => {
      window.parent.postMessage({ kind: "camera-changed", ...state }, "*");
    });
  }
  window.parent.postMessage({ kind: "ready" }, "*");
  return null;
}

const BORDER_SHAPE_TEST_VALUE = "polygon(0 0, 100% 0, 0 100%) circle(0)";

export function collectPolygonStats(polygons = []) {
  const stats = {
    total: polygons.length,
    textured: 0,
    solid: 0,
    triangles: 0,
    texturedTriangles: 0,
    solidTriangles: 0,
    nonTriangles: 0,
    texturedNonTriangles: 0,
    solidNonTriangles: 0,
  };

  for (const polygon of polygons) {
    const textured = Boolean(polygon?.texture);
    const triangle = polygon?.vertices?.length === 3;
    if (textured) stats.textured += 1;
    else stats.solid += 1;
    if (triangle) {
      stats.triangles += 1;
      if (textured) stats.texturedTriangles += 1;
      else stats.solidTriangles += 1;
    } else {
      stats.nonTriangles += 1;
      if (textured) stats.texturedNonTriangles += 1;
      else stats.solidNonTriangles += 1;
    }
  }

  return stats;
}

export function collectRenderStats({ polygons, root } = {}) {
  const sceneRoot = root ?? document.querySelector(".polycss-scene");
  const render = collectPolyRenderStats(sceneRoot, {
    polygonCount: polygons?.length ?? 0,
  });
  const tags = {
    b: render.surfaceLeafCounts.quad,
    i: render.surfaceLeafCounts.clippedSolid,
    s: render.surfaceLeafCounts.atlas,
    u: render.surfaceLeafCounts.stableTriangle,
    q: render.shadowLeafCount,
  };
  let inlineStyleChars = 0;
  if (sceneRoot) {
    for (const el of sceneRoot.querySelectorAll("b,i,s,u,q")) {
      inlineStyleChars += el.getAttribute("style")?.length ?? 0;
    }
  }

  return {
    support: {
      borderShape: CSS.supports("border-shape", BORDER_SHAPE_TEST_VALUE),
      pointerFine: matchMedia("(pointer:fine)").matches,
      hoverHover: matchMedia("(hover:hover)").matches,
    },
    polygons: collectPolygonStats(polygons ?? []),
    dom: {
      tags,
      leafCount: render.mountedPolygonLeafCount,
      shadowCount: render.shadowLeafCount,
      buckets: render.bucketCount,
      inlineStyleChars,
    },
  };
}

function formatTagStats(tags) {
  return `b:${tags.b} i:${tags.i} s:${tags.s} u:${tags.u} q:${tags.q}`;
}

/**
 * Set up the FPS overlay (matches the layout in each perf-*.html) and
 * the window.__perf__ recorder the headless bench reads.
 *
 * Returns:
 *   { onFrame(now) }  — call once per rAF tick. Updates the rolling
 *                       FPS readout, appends to window.__perf__.samples,
 *                       and bounds memory.
 */
export function createPerfRecorder({ rendererLabel, meshId, mode, motion, polyCount, polygons, renderStats }) {
  const resolvedRenderStats = renderStats ?? collectRenderStats({ polygons });

  // Overlay may be absent (`?nohud=1`). Treat every DOM lookup as optional.
  const setText = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
  setText("meta-renderer", rendererLabel);
  setText("meta-polys", String(polyCount ?? "?"));
  setText("meta-mode", mode);
  setText("meta-motion", motion);
  setText("meta-tags", formatTagStats(resolvedRenderStats.dom.tags));
  setText("meta-support", resolvedRenderStats.support.borderShape ? "border-shape" : "no border-shape");

  const fpsNow = document.getElementById("fps-now");
  const metaFrames = document.getElementById("meta-frames");
  const FRAME_BUFFER = 60; // last ~1 sec at 60fps

  const frameTimes = [];
  let lastTs = performance.now();
  let frameCount = 0;

  // Headless bench reads this. Appended to once per onFrame() call.
  window.__perf__ = {
    renderer: rendererLabel,
    mesh: meshId, mode, motion,
    polyCount: polyCount ?? 0,
    renderStats: resolvedRenderStats,
    samples: [],
    ready: true,
    startedAt: performance.now(),
  };

  return {
    onFrame(now) {
      const dt = now - lastTs;
      lastTs = now;
      frameTimes.push(dt);
      if (frameTimes.length > FRAME_BUFFER) frameTimes.shift();
      frameCount += 1;
      window.__perf__.samples.push({ t: now, dt });
      if (window.__perf__.samples.length > 1800) {
        window.__perf__.samples.splice(0, window.__perf__.samples.length - 1800);
      }
      if (frameCount % 10 === 0) {
        const avg = frameTimes.reduce((a, b) => a + b, 0) / frameTimes.length;
        if (fpsNow) fpsNow.textContent = (1000 / avg).toFixed(1);
        if (metaFrames) metaFrames.textContent = String(frameCount);
      }
    },
  };
}

/**
 * Shared overlay HTML used by every perf-*.html page. Each page just
 * does `document.body.insertAdjacentHTML('beforeend', PERF_OVERLAY_HTML)`
 * to drop in the same FPS panel.
 */
export const PERF_OVERLAY_HTML = `
  <div id="fps">
    <b id="fps-now">—</b><small> fps (avg)</small>
    <hr/>
    <div class="row"><small>renderer</small><b id="meta-renderer">—</b></div>
    <div class="row"><small>polys</small><b id="meta-polys">—</b></div>
    <div class="row"><small>tags</small><b id="meta-tags">—</b></div>
    <div class="row"><small>support</small><b id="meta-support">—</b></div>
    <div class="row"><small>mode</small><b id="meta-mode">—</b></div>
    <div class="row"><small>motion</small><b id="meta-motion">—</b></div>
    <div class="row"><small>frames</small><b id="meta-frames">—</b></div>
  </div>
`;

export const PERF_OVERLAY_CSS = `
  * { margin: 0; padding: 0; box-sizing: border-box; }
  html, body {
    width: 100%; height: 100%;
    background: #0e1014; color: #e2e8f0;
    font-family: ui-sans-serif, system-ui, sans-serif;
  }
  #host { width: 100vw; height: 100vh; position: relative; }
  #fps {
    position: fixed; top: 12px; right: 12px;
    background: rgba(15, 18, 24, 0.85);
    border: 1px solid #2a313d;
    border-radius: 6px;
    padding: 10px 14px;
    font-family: ui-monospace, monospace;
    font-size: 13px;
    line-height: 1.45;
    pointer-events: none;
    z-index: 1000;
    min-width: 200px;
  }
  #fps b#fps-now { color: #a3e635; font-size: 22px; display: inline-block; min-width: 50px; }
  #fps small { color: #94a3b8; font-size: 11px; }
  #fps .row { display: flex; justify-content: space-between; gap: 8px; }
  #fps .row b { color: #e2e8f0; font-weight: 500; }
  #fps hr { border: none; border-top: 1px solid #2a313d; margin: 6px 0; }
`;
