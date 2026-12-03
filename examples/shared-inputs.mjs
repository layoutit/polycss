import { resolve } from "node:path";

export function createExampleRollupInputs(dir) {
  return {
    main: resolve(dir, "index.html"),
    "baked-shapes": resolve(dir, "baked-shapes/index.html"),
    "multi-mesh": resolve(dir, "multi-mesh/index.html"),
    "solid-glb": resolve(dir, "solid-glb/index.html"),
    "textured-glb": resolve(dir, "textured-glb/index.html"),
    animated: resolve(dir, "animated/index.html"),
    voxel: resolve(dir, "voxel/index.html"),
  };
}
