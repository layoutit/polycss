import type { SceneOptionsState } from "../../types";

export type SceneTarget = SceneOptionsState["target"];
export type SerializedGallerySceneOptionKey = keyof SerializedGallerySceneOptions;

export interface SerializedGallerySceneOptions {
  r?: SceneOptionsState["renderer"];
  ap?: boolean;
  ats?: number;
  c?: boolean;
  i?: boolean;
  ar?: boolean;
  axes?: boolean;
  sel?: boolean;
  hov?: boolean;
  helper?: boolean;
  z?: number;
  rx?: number;
  ry?: number;
  p?: number | false;
  az?: number;
  el?: number;
  key?: number;
  kc?: string;
  amb?: number;
  amc?: string;
  tl?: SceneOptionsState["textureLighting"];
  tq?: SceneOptionsState["textureQuality"];
  solid?: boolean;
  mp?: SceneOptionsState["matrixPrecision"];
  bp?: SceneOptionsState["borderShapePrecision"];
  mr?: SceneOptionsState["meshResolution"];
  fill?: boolean;
  outline?: boolean;
  drag?: SceneOptionsState["dragMode"];
  t?: SceneTarget;
  ds?: string;
  shadow?: boolean;
  self?: boolean;
  reach?: number;
  sp?: boolean;
  sd?: number;
  sst?: SceneOptionsState["shadowStyle"];
  sfa?: boolean;
  so?: number;
  ground?: boolean;
  gc?: string;
  fl?: boolean;
  fm?: boolean;
  fj?: boolean;
  fc?: boolean;
  fms?: number;
  fjv?: number;
  fg?: number;
  feh?: number;
  fch?: number;
  fls?: number;
  fiy?: boolean;
  frd?: number;
}

export interface SerializedGalleryScene {
  v: 1;
  o?: SerializedGallerySceneOptions;
}

export const STRATEGY_ORDER = ["b", "i", "u"] as const;
export const COMPACT_SCENE_VERSION = "2";
export const COMPACT_NUMBER_SCALE = 10000;

export const COMPACT_KEY_BY_OPTION: Record<SerializedGallerySceneOptionKey, string> = {
  r: "r",
  ap: "P",
  ats: "A",
  c: "c",
  i: "i",
  ar: "n",
  axes: "x",
  sel: "s",
  hov: "h",
  helper: "l",
  z: "z",
  rx: "X",
  ry: "Y",
  p: "p",
  az: "a",
  el: "e",
  key: "k",
  kc: "K",
  amb: "m",
  amc: "M",
  tl: "T",
  tq: "q",
  solid: "o",
  mp: "u",
  bp: "v",
  mr: "w",
  fill: "f",
  outline: "O",
  drag: "d",
  t: "t",
  ds: "b",
  shadow: "S",
  self: "Z",
  reach: "E",
  sp: "D",
  sd: "F",
  sst: "H",
  sfa: "I",
  so: "N",
  ground: "g",
  gc: "G",
  fl: "L",
  fm: "V",
  fj: "J",
  fc: "C",
  fms: "1",
  fjv: "2",
  fg: "3",
  feh: "4",
  fch: "5",
  fls: "6",
  fiy: "7",
  frd: "8",
};

export const COMPACT_OPTION_BY_KEY = Object.fromEntries(
  Object.entries(COMPACT_KEY_BY_OPTION).map(([key, compact]) => [compact, key]),
) as Record<string, SerializedGallerySceneOptionKey>;

export const DOTTED_COMPACT_OPTION_BY_KEY: Record<string, SerializedGallerySceneOptionKey> = {
  ...COMPACT_OPTION_BY_KEY,
  ms: "fms",
  jv: "fjv",
  fg: "fg",
  eh: "feh",
  ch: "fch",
  ls: "fls",
  iy: "fiy",
  rd: "frd",
};

export const COLOR_OPTIONS = new Set<SerializedGallerySceneOptionKey>(["kc", "amc", "gc"]);

/** Packed-stream keys that no longer map to an option but still appear in
 *  saved scene URLs. Value = payload character count to skip. `Q` was the
 *  shadow-color control (a 5-char packed color), removed because
 *  `shadow.color` is a no-op on the gallery's solid receivers. */
export const RETIRED_PACKED_KEY_WIDTHS: Record<string, number> = { Q: 5 };

export function isColorOption(key: SerializedGallerySceneOptionKey): boolean {
  return COLOR_OPTIONS.has(key);
}

export const BOOLEAN_OPTIONS = new Set<SerializedGallerySceneOptionKey>([
  "ap", "c", "i", "ar", "axes", "sel", "hov", "helper",
  "solid", "fill", "outline", "shadow", "ground",
  "fl", "fm", "fj", "fc", "fiy",
  "self", "sp", "sfa",
]);
