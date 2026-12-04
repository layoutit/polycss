import { useEffect, type Dispatch, type SetStateAction } from "react";

export type MobileGalleryPanel = "models" | "controls" | null;

export interface GalleryMobileTabsProps {
  mobilePanel: MobileGalleryPanel;
  onMobilePanelChange: Dispatch<SetStateAction<MobileGalleryPanel>>;
  onRandomPreset: () => void;
}

export function GalleryMobileTabs({
  mobilePanel,
  onMobilePanelChange,
  onRandomPreset,
}: GalleryMobileTabsProps) {
  useEffect(() => {
    if (!mobilePanel) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onMobilePanelChange(null);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [mobilePanel, onMobilePanelChange]);

  return (
    <nav className="dn-mobile-tabs" aria-label="Gallery panels">
      <button
        type="button"
        className={`dn-mobile-tabs__button${mobilePanel === "models" ? " is-active" : ""}`}
        aria-controls="gallery-models-panel"
        aria-expanded={mobilePanel === "models"}
        onClick={() => onMobilePanelChange((current) => current === "models" ? null : "models")}
      >
        Models
      </button>
      <button
        type="button"
        className="dn-mobile-tabs__button dn-mobile-tabs__button--random"
        aria-label="Load random model"
        onClick={onRandomPreset}
      >
        Random
      </button>
      <button
        type="button"
        className={`dn-mobile-tabs__button${mobilePanel === "controls" ? " is-active" : ""}`}
        aria-controls="gallery-controls-panel"
        aria-expanded={mobilePanel === "controls"}
        onClick={() => onMobilePanelChange((current) => current === "controls" ? null : "controls")}
      >
        Controls
      </button>
    </nav>
  );
}
