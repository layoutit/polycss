import { useDockGui, useFolder, useSlider, useToggle } from "../../Dock";

export interface DockBuilderLightingInputs {
  castShadow: boolean;
  showLight: boolean;
  lightIntensity: number;
  ambientIntensity: number;
  onUpdateScene: (partial: {
    castShadow?: boolean;
    showLight?: boolean;
    lightIntensity?: number;
    ambientIntensity?: number;
  }) => void;
}

export function DockBuilderLighting(inputs: DockBuilderLightingInputs): null {
  const folder = useFolder(useDockGui(), "Lighting", { open: false });
  useToggle(folder, "Cast shadow", inputs.castShadow, (value) => inputs.onUpdateScene({ castShadow: value }));
  useToggle(folder, "Light helper", inputs.showLight, (value) => inputs.onUpdateScene({ showLight: value }));
  useSlider(folder, "Key", { min: 0, max: 2, step: 0.05 }, inputs.lightIntensity, (value) =>
    inputs.onUpdateScene({ lightIntensity: value }),
  );
  useSlider(folder, "Ambient", { min: 0, max: 2, step: 0.05 }, inputs.ambientIntensity, (value) =>
    inputs.onUpdateScene({ ambientIntensity: value }),
  );
  return null;
}
