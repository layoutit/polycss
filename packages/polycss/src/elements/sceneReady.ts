import type { PolySceneHandle } from "../api/createPolyScene";

/**
 * Find the nearest ancestor `<poly-scene>` element without relying on
 * `instanceof PolySceneElement`, so child elements upgrading before
 * `<poly-scene>` is defined still locate their scene container.
 */
export function findSceneElement(el: Element): Element | null {
  return el.parentElement?.closest("poly-scene") ?? null;
}

/**
 * Safely read the `PolySceneHandle` from a `<poly-scene>` element even when
 * the element has not upgraded yet (during child-first custom-element upgrades,
 * `el.getScene` is `undefined`).
 */
export function getSceneHandle(sceneEl: Element | null): PolySceneHandle | null {
  if (!sceneEl) return null;
  const candidate = sceneEl as { getScene?: () => PolySceneHandle | null };
  return typeof candidate.getScene === "function" ? candidate.getScene() : null;
}

/**
 * Shared child-first upgrade helper for custom elements nested inside `<poly-scene>`.
 *
 * When a child element upgrades before its `<poly-scene>` ancestor, `getScene()`
 * is still `undefined` or `null` during the child's `connectedCallback`. Listening
 * once for `polycss:scene-ready` (dispatched by `PolySceneElement.connectedCallback`)
 * retries mount as soon as the scene initializes.
 */
export function waitForSceneReady(
  sceneEl: EventTarget,
  onReady: () => void,
): () => void {
  const handler = (): void => {
    sceneEl.removeEventListener("polycss:scene-ready", handler);
    onReady();
  };
  sceneEl.addEventListener("polycss:scene-ready", handler);
  return () => {
    sceneEl.removeEventListener("polycss:scene-ready", handler);
  };
}
