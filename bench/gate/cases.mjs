/**
 * Declarative visual-gate test matrices and frame-locked iframe driver HTML.
 */

export const DRIVER_HTML = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <style>
    html, body, iframe { margin: 0; padding: 0; width: 100%; height: 100%; border: 0; overflow: hidden; background: #0f141c; display: block; }
  </style>
</head>
<body>
  <iframe id="scene"></iframe>
  <script>
    const params = new URLSearchParams(location.search);
    const target = params.get("target") || "perf-vanilla.html";
    const frame = document.getElementById("scene");
    window.__driverReady = false;
    window.addEventListener("message", (e) => {
      if (e.data && e.data.kind === "ready") window.__driverReady = true;
    });
    window.__sendStep = (msgs) => {
      for (const m of msgs) frame.contentWindow.postMessage(m, "*");
    };
    frame.src = target;
  </script>
</body>
</html>`;

export function dirFromAzEl(azDeg, elDeg) {
  const az = (azDeg * Math.PI) / 180;
  const el = (elDeg * Math.PI) / 180;
  const cosEl = Math.cos(el);
  return [cosEl * Math.sin(az), cosEl * Math.cos(az), Math.sin(el)];
}

export function lerpHexColor(t) {
  // Smooth cycle across white -> pure red -> pure green -> pure blue -> white
  const stops = [
    [255, 255, 255],
    [255, 0, 0],
    [0, 255, 0],
    [0, 128, 255],
    [255, 255, 255],
  ];
  const scaled = Math.max(0, Math.min(1, t)) * (stops.length - 1);
  const idx = Math.min(stops.length - 2, Math.floor(scaled));
  const frac = scaled - idx;
  const a = stops[idx], b = stops[idx + 1];
  const hex = (v) => Math.round(v).toString(16).padStart(2, "0");
  return `#${hex(a[0] + (b[0] - a[0]) * frac)}${hex(a[1] + (b[1] - a[1]) * frac)}${hex(a[2] + (b[2] - a[2]) * frac)}`;
}

export const STRICT_CASES = [
  { id: "saucer-vanilla", title: "saucer vanilla dyn", page: "perf-vanilla.html", query: "mesh=saucer&mode=dynamic&motion=none&az=40&el=45&nohud=1" },
  { id: "saucer-html", title: "saucer html dyn", page: "perf-html.html", query: "mesh=saucer&mode=dynamic&motion=none&az=40&el=45&nohud=1" },
  { id: "saucer-all-s", title: "saucer all-s dyn", page: "perf-vanilla.html", query: "mesh=saucer&mode=dynamic&motion=none&az=40&el=45&disableStrategies=b,i,u&nohud=1", engines: ["chromium"] },
  { id: "chicken-all-s", title: "chicken all-s dyn", page: "perf-vanilla.html", query: "mesh=chicken&mode=dynamic&motion=none&az=0&el=45&disableStrategies=b,i,u&nohud=1" },
  { id: "chicken-az0", title: "chicken az=0 dyn", page: "perf-vanilla.html", query: "mesh=chicken&mode=dynamic&motion=none&az=0&el=45&nohud=1" },
  { id: "chicken-shadow-floor", title: "chicken shadow floor", page: "perf-vanilla.html", query: "mesh=chicken&mode=dynamic&motion=none&az=40&el=45&cs=1&fv=1&fr=1&nohud=1" },
  { id: "chicken-shadow-self", title: "chicken shadow self", page: "perf-vanilla.html", query: "mesh=chicken&mode=dynamic&motion=none&az=40&el=45&cs=1&ss=1&fv=1&fr=1&nohud=1" },
  { id: "synth-glass-dyn", title: "synth-glass translucent", page: "perf-vanilla.html", query: "mesh=synth-glass&mode=dynamic&motion=none&az=40&el=45&nohud=1" },
  { id: "rock1-az0", title: "rock1 tex az=0 dyn", page: "perf-vanilla.html", query: "mesh=rock1&mode=dynamic&motion=none&az=0&el=45&nohud=1" },
  { id: "coliseum-no-i", title: "coliseum no-i dyn", page: "perf-vanilla.html", query: "mesh=coliseum&mode=dynamic&motion=none&az=40&el=45&disableStrategies=i&nohud=1" },
  { id: "treasure-top", title: "treasure vox top", page: "perf-vanilla.html", query: "mesh=treasure&mode=baked&motion=none&rotX=65&rotY=45&nohud=1" },
  { id: "treasure-bottom", title: "treasure vox bot", page: "perf-vanilla.html", query: "mesh=treasure&mode=baked&motion=none&rotX=120&rotY=45&nohud=1" },
];

// HEAD internal equivalence cases: zero committed PNG baselines, zero worktrees.
// Compares vanilla vs html/react/vue, default strategies vs all-s fallback, and
// vanilla dynamic vs baked colored light on the same scene.
export const PARITY_CASES = [
  {
    id: "parity-saucer-html",
    title: "saucer vanilla vs html",
    labelA: "Vanilla",
    pageA: "perf-vanilla.html",
    queryA: "mesh=saucer&mode=dynamic&motion=none&az=40&el=45&nohud=1",
    labelB: "HTML",
    pageB: "perf-html.html",
    queryB: "mesh=saucer&mode=dynamic&motion=none&az=40&el=45&nohud=1",
    maxMismatchPx: 0,
    strict: true,
  },
  {
    id: "parity-saucer-react",
    title: "saucer vanilla vs react",
    labelA: "Vanilla",
    pageA: "perf-vanilla.html",
    queryA: "mesh=saucer&mode=dynamic&motion=none&az=40&el=45&nohud=1",
    labelB: "React",
    pageB: "perf-react.html",
    queryB: "mesh=saucer&mode=dynamic&motion=none&az=40&el=45&nohud=1",
    maxMismatchPx: 0,
    strict: true,
  },
  {
    id: "parity-saucer-vue",
    title: "saucer vanilla vs vue",
    labelA: "Vanilla",
    pageA: "perf-vanilla.html",
    queryA: "mesh=saucer&mode=dynamic&motion=none&az=40&el=45&nohud=1",
    labelB: "Vue",
    pageB: "perf-vue.html",
    queryB: "mesh=saucer&mode=dynamic&motion=none&az=40&el=45&nohud=1",
    maxMismatchPx: 0,
    strict: true,
  },
  {
    id: "parity-react-vs-vue-saucer",
    title: "saucer react vs vue",
    labelA: "React",
    pageA: "perf-react.html",
    queryA: "mesh=saucer&mode=dynamic&motion=none&az=40&el=45&nohud=1",
    labelB: "Vue",
    pageB: "perf-vue.html",
    queryB: "mesh=saucer&mode=dynamic&motion=none&az=40&el=45&nohud=1",
    maxMismatchPx: 0,
    strict: true,
  },
  {
    id: "parity-chicken-rot-react",
    title: "rotated chicken vanilla vs react",
    labelA: "Vanilla",
    pageA: "perf-vanilla.html",
    queryA: "mesh=chicken&mode=dynamic&motion=none&az=40&el=35&orx=25&ory=50&orz=15&nohud=1",
    labelB: "React",
    pageB: "perf-react.html",
    queryB: "mesh=chicken&mode=dynamic&motion=none&az=40&el=35&orx=25&ory=50&orz=15&nohud=1",
    maxMismatchPx: 0,
    strict: true,
  },
  {
    id: "parity-chicken-rot-vue",
    title: "rotated chicken vanilla vs vue",
    labelA: "Vanilla",
    pageA: "perf-vanilla.html",
    queryA: "mesh=chicken&mode=dynamic&motion=none&az=40&el=35&orx=25&ory=50&orz=15&nohud=1",
    labelB: "Vue",
    pageB: "perf-vue.html",
    queryB: "mesh=chicken&mode=dynamic&motion=none&az=40&el=35&orx=25&ory=50&orz=15&nohud=1",
    maxMismatchPx: 0,
    strict: true,
  },
  {
    id: "parity-chicken-rot-react-vs-vue",
    title: "rotated chicken react vs vue",
    labelA: "React",
    pageA: "perf-react.html",
    queryA: "mesh=chicken&mode=dynamic&motion=none&az=40&el=35&orx=25&ory=50&orz=15&nohud=1",
    labelB: "Vue",
    pageB: "perf-vue.html",
    queryB: "mesh=chicken&mode=dynamic&motion=none&az=40&el=35&orx=25&ory=50&orz=15&nohud=1",
    maxMismatchPx: 0,
    strict: true,
  },
  {
    id: "parity-rock1-react",
    title: "rock1 tex vanilla vs react",
    labelA: "Vanilla",
    pageA: "perf-vanilla.html",
    queryA: "mesh=rock1&mode=dynamic&motion=none&az=0&el=45&nohud=1",
    labelB: "React",
    pageB: "perf-react.html",
    queryB: "mesh=rock1&mode=dynamic&motion=none&az=0&el=45&nohud=1",
    maxMismatchPx: 0,
    strict: true,
  },
  {
    id: "parity-rock1-vue",
    title: "rock1 tex vanilla vs vue",
    labelA: "Vanilla",
    pageA: "perf-vanilla.html",
    queryA: "mesh=rock1&mode=dynamic&motion=none&az=0&el=45&nohud=1",
    labelB: "Vue",
    pageB: "perf-vue.html",
    queryB: "mesh=rock1&mode=dynamic&motion=none&az=0&el=45&nohud=1",
    maxMismatchPx: 0,
    strict: true,
  },
  {
    id: "parity-shadow-react",
    title: "shadow floor vanilla vs react",
    labelA: "Vanilla",
    pageA: "perf-vanilla.html",
    queryA: "mesh=chicken&mode=dynamic&motion=none&az=40&el=45&cs=1&fv=1&fr=1&nohud=1",
    labelB: "React",
    pageB: "perf-react.html",
    queryB: "mesh=chicken&mode=dynamic&motion=none&az=40&el=45&cs=1&fv=1&fr=1&nohud=1",
    maxMismatchPx: 0,
    strict: true,
  },
  {
    id: "parity-shadow-vue",
    title: "shadow floor vanilla vs vue",
    labelA: "Vanilla",
    pageA: "perf-vanilla.html",
    queryA: "mesh=chicken&mode=dynamic&motion=none&az=40&el=45&cs=1&fv=1&fr=1&nohud=1",
    labelB: "Vue",
    pageB: "perf-vue.html",
    queryB: "mesh=chicken&mode=dynamic&motion=none&az=40&el=45&cs=1&fv=1&fr=1&nohud=1",
    maxMismatchPx: 0,
    strict: true,
  },
  {
    id: "parity-shadow-react-vs-vue",
    title: "shadow floor react vs vue",
    labelA: "React",
    pageA: "perf-react.html",
    queryA: "mesh=chicken&mode=dynamic&motion=none&az=40&el=45&cs=1&fv=1&fr=1&nohud=1",
    labelB: "Vue",
    pageB: "perf-vue.html",
    queryB: "mesh=chicken&mode=dynamic&motion=none&az=40&el=45&cs=1&fv=1&fr=1&nohud=1",
    maxMismatchPx: 0,
    strict: true,
  },
  {
    id: "parity-glass-react",
    title: "synth-glass vanilla vs react",
    labelA: "Vanilla",
    pageA: "perf-vanilla.html",
    queryA: "mesh=synth-glass&mode=dynamic&motion=none&az=40&el=45&nohud=1",
    labelB: "React",
    pageB: "perf-react.html",
    queryB: "mesh=synth-glass&mode=dynamic&motion=none&az=40&el=45&nohud=1",
    maxMismatchPx: 0,
    strict: true,
  },
  {
    id: "parity-glass-vue",
    title: "synth-glass vanilla vs vue",
    labelA: "Vanilla",
    pageA: "perf-vanilla.html",
    queryA: "mesh=synth-glass&mode=dynamic&motion=none&az=40&el=45&nohud=1",
    labelB: "Vue",
    pageB: "perf-vue.html",
    queryB: "mesh=synth-glass&mode=dynamic&motion=none&az=40&el=45&nohud=1",
    maxMismatchPx: 0,
    strict: true,
  },
  {
    id: "parity-strategy-chicken",
    title: "chicken default vs all-s",
    labelA: "Default",
    pageA: "perf-vanilla.html",
    queryA: "mesh=chicken&mode=dynamic&motion=none&az=0&el=45&nohud=1",
    labelB: "All-S",
    pageB: "perf-vanilla.html",
    queryB: "mesh=chicken&mode=dynamic&motion=none&az=0&el=45&disableStrategies=b,i,u&nohud=1",
    maxMismatchPx: { chromium: 950, firefox: 2000 },
    allowTagShift: true,
  },
  {
    // Dynamic mode uses LAMBERT_BUCKET_PRECISION = 0.1 normal bucketing in the
    // shared runtime; under 3x intensity with zero ambient, 2 grazing comb
    // triangles diverge from exact baked shading by ~188–217 px (0.07–0.08%).
    id: "parity-dyn-vs-baked-react",
    title: "chicken red dyn vs baked (react)",
    labelA: "Dynamic",
    pageA: "perf-react.html",
    queryA: "mesh=chicken&mode=dynamic&motion=none&az=0&el=45&dc=%23ff0000&di=3&ac=%23000000&ai=0&nohud=1",
    labelB: "Baked",
    pageB: "perf-react.html",
    queryB: "mesh=chicken&mode=baked&motion=none&az=0&el=45&dc=%23ff0000&di=3&ac=%23000000&ai=0&nohud=1",
    maxMismatchPx: { chromium: 250, firefox: 300 },
    allowTagShift: true,
  },
];

export const ORACLE_CASES = [
  {
    id: "oracle-chicken-white",
    title: "chicken white light (react)",
    page: "perf-react.html",
    dynQuery: "mesh=chicken&mode=dynamic&motion=none&az=0&el=45&nohud=1",
    bakedQuery: "mesh=chicken&mode=baked&motion=none&az=0&el=45&nohud=1",
  },
  {
    id: "oracle-chicken-red-light",
    title: "chicken #ff0000 light i=3 (react)",
    page: "perf-react.html",
    dynQuery: "mesh=chicken&mode=dynamic&motion=none&az=0&el=45&dc=%23ff0000&di=3&ac=%23000000&ai=0&nohud=1",
    bakedQuery: "mesh=chicken&mode=baked&motion=none&az=0&el=45&dc=%23ff0000&di=3&ac=%23000000&ai=0&nohud=1",
  },
  {
    id: "oracle-chicken-rotated-react",
    title: "rotated chicken (react)",
    page: "perf-react.html",
    dynQuery: "mesh=chicken&mode=dynamic&motion=none&az=40&el=35&orx=25&ory=50&orz=15&nohud=1",
    bakedQuery: "mesh=chicken&mode=baked&motion=none&az=40&el=35&orx=25&ory=50&orz=15&nohud=1",
  },
  {
    id: "oracle-chicken-rotated-vue",
    title: "rotated chicken (vue)",
    page: "perf-vue.html",
    dynQuery: "mesh=chicken&mode=dynamic&motion=none&az=40&el=35&orx=25&ory=50&orz=15&nohud=1",
    bakedQuery: "mesh=chicken&mode=baked&motion=none&az=40&el=35&orx=25&ory=50&orz=15&nohud=1",
  },
  {
    id: "oracle-saucer-white",
    title: "saucer white light (react)",
    page: "perf-react.html",
    dynQuery: "mesh=saucer&mode=dynamic&motion=none&az=40&el=45&nohud=1",
    bakedQuery: "mesh=saucer&mode=baked&motion=none&az=40&el=45&nohud=1",
  },
];

export const VIDEO_STRICT_CASES = [
  {
    id: "video-saucer-light",
    title: "saucer 360 light",
    page: "perf-vanilla.html",
    query: "mesh=saucer&mode=dynamic&motion=none&az=0&el=45&nohud=1",
    frame(k, n) {
      const az = (k / n) * 360;
      const el = 45 + 25 * Math.sin((k / n) * Math.PI * 2);
      return {
        tag: `az=${az.toFixed(0)} el=${el.toFixed(0)}`,
        msgs: [{ kind: "set-light", dir: dirFromAzEl(az, el), intensity: 1, color: "#ffffff" }],
      };
    },
  },
  {
    id: "video-saucer-camera",
    title: "saucer 360 camera",
    page: "perf-vanilla.html",
    query: "mesh=saucer&mode=dynamic&motion=none&az=40&el=45&nohud=1",
    frame(k, n) {
      const rotY = (k / n) * 360;
      const rotX = 60 + 25 * Math.sin((k / n) * Math.PI * 2);
      return {
        tag: `rx=${rotX.toFixed(0)} ry=${rotY.toFixed(0)}`,
        msgs: [{ kind: "set-camera", rotX, rotY }],
      };
    },
  },
  {
    id: "video-coliseum-orbit",
    title: "coliseum no-i orbit",
    page: "perf-vanilla.html",
    query: "mesh=coliseum&mode=dynamic&motion=none&az=40&el=45&disableStrategies=i&nohud=1",
    frame(k, n) {
      const rotY = (k / n) * 360;
      const az = (40 + (k / n) * 360) % 360;
      return {
        tag: `ry=${rotY.toFixed(0)} az=${az.toFixed(0)}`,
        msgs: [
          { kind: "set-camera", rotX: 65, rotY },
          { kind: "set-light", dir: dirFromAzEl(az, 45), intensity: 1, color: "#ffffff" },
        ],
      };
    },
  },
  {
    id: "video-rock1-light",
    title: "rock1 tex 360 light",
    page: "perf-vanilla.html",
    query: "mesh=rock1&mode=dynamic&motion=none&az=0&el=45&nohud=1",
    frame(k, n) {
      const az = (k / n) * 360;
      return {
        tag: `az=${az.toFixed(0)}`,
        msgs: [{ kind: "set-light", dir: dirFromAzEl(az, 45), intensity: 1, color: "#ffffff" }],
      };
    },
  },
  {
    id: "video-treasure-camera",
    title: "treasure vox 360 cam",
    page: "perf-vanilla.html",
    query: "mesh=treasure&mode=baked&motion=none&rotX=65&rotY=45&nohud=1",
    frame(k, n) {
      const rotY = (k / n) * 360;
      const rotX = 85 + 50 * Math.sin((k / n) * Math.PI * 2);
      return {
        tag: `rx=${rotX.toFixed(0)} ry=${rotY.toFixed(0)}`,
        msgs: [{ kind: "set-camera", rotX, rotY }],
      };
    },
  },
];

export const VIDEO_ORACLE_CASES = [
  {
    id: "video-oracle-saucer-light",
    title: "saucer 360 light (react)",
    page: "perf-react.html",
    bakedPage: "perf-react.html",
    dynQuery: "mesh=saucer&mode=dynamic&motion=none&az=0&el=45&nohud=1",
    bakedBaseQuery: "mesh=saucer&mode=baked&motion=none&nohud=1",
    frame(k, n) {
      const az = (k / n) * 360;
      const el = 45 + 25 * Math.sin((k / n) * Math.PI * 2);
      const dir = dirFromAzEl(az, el);
      return {
        tag: `az=${az.toFixed(0)} el=${el.toFixed(0)}`,
        msgs: [{ kind: "set-light", dir, intensity: 1, color: "#ffffff" }],
        bakedExtra: `dx=${dir[0].toFixed(5)}&dy=${dir[1].toFixed(5)}&dz=${dir[2].toFixed(5)}&di=1&dc=%23ffffff`,
      };
    },
  },
  {
    id: "video-oracle-chicken-color",
    title: "chicken 360 color",
    page: "perf-react.html",
    bakedPage: "perf-react.html",
    dynQuery: "mesh=chicken&mode=dynamic&motion=none&az=0&el=45&di=2.5&ai=0.1&nohud=1",
    bakedBaseQuery: "mesh=chicken&mode=baked&motion=none&nohud=1",
    frame(k, n) {
      const t = k / n;
      const az = t * 360;
      const dir = dirFromAzEl(az, 40);
      const color = lerpHexColor(t);
      return {
        tag: `az=${az.toFixed(0)} ${color}`,
        msgs: [
          { kind: "set-light", dir, intensity: 2.5, color },
          { kind: "set-ambient", intensity: 0.1, color: "#ffffff" },
        ],
        bakedExtra: `dx=${dir[0].toFixed(5)}&dy=${dir[1].toFixed(5)}&dz=${dir[2].toFixed(5)}&di=2.5&dc=${encodeURIComponent(color)}&ai=0.1&ac=%23ffffff`,
      };
    },
  },
  {
    id: "video-oracle-chicken-tumble-react",
    title: "chicken 360 tumble (react)",
    page: "perf-react.html",
    bakedPage: "perf-react.html",
    dynQuery: "mesh=chicken&mode=dynamic&motion=none&az=40&el=35&nohud=1",
    bakedBaseQuery: "mesh=chicken&mode=baked&motion=none&az=40&el=35&nohud=1",
    frame(k, n) {
      const t = k / n;
      const rx = 25 * Math.sin(t * Math.PI * 2);
      const ry = t * 360;
      const rz = 20 * Math.cos(t * Math.PI * 2);
      return {
        tag: `r=[${rx.toFixed(0)},${ry.toFixed(0)},${rz.toFixed(0)}]`,
        msgs: [{ kind: "set-object", rotation: [rx, ry, rz] }],
        bakedExtra: `orx=${rx.toFixed(3)}&ory=${ry.toFixed(3)}&orz=${rz.toFixed(3)}`,
      };
    },
  },
  {
    id: "video-oracle-chicken-tumble-vue",
    title: "chicken 360 tumble (vue)",
    page: "perf-vue.html",
    bakedPage: "perf-vue.html",
    dynQuery: "mesh=chicken&mode=dynamic&motion=none&az=40&el=35&nohud=1",
    bakedBaseQuery: "mesh=chicken&mode=baked&motion=none&az=40&el=35&nohud=1",
    frame(k, n) {
      const t = k / n;
      const rx = 25 * Math.sin(t * Math.PI * 2);
      const ry = t * 360;
      const rz = 20 * Math.cos(t * Math.PI * 2);
      return {
        tag: `r=[${rx.toFixed(0)},${ry.toFixed(0)},${rz.toFixed(0)}]`,
        msgs: [{ kind: "set-object", rotation: [rx, ry, rz] }],
        bakedExtra: `orx=${rx.toFixed(3)}&ory=${ry.toFixed(3)}&orz=${rz.toFixed(3)}`,
      };
    },
  },
];
