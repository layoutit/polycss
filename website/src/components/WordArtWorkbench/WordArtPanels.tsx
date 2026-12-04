import { useEffect, useMemo, useRef, useState } from "react";
import GUI from "lil-gui";
import type { FontEntry } from "@layoutit/polycss-fonts";
import { bezierToCss, parseBezier, TEXTURES, texUrl, type Bezier4 } from "./wordArtPresets";

export interface GuiValues {
  layered: boolean;
  profileMode: string; warp: string; bend: number;
  depth: number; letterSpacing: number; lineHeight: number; scaleX: number; scaleY: number;
  curveSegments: number; simplify: number; profileSegments: number; offset: number;
  perspective: boolean; zoom: number; spin: boolean;
  light: number; ambient: number; az: number; el: number; lightColor: string;
}

/** One coordinate of a cubic Bézier P0..P3 at parameter t. */
function cubicAt(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const m = 1 - t;
  return m * m * m * p0 + 3 * m * m * t * p1 + 3 * m * t * t * p2 + t * t * t * p3;
}

/**
 * Mount a draggable cubic-bezier editor (the CSS easing curve) into `parent`.
 * P0=(0,0) and P3=(1,1) are fixed; the two control handles drive `setB`.
 * Returns a `redraw()` to resync the SVG when the value changes elsewhere.
 */
function mountBezierEditor(parent: HTMLElement, getB: () => Bezier4, setB: (b: Bezier4) => void): () => void {
  const NS = "http://www.w3.org/2000/svg";
  const W = 220, H = 150, pad = 16;
  const X = (x: number) => pad + x * (W - 2 * pad);
  const Y = (y: number) => (H - pad) - y * (H - 2 * pad);
  const el = (n: string, a: Record<string, string>) => {
    const e = document.createElementNS(NS, n);
    for (const k in a) e.setAttribute(k, a[k]);
    return e;
  };
  const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, class: "wa-bez" });
  const frame = el("rect", { x: `${X(0)}`, y: `${Y(1)}`, width: `${W - 2 * pad}`, height: `${H - 2 * pad}`, class: "wa-bez__frame" });
  const diag = el("line", { x1: `${X(0)}`, y1: `${Y(0)}`, x2: `${X(1)}`, y2: `${Y(1)}`, class: "wa-bez__diag" });
  const l1 = el("line", { class: "wa-bez__leg" });
  const l2 = el("line", { class: "wa-bez__leg" });
  const curve = el("path", { class: "wa-bez__curve" });
  const h1 = el("circle", { r: "5", class: "wa-bez__h" });
  const h2 = el("circle", { r: "5", class: "wa-bez__h" });
  svg.append(frame, diag, l1, l2, curve, h1, h2);
  parent.appendChild(svg);

  let drawB: Bezier4 = getB();
  let active = 0;
  let timer = 0;
  const commit = (now: boolean) => {
    clearTimeout(timer);
    if (now) setB(drawB);
    else timer = window.setTimeout(() => setB(drawB), 130);
  };
  const render = () => {
    const [x1, y1, x2, y2] = drawB;
    let d = `M ${X(0)} ${Y(0)}`;
    for (let i = 1; i <= 24; i++) {
      const t = i / 24;
      d += ` L ${X(cubicAt(0, x1, x2, 1, t))} ${Y(cubicAt(0, y1, y2, 1, t))}`;
    }
    curve.setAttribute("d", d);
    l1.setAttribute("x1", `${X(0)}`); l1.setAttribute("y1", `${Y(0)}`); l1.setAttribute("x2", `${X(x1)}`); l1.setAttribute("y2", `${Y(y1)}`);
    l2.setAttribute("x1", `${X(1)}`); l2.setAttribute("y1", `${Y(1)}`); l2.setAttribute("x2", `${X(x2)}`); l2.setAttribute("y2", `${Y(y2)}`);
    h1.setAttribute("cx", `${X(x1)}`); h1.setAttribute("cy", `${Y(y1)}`);
    h2.setAttribute("cx", `${X(x2)}`); h2.setAttribute("cy", `${Y(y2)}`);
  };

  const toData = (ev: PointerEvent): [number, number] => {
    const r = svg.getBoundingClientRect();
    const x = (((ev.clientX - r.left) / r.width) * W - pad) / (W - 2 * pad);
    const y = ((H - pad) - ((ev.clientY - r.top) / r.height) * H) / (H - 2 * pad);
    return [Math.min(1, Math.max(0, x)), Math.min(1, Math.max(0, y))];
  };
  const move = (ev: PointerEvent) => {
    if (!active) return;
    const [x, y] = toData(ev);
    drawB = [...drawB] as Bezier4;
    if (active === 1) { drawB[0] = x; drawB[1] = y; } else { drawB[2] = x; drawB[3] = y; }
    render();
    commit(false);
  };
  const start = (handle: number, e: PointerEvent, target: SVGElement) => {
    active = handle;
    drawB = [...getB()] as Bezier4;
    target.setPointerCapture(e.pointerId);
  };
  h1.addEventListener("pointerdown", (e) => start(1, e as PointerEvent, h1 as SVGElement));
  h2.addEventListener("pointerdown", (e) => start(2, e as PointerEvent, h2 as SVGElement));
  svg.addEventListener("pointermove", move as EventListener);
  svg.addEventListener("pointerup", () => { if (active) { active = 0; commit(true); } });
  render();
  return () => { if (!active) drawB = getB(); render(); };
}

/** Right-hand lil-gui control panel themed to match `/gallery`. */
export function GuiPanel({
  id,
  className = "",
  values,
  set,
  onPreviewAxis,
  bezier,
  onBezier,
}: {
  id?: string;
  className?: string;
  values: GuiValues;
  set: (k: keyof GuiValues, v: number | string | boolean) => void;
  onPreviewAxis: (axis: "sx" | "sy" | "sz", ratio: number) => void;
  bezier: Bezier4;
  onBezier: (b: Bezier4) => void;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const valuesRef = useRef(values);
  valuesRef.current = values;
  const onPreviewAxisRef = useRef(onPreviewAxis);
  onPreviewAxisRef.current = onPreviewAxis;
  const previewDragRef = useRef(false);
  const cfgRef = useRef<GuiValues>({ ...values });
  const ctrlRef = useRef<Record<string, ReturnType<GUI["add"]>>>({});
  const bezierRef = useRef(bezier);
  const onBezierRef = useRef(onBezier);
  const bezUiRef = useRef<{ wrap: HTMLElement; input: HTMLInputElement; redraw: () => void } | null>(null);

  useEffect(() => {
    const cfg = cfgRef.current;
    const c = ctrlRef.current;
    const gui = new GUI({ container: hostRef.current!, title: "Settings", width: 300 });
    const on = (k: keyof GuiValues) => (v: number | string | boolean) => set(k, v);

    const previewAxis = (k: keyof GuiValues, axis: "sx" | "sy" | "sz") => (v: number | string | boolean) => {
      previewDragRef.current = true;
      const base = (valuesRef.current[k] as number) || 1;
      onPreviewAxisRef.current(axis, ((v as number) / base) || 1);
    };
    const bake = (k: keyof GuiValues) => (v: number | string | boolean) => {
      previewDragRef.current = false;
      set(k, v);
    };

    const shape = gui.addFolder("Shape");
    c.profileMode = shape.add(cfg, "profileMode", {
      "Flat (slab)": "flat",
      "Bevel": "bevel",
      "Round in": "round",
      "Round out": "roundup",
      "Custom curve": "custom",
    }).name("Profile").onChange(on("profileMode"));

    c.bezierText = shape.add({ _: "" }, "_").name("Curve");
    {
      const widget = c.bezierText.domElement.querySelector<HTMLElement>(".widget");
      const wrap = document.createElement("div");
      wrap.className = "wa-bezwrap";
      const input = document.createElement("input");
      if (widget) {
        widget.replaceChildren();
        input.type = "text";
        input.className = "wa-input wa-bezinput";
        input.spellcheck = false;
        input.addEventListener("change", () => {
          const parsed = parseBezier(input.value);
          if (parsed) onBezierRef.current(parsed);
        });
        widget.appendChild(input);
      }
      shape.domElement.querySelector(".children")?.appendChild(wrap);
      const redraw = mountBezierEditor(wrap, () => bezierRef.current, (b) => onBezierRef.current(b));
      bezUiRef.current = { wrap, input, redraw };
    }

    c.warp = shape.add(cfg, "warp", {
      None: "none", "Arch up": "arch", "Arch down": "archDown", "Arc (circle)": "arc",
      Wave: "wave", Bulge: "bulge", "Cone (taper)": "cone", "Slant up": "slantUp", "Slant down": "slantDown",
    }).name("Warp").onChange(on("warp"));
    c.bend = shape.add(cfg, "bend", 0, 1, 0.02).name("Bend").onFinishChange(on("bend"));

    const layout = gui.addFolder("Layout");
    c.depth = layout.add(cfg, "depth", 2, 80, 1).name("Depth").onChange(previewAxis("depth", "sz")).onFinishChange(bake("depth"));
    c.letterSpacing = layout.add(cfg, "letterSpacing", -20, 60, 1).name("Letter spacing").onFinishChange(on("letterSpacing"));
    c.lineHeight = layout.add(cfg, "lineHeight", 0.8, 2.5, 0.05).name("Line height").onFinishChange(on("lineHeight"));
    c.scaleX = layout.add(cfg, "scaleX", 40, 200, 1).name("Scale X").onChange(on("scaleX"));
    c.scaleY = layout.add(cfg, "scaleY", 40, 200, 1).name("Scale Y").onChange(on("scaleY"));
    c.curveSegments = layout.add(cfg, "curveSegments", 1, 12, 1).name("Curve segments").onFinishChange(on("curveSegments"));
    c.simplify = layout.add(cfg, "simplify", 0, 8, 0.5).name("Simplify").onFinishChange(on("simplify"));
    c.profileSegments = layout.add(cfg, "profileSegments", 2, 10, 1).name("Edge segments").onFinishChange(on("profileSegments"));
    c.offset = layout.add(cfg, "offset", 0, 32, 1).name("Layer offset").onFinishChange(on("offset"));
    c.layered = layout.add(cfg, "layered").name("Flat layers").onChange(on("layered"));

    const cam = gui.addFolder("Camera");
    c.perspective = cam.add(cfg, "perspective").name("Perspective").onChange(on("perspective"));
    c.zoom = cam.add(cfg, "zoom", 0.1, 6, 0.05).name("Zoom").onChange(on("zoom"));
    c.spin = cam.add(cfg, "spin").name("Auto-spin").onChange(on("spin"));

    const lighting = gui.addFolder("Lighting");
    c.light = lighting.add(cfg, "light", 0, 2, 0.05).name("Light").onChange(on("light"));
    c.ambient = lighting.add(cfg, "ambient", 0, 1, 0.05).name("Ambient").onChange(on("ambient"));
    c.az = lighting.add(cfg, "az", -90, 90, 1).name("Angle").onChange(on("az"));
    c.el = lighting.add(cfg, "el", 0, 90, 1).name("Elev.").onChange(on("el"));
    c.lightColor = lighting.addColor(cfg, "lightColor").name("Light color").onChange(on("lightColor"));

    return () => gui.destroy();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!previewDragRef.current) {
      Object.assign(cfgRef.current, values);
      for (const ctrl of Object.values(ctrlRef.current)) ctrl?.updateDisplay();
    }
    bezierRef.current = bezier;
    onBezierRef.current = onBezier;
    const isCustom = values.profileMode.startsWith("custom");
    ctrlRef.current.bend?.[values.warp !== "none" ? "show" : "hide"]();
    ctrlRef.current.profileSegments?.[(values.profileMode.startsWith("round") || isCustom) ? "show" : "hide"]();
    ctrlRef.current.bezierText?.[isCustom ? "show" : "hide"]();
    if (bezUiRef.current) {
      bezUiRef.current.wrap.style.display = isCustom ? "" : "none";
      bezUiRef.current.redraw();
      if (document.activeElement !== bezUiRef.current.input) bezUiRef.current.input.value = bezierToCss(bezier);
    }
  });

  return <div id={id} className={`wa-gui ${className}`} ref={hostRef} />;
}

export interface LeftValues {
  weight: number; italic: boolean; underline: boolean; strike: boolean;
  textCase: string; align: string; color: string; sideColor: string; backColor: string;
  fillType: string; gradA: string; gradB: string; gradAngle: number; image: string;
  faceTex: string; sideFill: string; sideTex: string; backFill: string; backTex: string;
  outlineOn: boolean; outlineColor: string; outlineWidth: number;
}

/** lil-gui typography + color panel for the left card. */
export function LeftGuiPanel({ values, set }: { values: LeftValues; set: (k: keyof LeftValues, v: number | string | boolean) => void }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const cfgRef = useRef<LeftValues>({ ...values });
  const ctrlRef = useRef<Record<string, ReturnType<GUI["add"]>>>({});
  const segRef = useRef<Record<string, (v: string) => void>>({});
  const texRef = useRef<Record<string, (v: string) => void>>({});
  const texWrapRef = useRef<Record<string, HTMLElement>>({});

  useEffect(() => {
    const cfg = cfgRef.current;
    const c = ctrlRef.current;
    const gui = new GUI({ container: hostRef.current!, title: "", width: 300 });
    const on = (k: keyof LeftValues) => (v: number | string | boolean) => set(k, v);

    const segmented = (folder: GUI, name: string, key: keyof LeftValues, options: [string, string, string][]) => {
      const ctrl = folder.add({ _: "" }, "_").name(name);
      const widget = ctrl.domElement.querySelector<HTMLElement>(".widget");
      if (!widget) return;
      widget.replaceChildren();
      widget.classList.add("wa-seg");
      const btns: Record<string, HTMLButtonElement> = {};
      for (const [value, label, title] of options) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.textContent = label;
        btn.title = title;
        btn.addEventListener("click", () => set(key, value));
        widget.appendChild(btn);
        btns[value] = btn;
      }
      segRef.current[key] = (v: string) => {
        for (const k in btns) btns[k].classList.toggle("is-on", k === v);
      };
    };

    const type = gui.addFolder("Type");
    c.weight = type.add(cfg, "weight", [100, 200, 300, 400, 500, 600, 700, 800, 900]).name("Weight").onChange(on("weight"));
    c.italic = type.add(cfg, "italic").name("Italic").onChange(on("italic"));
    c.underline = type.add(cfg, "underline").name("Underline").onChange(on("underline"));
    c.strike = type.add(cfg, "strike").name("Strikethrough").onChange(on("strike"));
    segmented(type, "Case", "textCase", [["as-typed", "Aa", "As typed"], ["upper", "AB", "UPPERCASE"], ["lower", "ab", "lowercase"], ["title", "Ab", "Title Case"]]);
    segmented(type, "Align", "align", [["left", "L", "Left"], ["center", "C", "Center"], ["right", "R", "Right"]]);

    const col = gui.addFolder("Color");
    const colChildren = col.domElement.querySelector(".children");

    const texGrid = (key: keyof LeftValues) => {
      const wrap = document.createElement("div");
      wrap.className = "wa-texrow";
      const grid = document.createElement("div");
      grid.className = "wa-texgrid";
      wrap.append(grid);
      const swatches: Record<string, HTMLButtonElement> = {};
      for (const t of TEXTURES) {
        const sw = document.createElement("button");
        sw.type = "button";
        sw.className = "wa-texgrid__sw";
        sw.title = t.label;
        sw.style.backgroundImage = `url(${texUrl(t.id)})`;
        sw.addEventListener("click", () => set(key, t.id));
        grid.appendChild(sw);
        swatches[t.id] = sw;
      }
      colChildren?.appendChild(wrap);
      texRef.current[key] = (v: string) => {
        for (const id in swatches) swatches[id].classList.toggle("is-on", id === v);
      };
      texWrapRef.current[key] = wrap;
    };

    c.fillType = col.add(cfg, "fillType", { Solid: "solid", Gradient: "gradient", Rainbow: "rainbow", Texture: "texture", Image: "image" }).name("Front").onChange(on("fillType"));
    c.color = col.addColor(cfg, "color").name("Color").onChange(on("color"));
    c.gradA = col.addColor(cfg, "gradA").name("Color A").onChange(on("gradA"));
    c.gradB = col.addColor(cfg, "gradB").name("Color B").onChange(on("gradB"));
    c.gradAngle = col.add(cfg, "gradAngle", 0, 360, 5).name("Angle").onChange(on("gradAngle"));
    c.image = col.add({ _: "" }, "_").name("Image");
    {
      const widget = c.image.domElement.querySelector<HTMLElement>(".widget");
      if (widget) {
        widget.replaceChildren();
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "wa-imgbtn";
        btn.textContent = "Choose image…";
        const input = document.createElement("input");
        input.type = "file";
        input.accept = "image/*";
        input.style.display = "none";
        btn.addEventListener("click", () => input.click());
        input.addEventListener("change", () => {
          const file = input.files?.[0];
          if (!file) return;
          const reader = new FileReader();
          reader.onload = () => set("image", String(reader.result));
          reader.readAsDataURL(file);
        });
        widget.append(btn, input);
      }
    }
    texGrid("faceTex");

    c.sideFill = col.add(cfg, "sideFill", { Solid: "solid", Texture: "texture", None: "none" }).name("Sides").onChange(on("sideFill"));
    c.sideColor = col.addColor(cfg, "sideColor").name("Color").onChange(on("sideColor"));
    texGrid("sideTex");

    c.backFill = col.add(cfg, "backFill", { Solid: "solid", Texture: "texture", None: "none" }).name("Back").onChange(on("backFill"));
    c.backColor = col.addColor(cfg, "backColor").name("Color").onChange(on("backColor"));
    texGrid("backTex");

    c.outlineOn = col.add(cfg, "outlineOn").name("Outline").onChange(on("outlineOn"));
    c.outlineColor = col.addColor(cfg, "outlineColor").name("Outline color").onChange(on("outlineColor"));
    c.outlineWidth = col.add(cfg, "outlineWidth", 0.5, 12, 0.5).name("Outline width").onChange(on("outlineWidth"));

    return () => gui.destroy();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    Object.assign(cfgRef.current, values);
    for (const ctrl of Object.values(ctrlRef.current)) ctrl?.updateDisplay();
    segRef.current.textCase?.(values.textCase);
    segRef.current.align?.(values.align);
    const grad = values.fillType === "gradient";
    ctrlRef.current.color?.[values.fillType === "solid" ? "show" : "hide"]();
    ctrlRef.current.gradA?.[grad ? "show" : "hide"]();
    ctrlRef.current.gradB?.[grad ? "show" : "hide"]();
    ctrlRef.current.gradAngle?.[grad || values.fillType === "rainbow" ? "show" : "hide"]();
    ctrlRef.current.image?.[values.fillType === "image" ? "show" : "hide"]();
    texWrapRef.current.faceTex?.style.setProperty("display", values.fillType === "texture" ? "" : "none");
    ctrlRef.current.sideColor?.[values.sideFill === "solid" ? "show" : "hide"]();
    texWrapRef.current.sideTex?.style.setProperty("display", values.sideFill === "texture" ? "" : "none");
    ctrlRef.current.backColor?.[values.backFill === "solid" ? "show" : "hide"]();
    texWrapRef.current.backTex?.style.setProperty("display", values.backFill === "texture" ? "" : "none");
    ctrlRef.current.outlineColor?.[values.outlineOn ? "show" : "hide"]();
    ctrlRef.current.outlineWidth?.[values.outlineOn ? "show" : "hide"]();
    texRef.current.faceTex?.(values.faceTex);
    texRef.current.sideTex?.(values.sideTex);
    texRef.current.backTex?.(values.backTex);
  });

  return <div className="wa-gui wa-gui--inline" ref={hostRef} />;
}

/** Searchable font dropdown — filters the catalog as you type. */
export function FontPicker({ catalog, value, onPick }: { catalog: FontEntry[]; value: string; onPick: (family: string) => void }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState(value);
  const wrapRef = useRef<HTMLDivElement>(null);
  useEffect(() => { setQuery(value); }, [value]);
  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (q ? catalog.filter((f) => f.family.toLowerCase().includes(q)) : catalog).slice(0, 80);
  }, [query, catalog]);
  useEffect(() => {
    const h = (e: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", h);
    return () => document.removeEventListener("pointerdown", h);
  }, []);
  return (
    <div className="wa-fontpick" ref={wrapRef}>
      <input
        className="wa-input"
        type="text"
        spellCheck={false}
        placeholder={catalog.length ? `search ${catalog.length} fonts…` : "loading…"}
        value={query}
        onFocus={() => setOpen(true)}
        onChange={(e) => { setQuery(e.target.value); setOpen(true); }}
      />
      {open && results.length > 0 && (
        <ul className="wa-fontpick__list">
          {results.map((f) => (
            <li
              key={f.id}
              className={`wa-fontpick__item ${f.family === value ? "is-active" : ""}`}
              onPointerDown={() => { onPick(f.family); setQuery(f.family); setOpen(false); }}
            >
              {f.family}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
