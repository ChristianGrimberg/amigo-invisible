const types = {
  info: {title:"Información",icon:"ℹ",time:5000},
  success: {title:"Éxito",icon:"✓",time:5000},
  error: {title:"Error",icon:"!",time:8000}
};

export function createNotifier(notice) {
  const icon = notice.querySelector(".notice-icon");
  const heading = notice.querySelector("strong");
  const message = notice.querySelector("p");
  let timer;
  let duration;
  function dismiss() {
    clearTimeout(timer);
    if (notice.matches(":popover-open")) notice.hidePopover();
    notice.hidden = true;
  }
  notice.addEventListener("pointerenter",() => clearTimeout(timer));
  notice.addEventListener("pointerleave",() => {
    clearTimeout(timer);
    if (!notice.hidden) timer = setTimeout(dismiss,duration);
  });
  return (text,type = "info") => {
    dismiss();
    if (!text) return;
    const style = types[type];
    duration = style.time;
    const dialogs = document.querySelectorAll("dialog[open]");
    (dialogs[dialogs.length - 1] ?? document.body).append(notice);
    notice.dataset.type = type;
    notice.setAttribute("role",type === "error" ? "alert" : "status");
    icon.textContent = style.icon;
    heading.textContent = style.title;
    message.textContent = text;
    notice.hidden = false;
    notice.showPopover?.();
    timer = setTimeout(dismiss,duration);
  };
}
