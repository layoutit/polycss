import type { ReactElement } from "react";

export function DropOverlay({ active }: { active: boolean }): ReactElement | null {
  if (!active) return null;
  return <div className="drop-overlay">Drop OBJ / GLB / VOX</div>;
}
