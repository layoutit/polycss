function codePenPayload(snapshotHtml: string, title: string): string {
  const parsed = new DOMParser().parseFromString(snapshotHtml, "text/html");
  const css = Array.from(parsed.querySelectorAll("style"))
    .map((styleEl) => styleEl.textContent ?? "")
    .filter(Boolean)
    .join("\n\n");
  const html = parsed.body.innerHTML.trim() || snapshotHtml;
  return JSON.stringify({
    title,
    html,
    css,
    editors: "100",
    layout: "left",
  });
}

export function openCodePen(html: string, title: string, target = "_blank"): void {
  const form = document.createElement("form");
  form.action = "https://codepen.io/pen/define";
  form.method = "POST";
  form.target = target;
  form.setAttribute("rel", "noopener noreferrer");
  form.style.display = "none";
  const input = document.createElement("input");
  input.type = "hidden";
  input.name = "data";
  input.value = codePenPayload(html, title);
  form.appendChild(input);
  document.body.appendChild(form);
  form.submit();
  form.remove();
}
