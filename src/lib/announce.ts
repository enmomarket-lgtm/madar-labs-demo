/** Says something to screen-reader users without showing it (a verdict, a finished step). */
export function announce(text: string) {
  let el = document.getElementById("live");
  if (!el) {
    el = document.createElement("div");
    el.id = "live";
    el.className = "sr-only";
    el.setAttribute("role", "status");
    el.setAttribute("aria-live", "polite");
    document.body.append(el);
  }
  const target = el;
  target.textContent = "";
  window.setTimeout(() => { target.textContent = text; }, 40);
}
