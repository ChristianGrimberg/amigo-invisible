export function setupFloatingShare(button, share) {
  const storageKey = "amigo-invisible:whatsapp:" + location.pathname;
  const viewport = window.visualViewport;
  let position;
  let gesture;
  let suppressClick = false;

  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    if (Number.isFinite(saved?.x) && Number.isFinite(saved?.y)) position = saved;
  } catch {
    // Sharing and repositioning still work when storage is unavailable.
  }

  function place(x, y) {
    const left = viewport?.offsetLeft ?? 0;
    const top = viewport?.offsetTop ?? 0;
    const width = viewport?.width ?? document.documentElement.clientWidth;
    const height = viewport?.height ?? document.documentElement.clientHeight;
    const clamp = (value, start, size, buttonSize) => {
      const margin = Math.min(8, Math.max(0, (size - buttonSize) / 2));
      return Math.max(start + margin, Math.min(value, start + size - buttonSize - margin));
    };
    const rect = button.getBoundingClientRect();
    const point = {
      x:clamp(x, left, width, rect.width),
      y:clamp(y, top, height, rect.height)
    };
    Object.assign(button.style, {
      left:point.x + "px", top:point.y + "px", right:"auto", bottom:"auto"
    });
    return point;
  }

  function savePosition() {
    try {
      localStorage.setItem(storageKey, JSON.stringify(position));
    } catch {
      // Retain the position in memory for the current page.
    }
  }

  function refreshPosition() {
    if (document.querySelector("dialog[open]")) return;
    if (position) place(position.x, position.y);
  }

  button.addEventListener("pointerdown", event => {
    if (!event.isPrimary || event.button !== 0 || gesture) return;
    suppressClick = false;
    const {left, top} = button.getBoundingClientRect();
    gesture = {id:event.pointerId, x:event.clientX, y:event.clientY, left, top};
    button.setPointerCapture(event.pointerId);
    button.setAttribute("data-pressed", "");
  });

  button.addEventListener("pointermove", event => {
    if (event.pointerId !== gesture?.id) return;
    const dx = event.clientX - gesture.x;
    const dy = event.clientY - gesture.y;
    if (!suppressClick && Math.hypot(dx, dy) < 8) return;
    suppressClick = true;
    position = place(gesture.left + dx, gesture.top + dy);
  });

  function finishGesture(event) {
    if (event.pointerId !== gesture?.id) return;
    gesture = undefined;
    button.removeAttribute("data-pressed");
    if (suppressClick) savePosition();
  }

  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
    button.addEventListener(type, finishGesture);
  }

  button.addEventListener("click", event => {
    if (event.detail === 0 || !suppressClick) share();
  });

  const directions = {ArrowLeft:[-1, 0], ArrowRight:[1, 0], ArrowUp:[0, -1], ArrowDown:[0, 1]};
  button.addEventListener("keydown", event => {
    if (!Object.hasOwn(directions, event.key)) return;
    event.preventDefault();
    const [dx, dy] = directions[event.key];
    const {left, top} = button.getBoundingClientRect();
    position = place(left + dx * 24, top + dy * 24);
    savePosition();
  });

  window.addEventListener("resize", refreshPosition);
  viewport?.addEventListener("resize", refreshPosition);
  viewport?.addEventListener("scroll", refreshPosition);
  document.addEventListener("close", refreshPosition, true);
  refreshPosition();
}
