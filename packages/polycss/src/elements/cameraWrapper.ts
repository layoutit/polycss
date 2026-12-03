/**
 * Shared `.polycss-camera` wrapper DOM mount/teardown helpers for custom
 * camera elements (`<poly-perspective-camera>`, `<poly-orthographic-camera>`).
 */
export function mountCameraWrapper(
  host: HTMLElement,
  perspectiveStyle: string,
): HTMLDivElement {
  const wrapper = host.ownerDocument!.createElement("div");
  wrapper.className = "polycss-camera";
  wrapper.style.perspective = perspectiveStyle;
  while (host.firstChild) {
    wrapper.appendChild(host.firstChild);
  }
  host.appendChild(wrapper);
  host.dispatchEvent(new CustomEvent("polycss:camera-ready", { bubbles: false }));
  return wrapper;
}

export function teardownCameraWrapper(
  host: HTMLElement,
  wrapper: HTMLElement | null,
): void {
  if (!wrapper) return;
  while (wrapper.firstChild) {
    host.insertBefore(wrapper.firstChild, wrapper);
  }
  if (wrapper.parentNode) wrapper.parentNode.removeChild(wrapper);
}
