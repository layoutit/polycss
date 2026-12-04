export function isElement(value: unknown): value is Element {
  return !!value
    && typeof (value as Element).querySelector === "function"
    && typeof (value as Element).cloneNode === "function";
}

export function findPolySnapshotRoot(target: Element): Element | null {
  const closestCamera = target.closest(".polycss-camera");
  if (closestCamera) return closestCamera;

  const closestScene = target.closest(".polycss-scene");
  if (closestScene) return closestScene.closest(".polycss-camera") ?? closestScene;

  return target.querySelector(".polycss-camera")
    ?? target.querySelector(".polycss-scene");
}

export function allElements(root: Element): Element[] {
  return [root, ...Array.from(root.querySelectorAll("*"))];
}

export function inlineStyleFor(el: Element): CSSStyleDeclaration | null {
  const value = (el as unknown as ElementCSSInlineStyle).style;
  return value && typeof value.getPropertyValue === "function" ? value : null;
}

export function cleanupEmptyStyleAttr(el: Element): void {
  const style = el.getAttribute("style");
  if (style !== null && style.trim() === "") el.removeAttribute("style");
}
