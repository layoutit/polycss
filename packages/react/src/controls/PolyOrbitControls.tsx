/**
 * <PolyOrbitControls> — thin React wrapper over `createPolyOrbitControls`
 * from `@layoutit/polycss/runtime`.
 */
import { createPolyOrbitControls } from "@layoutit/polycss/runtime";
import {
  usePointerControls,
  type SharedControlsProps,
  type PolyControlsCamera,
} from "./sharedControls";

export type { PolyControlsCamera as PolyOrbitControlsCamera };
export interface PolyOrbitControlsProps extends SharedControlsProps {}

export function PolyOrbitControls(props: PolyOrbitControlsProps): null {
  return usePointerControls(createPolyOrbitControls, props);
}
