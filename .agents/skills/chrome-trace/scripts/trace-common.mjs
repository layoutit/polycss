export function createArgParser(argv = process.argv.slice(2)) {
  const flag = (name) => argv.indexOf(`--${name}`);
  const hasFlag = (name) => flag(name) >= 0 || argv.includes(`--${name}=true`);
  const optStr = (name, dflt = "") => {
    const exact = flag(name);
    if (exact >= 0) return argv[exact + 1] ?? dflt;
    const prefixed = argv.find((arg) => arg.startsWith(`--${name}=`));
    return prefixed ? prefixed.slice(name.length + 3) : dflt;
  };
  const optNum = (name, dflt) => {
    const raw = optStr(name);
    if (raw.trim() === "") return dflt;
    const value = Number(raw);
    return Number.isFinite(value) ? value : dflt;
  };
  const optFlagValue = (name, dflt = "") => {
    const exact = flag(name);
    if (exact >= 0 && argv[exact + 1] && !argv[exact + 1].startsWith("--")) return argv[exact + 1];
    const prefixed = argv.find((arg) => arg.startsWith(`--${name}=`));
    return prefixed ? prefixed.slice(name.length + 3) : dflt;
  };
  const optAll = (name) => {
    const values = [];
    for (let i = 0; i < argv.length; i += 1) {
      const arg = argv[i];
      if (arg === `--${name}` && argv[i + 1]) {
        values.push(argv[i + 1]);
        i += 1;
      } else if (arg.startsWith(`--${name}=`)) {
        values.push(arg.slice(name.length + 3));
      }
    }
    return values;
  };
  const resolveGpuDetailsMode = () => {
    const raw = (optFlagValue("gpu-details") || optFlagValue("gpu-viz-details")).toLowerCase();
    if (raw === "off" || raw === "false" || raw === "no" || raw === "0") return "off";
    if (hasFlag("deep-gpu") || raw === "full" || raw === "deep" || raw === "heavy") return "full";
    if (hasFlag("gpu-details") || hasFlag("gpu-viz-details") || raw === "light" || raw === "summary") return "light";
    return "off";
  };
  return { flag, hasFlag, optStr, optNum, optFlagValue, optAll, resolveGpuDetailsMode };
}

export const BASE_TRACE_CATEGORIES = [
  "devtools.timeline",
  "disabled-by-default-devtools.timeline",
  "benchmark",
  "blink",
  "blink.console",
  "blink.user_timing",
  "cc",
  "gpu",
  "viz",
  "v8.console",
  "renderer.scheduler",
];

export const GPU_DETAIL_TRACE_CATEGORIES = [
  "disabled-by-default-viz.gpu_composite_time",
];

export const DEEP_GPU_TRACE_CATEGORIES = [
  ...GPU_DETAIL_TRACE_CATEGORIES,
  "disabled-by-default-devtools.timeline.picture",
  "disabled-by-default-cc.debug",
  "disabled-by-default-cc.debug.display_items",
  "disabled-by-default-cc.debug.picture",
  "disabled-by-default-gpu.debug",
  "disabled-by-default-skia",
  "disabled-by-default-skia.gpu",
  "disabled-by-default-skia.gpu.cache",
  "disabled-by-default-viz.debug.overlay_planes",
  "disabled-by-default-viz.overdraw",
  "disabled-by-default-viz.quads",
  "disabled-by-default-viz.triangles",
];

export function buildTraceCategories(gpuDetailsMode = "off") {
  return [
    ...BASE_TRACE_CATEGORIES,
    ...(gpuDetailsMode === "light" ? GPU_DETAIL_TRACE_CATEGORIES : []),
    ...(gpuDetailsMode === "full" ? DEEP_GPU_TRACE_CATEGORIES : []),
  ].join(",");
}

export const EVENT_GROUPS = {
  style: ["UpdateLayoutTree", "RecalculateStyles"],
  layout: ["Layout"],
  prePaint: ["PrePaint"],
  paint: ["Paint"],
  raster: ["RasterTask", "ImageDecodeTask", "Decode Image"],
  script: ["FunctionCall", "EvaluateScript", "EventDispatch", "TimerFire", "FireAnimationFrame"],
  compositorMain: [
    "ProxyMain::BeginMainFrame",
    "WebFrameWidgetImpl::UpdateLifecycle",
    "PaintArtifactCompositor::Update",
    "Layerize",
    "Commit",
    "ProxyImpl::ReadyToCommit",
  ],
  compositorImpl: [
    "LayerTreeImpl::UpdateDrawProperties",
    "LayerTreeImpl::UpdateDrawProperties::CalculateDrawProperties",
    "draw_property_utils::ComputeDrawPropertiesOfVisibleLayers",
    "LayerTreeHostImpl::PrepareToDraw",
    "MainFrame.Draw",
    "SubmitCompositorFrame",
  ],
  gpuViz: [
    "Graphics.Pipeline",
    "DisplayScheduler::OnBeginFrameDeadline",
    "DisplayScheduler::DrawAndSwap",
    "Display::DrawAndSwap",
    "DirectRenderer::DrawFrame",
    "DirectRenderer::DrawRenderPass",
    "SoftwareRenderer::DoDrawQuad",
    "SkiaOutputSurfaceImplOnGpu::SwapBuffers",
  ],
};

export const EVENT_GROUP_PATTERNS = {
  gpuVizRenderPass: [
    /RenderPass/i,
    /CalculateRenderPass/i,
    /DrawFrame/i,
    /DrawAndSwap/i,
  ],
  gpuVizQuads: [
    /Quad/i,
    /AppendQuads/i,
  ],
  gpuVizTiles: [
    /Tile/i,
    /RasterTask/i,
    /RasterBuffer/i,
    /RasterSource/i,
    /PlaybackToMemory/i,
  ],
  gpuVizSkia: [
    /Skia/i,
    /GrContext/i,
    /Graphite/i,
  ],
  gpuVizGpuService: [
    /SwapBuffers/i,
    /CommandBuffer/i,
    /SharedImage/i,
    /Gpu/i,
    /Metal/i,
  ],
};

const EXACT_EVENT_GROUPS = new Map();
for (const [group, names] of Object.entries(EVENT_GROUPS)) {
  for (const name of names) {
    const groups = EXACT_EVENT_GROUPS.get(name) ?? [];
    groups.push(group);
    EXACT_EVENT_GROUPS.set(name, groups);
  }
}

export function allGroupNames() {
  return [...Object.keys(EVENT_GROUPS), ...Object.keys(EVENT_GROUP_PATTERNS)];
}

export function eventGroups(eventName) {
  const out = new Set(EXACT_EVENT_GROUPS.get(eventName) ?? []);
  for (const [group, patterns] of Object.entries(EVENT_GROUP_PATTERNS)) {
    if (patterns.some((pattern) => pattern.test(eventName))) out.add(group);
  }
  return [...out];
}

export function quantile(values, q) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  const index = (sorted.length - 1) * q;
  const lo = Math.floor(index);
  const hi = Math.ceil(index);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (index - lo);
}

export function findTraceMark(events, name) {
  return events.find((event) => event?.name === name && Number.isFinite(event?.args?.data?.startTime)) ??
    events.find((event) => event?.name === "TimeStamp" && event?.args?.data?.message === name);
}

export function frameIndexAt(frames, perfNow) {
  let lo = 0;
  let hi = frames.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const frame = frames[mid];
    if (perfNow < frame.start) hi = mid - 1;
    else if (perfNow > frame.end) lo = mid + 1;
    else return mid;
  }
  return -1;
}

export async function startTrace(cdp, categories) {
  const events = [];
  cdp.on("Tracing.dataCollected", (payload) => {
    if (Array.isArray(payload.value)) events.push(...payload.value);
  });
  await cdp.send("Performance.enable");
  await cdp.send("Tracing.start", {
    transferMode: "ReportEvents",
    categories,
  });
  return events;
}

export async function stopTrace(cdp, events) {
  const done = new Promise((resolveDone) => {
    cdp.once("Tracing.tracingComplete", resolveDone);
  });
  await cdp.send("Tracing.end");
  await done;
  return events;
}
