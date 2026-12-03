/**
 * <PolyMapControls> — thin React wrapper over `createPolyMapControls`
 * from `@layoutit/polycss/runtime`.
 */
import { createPolyMapControls } from "@layoutit/polycss/runtime";
import {
  usePointerControls,
  type SharedControlsProps,
  type PolyControlsCamera,
} from "./sharedControls";

export type { PolyControlsCamera as PolyMapControlsCamera };
export interface PolyMapControlsProps extends SharedControlsProps {}

export function PolyMapControls(props: PolyMapControlsProps): null {
  return usePointerControls(createPolyMapControls, props);
}
