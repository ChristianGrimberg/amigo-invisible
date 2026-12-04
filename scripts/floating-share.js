export function setupFloatingShare(button, share) {
  const storageKey = "amigo-invisible:whatsapp:" + location.pathname;
  const viewport = window.visualViewport;
  let position;
  let gesture;
  let slide;
  let suppressClick = false;
  let wakeOnly = false;

  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    if (Number.isFinite(saved?.x) && Number.isFinite(saved?.y)) position = saved;
  } catch {
    // Sharing and repositioning still work when storage is unavailable.
  }

  function place(x, y, edge) {
    const left = viewport?.offsetLeft ?? 0;
    const top = viewport?.offsetTop ?? 0;
    const width = viewport?.width ?? document.documentElement.clientWidth;
    const height = viewport?.height ?? document.documentElement.clientHeight;
    const rect = button.getBoundingClientRect();
    const horizontalMargin = Math.min(8, Math.max(0, (width - rect.width) / 2));
    const verticalMargin = Math.min(8, Math.max(0, (height - rect.height) / 2));
    const minX = left + horizontalMargin;
    const maxX = Math.max(minX, left + width - rect.width - horizontalMargin);
    const minY = top + verticalMargin;
    const maxY = Math.max(minY, top + height - rect.height - verticalMargin);

    if (edge === "nearest") edge = x < (minX + maxX) / 2 ? "left" : "right";
    if (edge === "left") x = minX;
    if (edge === "right") x = maxX;
    const point = {
      x:Math.max(minX, Math.min(x, maxX)),
      y:Math.max(minY, Math.min(y, maxY)),
      edge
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
    slide?.cancel();
    if (position) place(position.x, position.y, position.edge);
  }

  button.addEventListener("pointerenter", event => {
    if (event.pointerType === "mouse") button.setAttribute("data-hovered", "");
  });
  button.addEventListener("pointerleave", event => {
    if (event.pointerType === "mouse") button.removeAttribute("data-hovered");
  });

  button.addEventListener("pointerdown", event => {
    if (!event.isPrimary || event.button !== 0 || gesture) return;
    suppressClick = false;
    wakeOnly = event.pointerType === "touch" && Number(window.getComputedStyle(button).opacity) < 1;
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
    if (!suppressClick) slide?.cancel();
    suppressClick = true;
    position = place(gesture.left + dx, gesture.top + dy);
  });

  function finishGesture(event) {
    if (event.pointerId !== gesture?.id) return;
    gesture = undefined;
    button.removeAttribute("data-pressed");
    if (!suppressClick) return;
    if (event.type === "pointerup") {
      const {x, y} = position;
      position = place(x, y, "nearest");
      const distance = x - position.x;
      if (distance && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        slide = button.animate(
          [{transform:"translateX(" + distance + "px)"}, {transform:"none"}],
          {duration:280, easing:"cubic-bezier(.2,.75,.25,1)"}
        );
      }
    }
    savePosition();
  }

  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
    button.addEventListener(type, finishGesture);
  }

  button.addEventListener("click", event => {
    if (event.detail === 0 || (!suppressClick && !wakeOnly)) share();
  });

  const directions = {ArrowLeft:[-1, 0], ArrowRight:[1, 0], ArrowUp:[0, -1], ArrowDown:[0, 1]};
  button.addEventListener("keydown", event => {
    if (!Object.hasOwn(directions, event.key)) return;
    event.preventDefault();
    const [dx, dy] = directions[event.key];
    slide?.cancel();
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
