/**
 * <PolyMapControls> — thin Vue 3 wrapper over `createPolyMapControls`
 * from `@layoutit/polycss/runtime`.
 */
import { createPolyMapControls } from "@layoutit/polycss/runtime";
import {
  definePointerControlsComponent,
  type PolyOrbitControlsCamera,
  type PolyOrbitControlsProps,
} from "./PolyOrbitControls";

export type { PolyControlsAnimateOptions } from "@layoutit/polycss-core";
export type PolyMapControlsCamera = PolyOrbitControlsCamera;
export type PolyMapControlsProps = PolyOrbitControlsProps;

export const PolyMapControls = definePointerControlsComponent(
  "PolyMapControls",
  createPolyMapControls,
);
