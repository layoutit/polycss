import { useEffect, useMemo, useState } from "react";
import type { Polygon, Vec3 } from "@layoutit/polycss-react";
import { exportPolySceneSnapshot } from "@layoutit/polycss";
import { StatsOverlay } from "../StatsOverlay";
import { openCodePen } from "../helpers/codePen";
import {
  composeText,
  listGoogleFonts,
  loadFont,
  loadGoogleFont,
  resolveFace,
  pickWeight,
  type BackFace,
  type ExtrudeProfile,
  type Face,
  type FaceFillSpec,
  type FontEntry,
  type ParsedFont,
  type Profile,
  type WarpShape,
} from "@layoutit/polycss-fonts";
import {
  PRESETS,
  applyCase,
  readable,
  texUrl,
  type Align,
  type Bezier4,
  type FaceFill,
  type FillType,
  type Preset,
} from "./wordArtPresets";
import { Stage } from "./WordArtStage";
import { FontPicker, GuiPanel, LeftGuiPanel, type GuiValues, type LeftValues } from "./WordArtPanels";
import "./wordart.css";

// All controls persist to the URL query string so any look is a shareable link.
const URL_SEARCH = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : new URLSearchParams();
const qs = (k: string, d: string) => URL_SEARCH.get(k) ?? d;
const qn = (k: string, d: number) => (URL_SEARCH.has(k) ? Number(URL_SEARCH.get(k)) : d);
const qb = (k: string, d: boolean) => (URL_SEARCH.has(k) ? URL_SEARCH.get(k) === "1" : d);

export function WordArtWorkbench() {
  const [font, setFont] = useState<ParsedFont | null>(null);
  const [catalog, setCatalog] = useState<FontEntry[]>([]);
  const [entry, setEntry] = useState<FontEntry | null>(null);
  const [familyInput, setFamilyInput] = useState(() => qs("font", ""));
  const [weight, setWeight] = useState(() => qn("weight", 700));
  const [italic, setItalic] = useState(() => qb("italic", false));
  const [status, setStatus] = useState("");

  const [text, setText] = useState(() => qs("text", "Poly\nCSS"));
  const [textCase, setTextCase] = useState<"as-typed" | "upper" | "lower" | "title">(() => qs("case", "as-typed") as "as-typed");
  const [scaleX, setScaleX] = useState(() => qn("sx", 100));
  const [scaleY, setScaleY] = useState(() => qn("sy", 100));
  const [profile, setProfile] = useState<ExtrudeProfile>(() => qs("profile", "bevel") as ExtrudeProfile);
  const [roundConvex, setRoundConvex] = useState(() => qb("rconv", false));
  const [bezier, setBezier] = useState<Bezier4>(() => {
    const p = qs("bez", "").split(",").map(Number);
    return p.length === 4 && p.every((n) => !Number.isNaN(n)) ? (p as Bezier4) : [0.3, 0.9, 0.7, 0.1];
  });
  const [depth, setDepth] = useState(() => qn("depth", 26));
  const [letterSpacing, setLetterSpacing] = useState(() => qn("ls", 0));
  const [lineHeight, setLineHeight] = useState(() => qn("lh", 1.15));
  const [align, setAlign] = useState<Align>(() => qs("align", "center") as Align);
  const [underline, setUnderline] = useState(() => qb("ul", false));
  const [strike, setStrike] = useState(() => qb("st", false));
  const [color, setColor] = useState(() => qs("color", "#d4a82a"));
  const [sideColor, setSideColor] = useState(() => qs("side", "#7c5e16"));
  const [backColor, setBackColor] = useState(() => qs("back", "#7c5e16"));
  const [offset, setOffset] = useState(() => qn("offset", 0));
  const [curveSegments, setCurveSegments] = useState(() => qn("curve", 4));
  const [simplify, setSimplify] = useState(() => qn("simplify", 2));
  const [profileSegments, setProfileSegments] = useState(() => qn("edge", 3));
  const [warpShape, setWarpShape] = useState<WarpShape>(() => qs("warp", "none") as WarpShape);
  const [warpAmount, setWarpAmount] = useState(() => qn("bend", 0.5));
  const [spin, setSpin] = useState(() => qb("spin", true));
  const [fillType, setFillType] = useState<FillType>(() => qs("fill", "solid") as FillType);
  const [gradA, setGradA] = useState(() => qs("ga", "#ffd23f"));
  const [gradB, setGradB] = useState(() => qs("gb", "#ff5e3a"));
  const [gradAngle, setGradAngle] = useState(() => qn("gang", 270));
  const [fillImage, setFillImage] = useState("");
  const [faceTex, setFaceTex] = useState(() => qs("ftex", "dirt"));
  const [sideFill, setSideFill] = useState<FaceFill>(() => qs("sfill", "solid") as FaceFill);
  const [sideTex, setSideTex] = useState(() => qs("stex", "dirt"));
  const [backFill, setBackFill] = useState<FaceFill>(() => qs("bfill", "solid") as FaceFill);
  const [backTex, setBackTex] = useState(() => qs("btex", "dirt"));
  const [outlineOn, setOutlineOn] = useState(() => qb("ol", false));
  const [outlineColor, setOutlineColor] = useState(() => qs("olc", "#1a1a2e"));
  const [outlineWidth, setOutlineWidth] = useState(() => qn("olw", 3));
  const [layered, setLayered] = useState(() => qb("layer", false));
  const [perspective, setPerspective] = useState(() => qb("persp", true));
  const [zoomScale, setZoomScale] = useState(() => qn("zoom", 1));
  const [lightIntensity, setLightIntensity] = useState(() => qn("li", 0.95));
  const [ambient, setAmbient] = useState(() => qn("amb", 0.5));
  const [lightColor, setLightColor] = useState(() => qs("lc", "#ffffff"));
  const [lightAz, setLightAz] = useState(() => qn("laz", -25));
  const [lightEl, setLightEl] = useState(() => qn("lel", 45));
  const [activePreset, setActivePreset] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [mobilePanel, setMobilePanel] = useState<"style" | "controls" | null>(null);

  const handleCodePen = async () => {
    const el = document.querySelector<HTMLElement>(".wa-stage .polycss-camera")
      ?? document.querySelector<HTMLElement>(".wa-stage .polycss-scene");
    if (!el || exporting) return;
    setExporting(true);
    try {
      const html = await exportPolySceneSnapshot(el);
      openCodePen(html, `PolyCSS WordArt — ${text.replace(/\n/g, " ")}`);
    } catch (e) {
      setStatus(`CodePen export failed: ${(e as Error).message}`);
    } finally {
      setExporting(false);
    }
  };

  useEffect(() => {
    if (!mobilePanel) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setMobilePanel(null); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mobilePanel]);

  useEffect(() => {
    loadFont("/fonts/default.ttf").then(setFont).catch((e) => setStatus(String(e)));
    listGoogleFonts()
      .then((c) => {
        setCatalog(c);
        const wanted = qs("font", "").trim().toLowerCase();
        if (wanted) {
          const f = c.find((e) => e.family.toLowerCase() === wanted);
          if (f) setEntry(f);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    const p = new URLSearchParams();
    const ss = (k: string, v: string, d: string) => { if (v !== d) p.set(k, v); };
    const sn = (k: string, v: number, d: number) => { if (v !== d) p.set(k, String(v)); };
    p.set("text", text);
    if (entry) p.set("font", entry.family);
    sn("weight", weight, 700);
    if (italic) p.set("italic", "1");
    ss("case", textCase, "as-typed");
    sn("sx", scaleX, 100);
    sn("sy", scaleY, 100);
    ss("profile", profile, "bevel");
    if (roundConvex) p.set("rconv", "1");
    if (profile === "custom") p.set("bez", bezier.map((n) => +n.toFixed(3)).join(","));
    sn("depth", depth, 26);
    sn("ls", letterSpacing, 0);
    sn("lh", lineHeight, 1.15);
    ss("align", align, "center");
    if (underline) p.set("ul", "1");
    if (strike) p.set("st", "1");
    ss("color", color, "#d4a82a");
    ss("side", sideColor, "#7c5e16");
    ss("back", backColor, "#7c5e16");
    sn("offset", offset, 0);
    sn("curve", curveSegments, 1);
    sn("simplify", simplify, 2);
    sn("edge", profileSegments, 3);
    ss("warp", warpShape, "none");
    sn("bend", warpAmount, 0.5);
    if (!spin) p.set("spin", "0");
    if (!perspective) p.set("persp", "0");
    sn("zoom", zoomScale, 1);
    sn("li", lightIntensity, 0.95);
    sn("amb", ambient, 0.5);
    ss("lc", lightColor, "#ffffff");
    sn("laz", lightAz, -25);
    sn("lel", lightEl, 45);
    ss("fill", fillType, "solid");
    ss("ga", gradA, "#ffd23f");
    ss("gb", gradB, "#ff5e3a");
    sn("gang", gradAngle, 270);
    ss("ftex", faceTex, "dirt");
    ss("sfill", sideFill, "solid");
    ss("stex", sideTex, "dirt");
    ss("bfill", backFill, "solid");
    ss("btex", backTex, "dirt");
    if (outlineOn) p.set("ol", "1");
    ss("olc", outlineColor, "#1a1a2e");
    sn("olw", outlineWidth, 3);
    if (layered) p.set("layer", "1");
    const search = p.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${search ? `?${search}` : ""}${window.location.hash}`);
  }, [text, entry, weight, italic, textCase, scaleX, scaleY, profile, depth, letterSpacing, lineHeight, align, underline, strike, color, sideColor, backColor, offset, curveSegments, simplify, profileSegments, warpShape, warpAmount, spin, perspective, zoomScale, lightIntensity, ambient, lightColor, lightAz, lightEl, roundConvex, bezier, fillType, gradA, gradB, gradAngle, faceTex, sideFill, sideTex, backFill, backTex, outlineOn, outlineColor, outlineWidth, layered]);

  useEffect(() => {
    if (!entry) return;
    let alive = true;
    setStatus(`loading ${entry.family}…`);
    loadGoogleFont(entry, weight, italic ? "italic" : "normal")
      .then((f) => {
        if (alive) {
          setFont(f);
          setStatus(`${entry.family} ${weight}${italic ? " italic" : ""}`);
        }
      })
      .catch((e) => alive && setStatus(`couldn't load ${entry.family}: ${e}`));
    return () => {
      alive = false;
    };
  }, [entry, weight, italic]);

  const TILE = 52;
  const frontKey = `${fillType}:${gradA}:${gradB}:${gradAngle}:${faceTex}:${color}:${fillImage.slice(0, 40)}`;
  const front = useMemo<Face>(() => {
    const spec: FaceFillSpec =
      fillType === "gradient" ? { kind: "gradient", color, from: gradA, to: gradB, angle: gradAngle }
      : fillType === "rainbow" ? { kind: "rainbow", color, angle: gradAngle }
      : fillType === "texture" ? { kind: "texture", color, url: texUrl(faceTex), tile: TILE }
      : fillType === "image" ? { kind: "image", color, src: fillImage }
      : { kind: "solid", color };
    return resolveFace(spec);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frontKey]);

  const polygons = useMemo<Polygon[]>(() => {
    if (!font) return [];
    const sides: Face | false =
      sideFill === "texture" ? resolveFace({ kind: "texture", color: sideColor, url: texUrl(sideTex), tile: TILE })
      : sideFill === "solid" ? { color: sideColor }
      : false;
    const back: BackFace | false =
      backFill === "texture" ? resolveFace({ kind: "texture", color: backColor, url: texUrl(backTex), tile: TILE })
      : backFill === "solid" ? { color: backColor }
      : false;
    if (back !== false && layered) back.offset = [offset || 12, -(offset || 12)];

    const profileObj: Profile =
      profile === "flat" ? "flat"
      : profile === "custom" ? { curve: bezier, segments: profileSegments }
      : { edge: profile, raised: roundConvex, segments: profileSegments };

    return composeText(font, applyCase(text, textCase), {
      size: 100,
      depth: layered ? 0 : depth,
      profile: profileObj,
      letterSpacing,
      lineHeight,
      align,
      underline,
      strike,
      curveSteps: curveSegments,
      simplify,
      warp: { shape: warpShape, amount: warpAmount },
      faces: { front, sides, back },
      outline: outlineOn ? { color: outlineColor, width: outlineWidth } : undefined,
    });
  }, [font, text, textCase, depth, profile, roundConvex, bezier, letterSpacing, lineHeight, align, underline, strike, sideColor, backColor, offset, curveSegments, simplify, profileSegments, warpShape, warpAmount, front, fillType, backFill, backTex, sideFill, sideTex, outlineOn, outlineColor, outlineWidth, layered]);

  const [preview, setPreview] = useState<{ sx: number; sy: number; sz: number }>({ sx: 1, sy: 1, sz: 1 });

  const lightDir = useMemo<Vec3>(() => {
    const a = (lightAz * Math.PI) / 180;
    const e = (lightEl * Math.PI) / 180;
    return [Math.sin(e), Math.sin(a) * Math.cos(e), -Math.max(0.25, Math.cos(e))];
  }, [lightAz, lightEl]);

  function pickFamily(value: string) {
    setFamilyInput(value);
    const f = catalog.find((e) => e.family.toLowerCase() === value.trim().toLowerCase());
    if (f) {
      setEntry(f);
      setWeight(pickWeight(f, weight));
    }
  }

  function applyPreset(p: Preset) {
    setProfile(p.profile);
    setDepth(p.depth);
    setColor(p.color);
    setSideColor(p.sideColor);
    setBackColor(p.backColor ?? p.color);
    setOffset(p.offset ?? 0);
    setWarpShape(p.warp?.shape ?? "none");
    setWarpAmount(p.warp?.amount ?? 0.5);
    setFillType(p.fill ?? "solid");
    if (p.gradA) setGradA(p.gradA);
    if (p.gradB) setGradB(p.gradB);
    setGradAngle(p.gradAngle ?? 270);
    if (p.faceTex) setFaceTex(p.faceTex);
    setSideFill(p.sideTex ? "texture" : "solid");
    if (p.sideTex) setSideTex(p.sideTex);
    setBackFill(p.backTex ? "texture" : "solid");
    if (p.backTex) setBackTex(p.backTex);
    setOutlineOn(!!p.outline);
    if (p.outline) { setOutlineColor(p.outline.color); setOutlineWidth(p.outline.width); }
    setLayered(!!p.layered);
    setActivePreset(p.label);
  }

  const leftValues: LeftValues = {
    weight, italic, underline, strike, textCase, align, color, sideColor, backColor,
    fillType, gradA, gradB, gradAngle, image: fillImage, faceTex,
    sideFill, sideTex, backFill, backTex,
    outlineOn, outlineColor, outlineWidth,
  };
  const leftSet = (k: keyof LeftValues, v: number | string | boolean) => {
    switch (k) {
      case "weight": setWeight(v as number); break;
      case "italic": setItalic(v as boolean); break;
      case "underline": setUnderline(v as boolean); break;
      case "strike": setStrike(v as boolean); break;
      case "textCase": setTextCase(v as "as-typed" | "upper" | "lower" | "title"); break;
      case "align": setAlign(v as Align); break;
      case "color": setColor(v as string); break;
      case "sideColor": setSideColor(v as string); break;
      case "backColor": setBackColor(v as string); break;
      case "fillType": setFillType(v as FillType); break;
      case "gradA": setGradA(v as string); break;
      case "gradB": setGradB(v as string); break;
      case "gradAngle": setGradAngle(v as number); break;
      case "image": setFillImage(v as string); break;
      case "faceTex": setFaceTex(v as string); break;
      case "sideFill": setSideFill(v as FaceFill); break;
      case "sideTex": setSideTex(v as string); break;
      case "backFill": setBackFill(v as FaceFill); break;
      case "backTex": setBackTex(v as string); break;
      case "outlineOn": setOutlineOn(v as boolean); break;
      case "outlineColor": setOutlineColor(v as string); break;
      case "outlineWidth": setOutlineWidth(v as number); break;
    }
  };

  const profileMode = profile === "flat" ? "flat"
    : profile === "custom" ? "custom"
    : profile === "round" ? (roundConvex ? "roundup" : "round")
    : "bevel";
  const guiValues: GuiValues = {
    layered,
    profileMode, warp: warpShape, bend: warpAmount,
    depth, letterSpacing, lineHeight, scaleX, scaleY,
    curveSegments, simplify, profileSegments, offset,
    perspective, zoom: zoomScale, spin,
    light: lightIntensity, ambient, az: lightAz, el: lightEl, lightColor,
  };
  const guiSet = (k: keyof GuiValues, v: number | string | boolean) => {
    switch (k) {
      case "layered": setLayered(v as boolean); break;
      case "profileMode": {
        const base = v as string;
        setProfile(base === "flat" ? "flat" : base === "custom" ? "custom" : base.startsWith("round") ? "round" : "bevel");
        setRoundConvex(base === "roundup");
        break;
      }
      case "warp": setWarpShape(v as WarpShape); break;
      case "bend": setWarpAmount(v as number); break;
      case "depth": setDepth(v as number); break;
      case "letterSpacing": setLetterSpacing(v as number); break;
      case "lineHeight": setLineHeight(v as number); break;
      case "scaleX": setScaleX(v as number); break;
      case "scaleY": setScaleY(v as number); break;
      case "curveSegments": setCurveSegments(v as number); break;
      case "simplify": setSimplify(v as number); break;
      case "profileSegments": setProfileSegments(v as number); break;
      case "offset": setOffset(v as number); break;
      case "perspective": setPerspective(v as boolean); break;
      case "zoom": setZoomScale(v as number); break;
      case "spin": setSpin(v as boolean); break;
      case "light": setLightIntensity(v as number); break;
      case "ambient": setAmbient(v as number); break;
      case "az": setLightAz(v as number); break;
      case "el": setLightEl(v as number); break;
      case "lightColor": setLightColor(v as string); break;
    }
  };

  return (
    <div className="wa-root">
      <StatsOverlay />
      <Stage
        polygons={polygons}
        preview={preview}
        onFrameReady={() => setPreview((p) => (p.sx === 1 && p.sy === 1 && p.sz === 1) ? p : { sx: 1, sy: 1, sz: 1 })}
        scaleXFrac={scaleX / 100}
        scaleYFrac={scaleY / 100}
        zoomScale={zoomScale}
        setZoomScale={setZoomScale}
        perspective={perspective}
        lightDir={lightDir}
        lightIntensity={lightIntensity}
        lightColor={lightColor}
        ambient={ambient}
        spin={spin}
        status={status}
      />

      <aside
        id="wa-style-panel"
        className={`wa-card wa-left ${mobilePanel === "style" ? "is-mobile-open" : ""}`}
        aria-label="Text and presets"
      >
        <div className="wa-card__body">
          <label className="wa-field">
            <span>Text</span>
            <textarea
              className="wa-input"
              rows={2}
              value={text}
              onChange={(e) => setText(e.target.value)}
              spellCheck={false}
            />
          </label>

          <label className="wa-field">
            <span>Google font</span>
            <FontPicker catalog={catalog} value={familyInput} onPick={pickFamily} />
          </label>

          <LeftGuiPanel values={leftValues} set={leftSet} />

          <div className="wa-section">Presets</div>
          <div className="wa-grid">
            {PRESETS.map((p) => (
              <button key={p.label} type="button" className={`wa-tile ${activePreset === p.label ? "is-active" : ""}`} onClick={() => applyPreset(p)}>
                <span className="wa-tile__thumb" style={{ background: p.thumb ?? p.color, color: readable(p.color) }}>Aa</span>
                <span className="wa-tile__label">{p.label}</span>
              </button>
            ))}
          </div>
        </div>
      </aside>

      <GuiPanel
        id="wa-controls-panel"
        className={mobilePanel === "controls" ? "is-mobile-open" : ""}
        values={guiValues}
        set={guiSet}
        onPreviewAxis={(axis, ratio) => setPreview((p) => ({ ...p, [axis]: ratio }))}
        bezier={bezier}
        onBezier={setBezier}
      />

      <button type="button" className="wa-codepen" onClick={handleCodePen} disabled={exporting}>
        {exporting ? "Exporting…" : "Open in CodePen"}
      </button>

      <nav className="wa-mobile-tabs" aria-label="WordArt panels">
        <button
          type="button"
          className={`wa-mobile-tabs__button ${mobilePanel === "style" ? "is-active" : ""}`}
          aria-controls="wa-style-panel"
          aria-expanded={mobilePanel === "style"}
          onClick={() => setMobilePanel((cur) => (cur === "style" ? null : "style"))}
        >
          Style
        </button>
        <button
          type="button"
          className={`wa-mobile-tabs__button ${mobilePanel === "controls" ? "is-active" : ""}`}
          aria-controls="wa-controls-panel"
          aria-expanded={mobilePanel === "controls"}
          onClick={() => setMobilePanel((cur) => (cur === "controls" ? null : "controls"))}
        >
          Controls
        </button>
      </nav>
    </div>
  );
}
