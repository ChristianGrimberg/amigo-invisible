import { createNotifier } from "./notifications.js?v=1.4.7-avisos";
import { setupSupport } from "./support.js?v=1.10.0";
import { setupFloatingShare } from "./floating-share.js?v=1.8.2";
const el = id => document.getElementById(id);
const slides = [
  ["¿Y si jugamos al amigo invisible?","En el chat alguien tira la idea. Esta vez, vos ponés la fecha.","gifts"],
  ["La invitación va al grupo","Compartís el código en el chat. Uno a uno, tus amigos se suman al sorteo.","draw"],
  ["Te tocó alguien que conocés","Ves su nombre en secreto y sonreís. Ya sabés qué elegir: ese regalo que siempre quisiste hacerle.","secret"],
  ["«¡Sabía que eras vos!»","Entre risas y papel de regalo, por fin podés contar por qué lo elegiste.","party"]
];
let slideIndex = 0;
const slideButtons = [...document.querySelectorAll("[data-slide]")];
function showSlide(index) {
  slideIndex = (index + slides.length) % slides.length;
  const [title, description, scene] = slides[slideIndex];
  el("hero-title").textContent = title;
  el("hero-description").textContent = description;
  el("hero-scene").dataset.scene = scene;
  el("story-photo").src = "./assets/story/" + scene + ".webp";
  slideButtons.forEach((button,i) => {
    if (i === slideIndex) button.setAttribute("aria-current","true");
    else button.removeAttribute("aria-current");
  });
  if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
    for (const item of [el("hero-copy"),el("hero-scene")]) {
      item.getAnimations().forEach(animation => animation.cancel());
      item.animate([{opacity:.35,transform:"translateY(6px)"},{opacity:1,transform:"translateY(0)"}],
        {duration:230,easing:"ease-out"});
    }
  }
}
el("hero-prev").addEventListener("click",() => showSlide(slideIndex-1));
el("hero-next").addEventListener("click",() => showSlide(slideIndex+1));
slideButtons.forEach(button => button.addEventListener("click",() => showSlide(Number(button.dataset.slide))));
const hero = el("hero-title").closest(".hero");
const motionPreference = matchMedia("(prefers-reduced-motion: reduce)");
let rotation;
function scheduleRotation() {
  clearInterval(rotation);
  if (!hero.hidden && !document.hidden && !motionPreference.matches && !hero.contains(document.activeElement)) {
    rotation = setInterval(() => showSlide(slideIndex + 1),5000);
  }
}
hero.addEventListener("focusin",scheduleRotation);
hero.addEventListener("focusout",() => queueMicrotask(scheduleRotation));
document.addEventListener("visibilitychange",scheduleRotation);
motionPreference.addEventListener("change",scheduleRotation);
let adminAllowed = false;
let supportUI;
let activeView;
let enterDrawList;
const quickNav = el("quick-nav");
const eventDialog = el("event");
const adminDialog = el("admin");
let eventFromList = false;
function showDrawView() {
  const hash = location.hash;
  const routes = ["#history","#create-panel","#workspace","#support"];
  if (adminAllowed) routes.push("#admin");
  const target = routes.includes(hash) ? hash : "#workspace";
  const showAdmin = signedIn && target === "#admin";

  el("admin-dashboard").hidden = !showAdmin;
  for (const id of ["workspace","history","create-panel","support"]) {
    el(id).hidden = !signedIn || target !== "#" + id;
  }
  if (!showAdmin && adminDialog.open) adminDialog.close();
  adminDialog.hidden = !showAdmin;
  const showEvent = !showAdmin && signedIn && shown && (eventFromList || !routes.includes(hash));
  if (showEvent && !eventDialog.open) eventDialog.showModal();
  if (!showEvent && eventDialog.open) eventDialog.close();
  if (signedIn && target !== activeView) supportUI?.show(target);
  const changed = target !== activeView;
  activeView = signedIn ? target : null;
  if (signedIn && changed) enterDrawList?.();
  for (const link of viewLinks) {
    if (signedIn && link.hash === target) link.setAttribute("aria-current","location");
    else link.removeAttribute("aria-current");
  }
}
const viewLinks = [...quickNav.querySelectorAll("a"), el("support-link"), el("admin-link")];
const viewFocus = {
  "#history":"history-title", "#workspace":"mine-title", "#support":"support-title",
  "#admin":"admin-dashboard-title", "#create-panel":"title"
};
let focusOnHash;

function syncHashView() {
  eventFromList = false;
  showDrawView();
  if (focusOnHash === location.hash && activeView === location.hash) {
    el(viewFocus[activeView]).focus();
  }
  focusOnHash = null;
}

for (const link of viewLinks) {
  link.addEventListener("click",event => {
    if (event.defaultPrevented || event.button !== 0 ||
        event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    el("account-menu").open = false;
    focusOnHash = link.hash;
    if (location.hash === link.hash) syncHashView();
    else location.hash = link.hash;
  });
}
window.addEventListener("hashchange",syncHashView);
el("close-support").addEventListener("click",() => {
  focusOnHash = "#workspace";
  location.hash = "#workspace";
});
el("close-admin").addEventListener("click",() => adminDialog.close());
const root = new URL("./", location.href);
function whatsappUrl(message, url) {
  return "https://wa.me/?text=" + encodeURIComponent(message + "\n\n" + url);
}
function shareWhatsApp(message, url) {
  window.open(whatsappUrl(message, url), "_blank", "noopener,noreferrer");
}
function shareDrawWhatsApp(event, url) {
  const lines = ["Amigo Invisible: " + event.title, "Ingresá para participar o consultar el sorteo."];
  if (event.join_code) lines.push("Código del sorteo: " + event.join_code);
  shareWhatsApp(lines.join("\n"), url);
}
const siteMessage = "¡Conocé Amigo Invisible! Organizá sorteos con tus amigos y familia.";
setupFloatingShare(el("whatsapp-site"), () => shareWhatsApp(siteMessage, root.href));
const params = new URLSearchParams(location.search);
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
function normalizeDrawCode(value) {
  const code = (value ?? "").replace(/[\s-]/g,"").toUpperCase();
  return /^[0-9A-F]{12}$/.test(code) ? code : null;
}
function invitationKey(value) {
  return uuid.test(value ?? "") ? value : normalizeDrawCode(value);
}
const invitation = invitationKey(params.get("s") ?? params.get("sorteo"));
const eventLink = id => new URL((uuid.test(id) ? "?sorteo=" : "?s=") + id, root).href;
const dateFmt = new Intl.DateTimeFormat("es-AR", {dateStyle:"medium", timeZone:"UTC"});
const ms = 86400000;
const dateTime = date => Date.parse(date + "T00:00:00Z");
const displayDate = date => dateFmt.format(dateTime(date));
const localDate = () => new Intl.DateTimeFormat("sv-SE", {
  timeZone:"America/Argentina/Buenos_Aires", year:"numeric", month:"2-digit", day:"2-digit"
}).format();
const daysBetween = (date,today) => Math.round((dateTime(date)-dateTime(today))/ms);
const until = (date,today) => {
  const days = daysBetween(date,today);
  if (days < 0) return displayDate(date) + " · Fecha cumplida";
  if (days === 0) return displayDate(date) + " · Hoy";
  return displayDate(date) + (days === 1 ? " · Falta 1 día" : " · Faltan " + days + " días");
};

const accountMenu = el("account-menu");
const profileDialog = el("profile-dialog");
el("open-profile").addEventListener("click",() => {
  accountMenu.open = false;

  profileDialog.showModal();
});
el("close-profile").addEventListener("click",() => profileDialog.close());
profileDialog.addEventListener("close",() => {
  if (!accountMenu.hidden) accountMenu.querySelector("summary").focus();
});
document.addEventListener("click", event => {
  for (const menu of [accountMenu]) {
    if (menu.open && !menu.contains(event.target)) menu.open = false;
  }
});
for (const menu of [accountMenu]) menu.addEventListener("keydown", event => {
  if (event.key !== "Escape" || !menu.open) return;
  event.preventDefault();
  menu.open = false;
  menu.querySelector("summary").focus();
});

const feedback = createNotifier(el("site-notice"));
const shiftDate = (date,days) => new Date(dateTime(date) + days * ms).toISOString().slice(0,10);
function validCreateDates(close,gift,today) {
  return Boolean(close && gift && close > today && close < gift);
}
el("mode").addEventListener("change",() => {
  el("cap-field").hidden = el("mode").value !== "fixed";
});

let current = invitation;
let signedIn = false;
let currentUser = null;
let shown = null;
const usernameDomain = "@amigo-invisible.invalid";

const loginDialog = el("login-dialog");
let registering = false;
function setLoginMode(createAccount) {
  registering = createAccount;
  el("login-title").textContent = createAccount ? "Crear una cuenta" : "Iniciar sesión";
  el("email-submit").textContent = createAccount ? "Registrarme" : "Iniciar sesión";
  el("auth-mode").textContent = createAccount ? "Ya tengo cuenta" : "Crear una cuenta";
  const password = el("login-password");
  password.value = "";
  password.autocomplete = createAccount ? "new-password" : "current-password";
  password.minLength = createAccount ? 8 : 0;
  el("signup-email-field").hidden = !createAccount;
  const contactEmail = el("signup-email");
  contactEmail.disabled = !createAccount;
  contactEmail.required = createAccount;
  if (!createAccount) contactEmail.value = "";
  const repeat = el("repeat-password");
  repeat.value = "";
  repeat.setCustomValidity("");
  repeat.disabled = !createAccount;
  repeat.required = createAccount;
  el("repeat-password-field").hidden = !createAccount;
  if (createAccount) feedback("Usá un nombre de usuario de 3 a 30 caracteres y una contraseña de al menos 8.");
}
el("open-login").addEventListener("click",() => loginDialog.showModal());
const pendingCreateKey = "amigo-create-draw";
el("create-draw-guest").addEventListener("click",() => {
  sessionStorage.setItem(pendingCreateKey,"1");
  loginDialog.showModal();
});
el("close-login").addEventListener("click",() => loginDialog.close());
el("auth-mode").addEventListener("click",() => setLoginMode(!registering));
function validateRepeatedPassword() {
  const repeat = el("repeat-password");
  repeat.setCustomValidity(registering && repeat.value !== el("login-password").value
    ? "Las contraseñas no coinciden." : "");
  return repeat.reportValidity();
}
for (const field of ["login-password","repeat-password"]) {
  el(field).addEventListener("input",() => el("repeat-password").setCustomValidity(""));
}
loginDialog.addEventListener("close",() => {
  if (!signedIn) sessionStorage.removeItem(pendingCreateKey);
  el("login-form").reset();
  setLoginMode(false);
});
let backendConfigured = false;
try {
  const {supabaseUrl, supabasePublishableKey} = await import("../config.js");
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(supabaseUrl) ||
      !/^sb_publishable_[A-Za-z0-9_-]+$/.test(supabasePublishableKey) ||
      supabasePublishableKey === "sb_publishable_REEMPLAZAR") {
    throw new Error("Configuración de Supabase incompleta");
  }
  backendConfigured = true;
  const {createClient} = await import("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.89.0/+esm");
  const client = createClient(
    supabaseUrl,
    supabasePublishableKey,
    { auth: { flowType: "pkce", detectSessionInUrl: true } }
  );
  const rpc = async (name,args) => {
    const {data,error} = await client.rpc("amigo_" + name,args);
    if (error) throw error;
    return data;
  };

  const calendarFormat = new Intl.DateTimeFormat("es-AR", {month:"long", year:"numeric", timeZone:"UTC"});
  function calendarMonthLabel(month) {
    const label = calendarFormat.formatToParts(month)
      .filter(part => part.type === "month" || part.type === "year")
      .map(part => part.value).join(" ");
    return label[0].toLocaleUpperCase("es-AR") + label.slice(1);
  }

  function calendarRows(month,renderDay) {
    const monthKey = month.toISOString().slice(0,7);
    const offset = (month.getUTCDay() + 6) % 7;
    const rows = [];
    for (let index = 0; ; index++) {
      const day = new Date(month);
      day.setUTCDate(index - offset + 1);
      const date = day.toISOString().slice(0,10);
      if (index % 7 === 0) {
        if (date.slice(0,7) > monthKey) break;
        rows.push(document.createElement("tr"));
      }
      const cell = document.createElement("td");
      rows.at(-1).append(cell);
      if (date.slice(0,7) !== monthKey) continue;
      renderDay(cell,date,day);
    }
    return rows;
  }

  let calendarMonth = null;

  function renderEventCalendar(event, step = 0) {
    calendarMonth ??= (event.today < event.close ? event.close :
      event.today > event.gift ? event.gift : event.today).slice(0,7);
    const month = new Date(dateTime(calendarMonth + "-01"));
    month.setUTCMonth(month.getUTCMonth() + step);
    calendarMonth = month.toISOString().slice(0,7);
    el("calendar-month").textContent = calendarMonthLabel(month);

    const milestones = [
      [event.close,"◷","Cierre de inscripción","close"],
      [event.draw_date ?? (event.drawn ? null : event.close),"↻",
        event.drawn ? "Sorteo realizado" : "Primera fecha posible para sortear","draw"],
      [event.gift,"✦","Entrega del regalo","gift"]
    ];
    const rows = calendarRows(month,(cell,date,day) => {
      if (date >= event.close && date <= event.gift) {
        cell.className = "calendar-in-range";
        if (date === event.close) cell.classList.add("calendar-range-start");
        if (date === event.gift) cell.classList.add("calendar-range-end");
      }
      const number = document.createElement("time");
      number.dateTime = date;
      number.textContent = day.getUTCDate();
      if (date === event.today) number.setAttribute("aria-current","date");
      cell.append(number);
      for (const [,icon,label,kind] of milestones.filter(([when]) => when === date)) {
        const marker = document.createElement("span");
        marker.className = "calendar-marker calendar-" + kind;
        marker.title = label;
        marker.setAttribute("role","img");
        marker.setAttribute("aria-label",label);
        marker.textContent = icon;
        cell.append(marker);
      }
    });
    el("calendar-days").replaceChildren(...rows);
  }
  for (const [id,step] of [["calendar-prev",-1],["calendar-next",1]]) {
    el(id).addEventListener("click",() => {
      if (shown) renderEventCalendar(shown,step);
    });
  }

  const datePicker = el("date-picker");
  const createDateFields = {
    gift: {input:"gift", button:"gift-pick", label:"gift-label", value:"gift-value"},
    close: {input:"close-date", button:"close-pick", label:"close-label", value:"close-value"}
  };
  let editingDate;
  let pickerMonth;
  function showDatePicker(step = 0) {
    const field = createDateFields[editingDate];
    const today = localDate();
    const close = el("close-date").value;
    const gift = el("gift").value;
    const min = editingDate === "close" ? shiftDate(today,1) :
      shiftDate(close > today ? close : today,close > today ? 1 : 2);
    const max = editingDate === "close" && gift ? shiftDate(gift,-1) : null;
    const selected = el(field.input).value;
    pickerMonth ??= (selected >= min && (!max || selected <= max) ? selected : min).slice(0,7);
    const month = new Date(dateTime(pickerMonth + "-01"));
    month.setUTCMonth(month.getUTCMonth() + step);
    pickerMonth = month.toISOString().slice(0,7);
    el("date-picker-month").textContent = calendarMonthLabel(month);
    el("date-picker-prev").disabled = pickerMonth <= min.slice(0,7);
    el("date-picker-next").disabled = Boolean(max && pickerMonth >= max.slice(0,7));
    el("date-picker-clear").hidden = !selected;
    const rows = calendarRows(month,(cell,date,day) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "calendar-day secondary";
      button.textContent = day.getUTCDate();
      button.setAttribute("aria-label",displayDate(date));
      button.setAttribute("aria-pressed",String(date === selected));
      button.disabled = date < min || Boolean(max && date > max);
      if (close && gift && date >= close && date <= gift) cell.className = "calendar-in-range";
      button.addEventListener("click",() => saveCreateDate(date));
      cell.append(button);
    });
    el("date-picker-days").replaceChildren(...rows);
  }

  function saveCreateDate(date) {
    const field = createDateFields[editingDate];
    el(field.input).value = date;
    el(field.value).textContent = date ? displayDate(date) : "Elegir fecha";
    datePicker.close();
    el(field.button).focus();
  }
  for (const [key,field] of Object.entries(createDateFields)) {
    el(field.button).addEventListener("click",() => {
      editingDate = key;
      pickerMonth = null;
      el("date-picker-title").textContent = el(field.label).textContent;
      showDatePicker();
      datePicker.showModal();
    });
  }
  el("date-picker-prev").addEventListener("click",() => showDatePicker(-1));
  el("date-picker-next").addEventListener("click",() => showDatePicker(1));
  el("date-picker-cancel").addEventListener("click",() => datePicker.close());
  el("date-picker-clear").addEventListener("click",() => saveCreateDate(""));

  const manualPanel = el("manual-members");
  const manualForm = el("manual-member-form");
  let manualEvent = null;
  let editedMember = null;

  function resetManualForm() {
    manualForm.reset();
    editedMember = null;
    el("manual-member-submit").textContent = "Agregar participante";
    el("manual-member-cancel").hidden = true;
  }

  function renderManualMembers(event) {
    const canManage = Boolean(event?.owner && event.can_add);
    const nextEvent = canManage ? current : null;
    if (nextEvent !== manualEvent) {
      resetManualForm();
      manualPanel.open = canManage && event.link_enrollment === false;
      manualEvent = nextEvent;
    }
    manualPanel.hidden = !canManage;
    const members = canManage ? event.manual_members ?? [] : [];
    el("manual-member-list").replaceChildren(...members.map(member => {
      const item = document.createElement("li");
      const identity = document.createElement("span");
      identity.textContent = member.name + " · " + member.email;
      const edit = document.createElement("button");
      edit.type = "button";
      edit.className = "secondary";
      edit.textContent = "Editar";
      edit.setAttribute("aria-label","Editar a " + member.name);
      edit.addEventListener("click",() => {
        editedMember = member.id;
        el("manual-member-name").value = member.name;
        el("manual-member-email").value = member.email;
        el("manual-member-phone").value = member.phone ?? "";
        el("manual-member-submit").textContent = "Guardar cambios";
        el("manual-member-cancel").hidden = false;
        el("manual-member-email").focus();
      });
      item.append(identity,edit);
      return item;
    }));
  }

  el("manual-member-cancel").addEventListener("click",() => {
    resetManualForm();
    el("manual-member-email").focus();
  });
  manualForm.addEventListener("submit",event => {
    event.preventDefault();
    const eventId = manualEvent;
    const memberId = editedMember;
    if (!eventId || eventId !== current) return;
    action(event.submitter,async () => {
      await rpc("save_manual_member",{
        p_event:eventId,p_member:memberId,p_name:el("manual-member-name").value,
        p_email:el("manual-member-email").value,p_phone:el("manual-member-phone").value
      });
      if (manualEvent !== eventId || current !== eventId) return;
      if (editedMember === memberId) resetManualForm();
      await Promise.all([loadEvent(),loadMine()]);
      feedback(memberId ? "Participante actualizado." : "Participante agregado.","success");
    });
  });

  function eventMilestoneStatuses(event) {
    const pending = daysBetween(event.close,event.today);
    const draw = event.drawn
      ? "Sorteo realizado" + (event.draw_date ? " · " + displayDate(event.draw_date) : "")
      : pending > 0 ? "Pendiente · " + until(event.close,event.today)
      : event.total < 2 ? "Pendiente · se requieren dos personas" : "Pendiente de realizar";
    return {
      close: (event.open ? "Inscripción abierta" : "Inscripción cerrada") + " · " + until(event.close,event.today),
      draw,
      historical: event.drawn && event.gift <= event.today
    };
  }

  function renderParticipants(event) {
    const participants = event.participant_profiles ?? event.participants?.map(name => ({name}));
    const list = el("participants");
    if (list.hidden && Array.isArray(participants)) list.open = participants.length <= 10;
    list.hidden = !Array.isArray(participants);
    el("participants-title").textContent = "Participantes" + (participants ? " (" + participants.length + ")" : "");
    el("participants-empty").hidden = participants?.length !== 0;
    el("participants-list").replaceChildren(...(participants ?? []).map(({name,avatar}) => {
      const item = document.createElement("li");
      const initials = document.createElement("span");
      initials.className = "participant-avatar";
      initials.textContent = name.trim().split(/\s+/).slice(0,2)
        .map(word => Array.from(word)[0]).join("").toLocaleUpperCase("es-AR") || "?";
      initials.setAttribute("aria-hidden","true");
      if (avatar) {
        const image = document.createElement("img");
        image.className = "participant-avatar";
        image.alt = "";
        image.loading = "lazy";
        image.addEventListener("error",() => image.replaceWith(initials),{once:true});
        image.src = avatar;
        item.append(image);
      } else {
        item.append(initials);
      }
      const label = document.createElement("span");
      label.textContent = name;
      item.append(label);
      return item;
    }));
  }

  function render(event) {
    const previousRecipient = shown?.recipient;
    renderEventCalendar(event);
    shown = event;
    el("event-title").textContent = event.title;
    const statuses = eventMilestoneStatuses(event);
    el("close-status").textContent = statuses.close;
    el("draw-status").textContent = statuses.draw;
    el("gift-status").textContent = until(event.gift,event.today);
    el("event-historical").hidden = !statuses.historical;
    const count = event.capacity ? event.total + " de " + event.capacity : String(event.total);
    el("enrollment").textContent = (event.joined ? "Ya estás inscripto. " : "") +
      (event.open ? "Inscripción abierta" : "Inscripción cerrada") + " · " + count + " inscriptos";
    renderParticipants(event);
    el("share").hidden = !event.owner || event.link_enrollment === false;
    el("invite").value = eventLink(event.join_code ?? current);
    el("invite-code-line").hidden = !event.join_code;
    el("invite-code").textContent = event.join_code ?? "";
    el("run").hidden = !event.can_draw;
    renderManualMembers(event);
    el("join").hidden = !(event.link_enrollment !== false && event.open && !event.joined && event.email);
    el("join-title").textContent = "Inscribirme";
    el("email").readOnly = true;
    const usernameAccount = event.email?.endsWith(usernameDomain);
    el("join-email-field").hidden = Boolean(usernameAccount);
    el("email").disabled = Boolean(usernameAccount);
    el("email").value = event.email ?? "";
    el("personal").hidden = !event.recipient;
    if (previousRecipient !== event.recipient || !el("personal").firstChild) {
      el("personal").replaceChildren(...(event.recipient ? [revealControl(current,event.drawn && event.gift > event.today)] : []));
    }
    el("all").hidden = !event.pairs;
    el("pairs").replaceChildren(...(event.pairs ?? []).map(([giver,receiver]) => {
      const li = document.createElement("li");
      li.textContent = giver + " → " + receiver;
      return li;
    }));
    showDrawView();
  }

  let eventRequest = 0;

  async function loadEvent() {
    const id = current;
    const user = currentUser;
    if (!signedIn || !id) return;
    const request = ++eventRequest;
    const eventId = uuid.test(id) ? id : await rpc("resolve_code",{p_code:id});
    if (request !== eventRequest || !signedIn || current !== id || currentUser !== user) return;
    if (!eventId) throw new Error("No encontramos un sorteo con ese código.");
    const event = await rpc("event_detail",{p_event:eventId});
    if (request !== eventRequest || !signedIn || current !== id || currentUser !== user) return;
    current = eventId;
    if (event.join_code && !eventFromList) {
      const url = new URL(eventLink(event.join_code));
      url.hash = location.hash;
      if (url.href !== location.href) history.replaceState(null,"",url.href);
    }
    render(event);
  }
  const svgIcon = paths => {
    const svg = document.createElementNS("http://www.w3.org/2000/svg","svg");
    svg.setAttribute("viewBox","0 0 24 24");
    svg.setAttribute("aria-hidden","true");
    for (const d of paths) {
      const path = document.createElementNS(svg.namespaceURI,"path");
      path.setAttribute("d",d);
      svg.append(path);
    }
    return svg;
  };

  let closeReveal = () => {};

  function celebrate() {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return null;
    const rain = document.createElement("div");
    rain.className = "confetti-rain";
    rain.setAttribute("aria-hidden","true");
    const colors = ["#4fa9eb","#f5bf4e","#fff","#184e83","#a7ddff"];
    for (let i=0;i<45;i++) {
      const piece = document.createElement("i");
      piece.style.setProperty("--x",Math.random()*100+"%");
      piece.style.setProperty("--delay",Math.random()*-4+"s");
      piece.style.setProperty("--duration",2.6+Math.random()*1.9+"s");
      piece.style.setProperty("--drift",(Math.random()-.5)*15+"vw");
      piece.style.setProperty("--confetti-color",colors[i%colors.length]);
      rain.append(piece);
    }
    (eventDialog.open ? eventDialog : document.body).append(rain);
    return rain;
  }

  const seenAssignments = new Set();
  function revealControl(eventId, highlight) {
    const seenKey = "amigo-assignment-seen:" + currentUser + ":" + eventId;
    let seen = seenAssignments.has(seenKey);
    try { seen ||= localStorage.getItem(seenKey) === "1"; } catch {}

    const box = document.createElement("div");
    box.className = "gift-secret";
    const eye = document.createElement("button");
    eye.type = "button";
    eye.className = "secondary gift-reveal-button";
    if (highlight && !seen) eye.dataset.unseenAssignment = seenKey;
    eye.append(svgIcon(["M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6Z","M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z"]),"Presioná acá para ver quién te tocó");
    const caption = document.createElement("div");
    caption.className = "secret-name";
    caption.setAttribute("role","status");
    eye.addEventListener("click",async () => {
      closeReveal();
      const user = currentUser;
      let active = true;
      let timer;
      let rain;
      closeReveal = () => {
        active = false;
        clearTimeout(timer);
        rain?.remove();
        caption.replaceChildren();
        box.classList.remove("is-revealed");
        eye.disabled = false;
        eye.hidden = false;
        closeReveal = () => {};
      };
      eye.disabled = true;
      caption.textContent = "Abriendo…";
      try {
        const recipient = await rpc("recipient",{p_event:eventId});
        if (!active || currentUser !== user || !box.isConnected || box.closest("[hidden]")) {
          if (active) closeReveal();
          return;
        }
        if (!recipient?.name) throw new Error("Asignación no disponible");
        seenAssignments.add(seenKey);
        try { localStorage.setItem(seenKey,"1"); } catch {}
        for (const button of document.querySelectorAll("[data-unseen-assignment]")) {
          if (button.dataset.unseenAssignment === seenKey) delete button.dataset.unseenAssignment;
        }
        const avatar = document.createElement(recipient.avatar ? "img" : "span");
        avatar.className = "recipient-avatar";
        if (recipient.avatar) {
          avatar.src = recipient.avatar;
          avatar.alt = "";
        } else {
          avatar.textContent = Array.from(recipient.name.trim())[0]?.toLocaleUpperCase("es-AR") || "♥";
          avatar.setAttribute("aria-hidden","true");
        }
        const text = document.createElement("div");
        const label = document.createElement("span");
        label.textContent = "Te toca regalarle a";
        const name = document.createElement("strong");
        name.textContent = recipient.name;
        text.append(label,name);
        caption.replaceChildren(avatar,text);
        box.classList.add("is-revealed");
        eye.hidden = true;
        rain = celebrate();
        timer = setTimeout(() => closeReveal(),10000);
      } catch {
        if (!active) return;
        closeReveal();
        feedback("No pudimos mostrar la asignación. Volvé a intentar.","error");
      }
    });
    box.append(eye,caption);
    return box;
  }

  window.addEventListener("hashchange",() => closeReveal());
  document.addEventListener("visibilitychange",() => { if (document.hidden) closeReveal(); });

  function dismissEvent() {
    closeReveal();
    if (!eventFromList) history.replaceState(null,"",new URL("#workspace",root));
    eventFromList = false;
    current = null;
    shown = null;
    renderManualMembers(null);
    calendarMonth = null;
    eventRequest++;
    el("participants").hidden = true;
    el("join").reset();
    feedback("");
    showDrawView();
  }

  el("close-event").addEventListener("click",dismissEvent);
  eventDialog.addEventListener("cancel",event => {
    event.preventDefault();
    dismissEvent();
  });

  function drawCard(event) {
    const card = document.createElement("li");
    card.className = "gift-card";
    const heading = document.createElement("h3");
    const link = document.createElement("a");
    link.href = eventLink(event.join_code ?? event.id);
    link.textContent = event.title;
    heading.append(link);
    link.addEventListener("click",click => {
      if (click.defaultPrevented || click.button !== 0 || click.metaKey || click.ctrlKey ||
          click.shiftKey || click.altKey) return;
      click.preventDefault();
      closeReveal();
      feedback("");
      current = event.id;
      shown = null;
      renderManualMembers(null);
      calendarMonth = null;
      el("participants").hidden = true;
      eventFromList = true;
      loadEvent().catch(problem => feedback(errorText(problem),"error"));
    });

    const share = document.createElement("button");
    share.type = "button";
    share.className = "secondary gift-icon";
    share.setAttribute("aria-label","Compartir enlace de " + event.title);
    share.append(svgIcon(["M12 15V3m-4 4 4-4 4 4","M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"]));
    share.addEventListener("click",async () => {
      try {
        if (navigator.share) await navigator.share({title:event.title,url:link.href});
        else {
          await navigator.clipboard.writeText(link.href);
          feedback("Enlace copiado.","success");
        }
      } catch (error) {
        if (error.name !== "AbortError") feedback("No pudimos compartir el enlace. Podés copiarlo desde el detalle.","error");
      }
    });

    const header = document.createElement("div");
    header.className = "gift-card-heading";
    const whatsapp = document.createElement("button");
    whatsapp.type = "button";
    whatsapp.className = "secondary gift-icon whatsapp-share";
    whatsapp.setAttribute("aria-label", "Compartir por WhatsApp: " + event.title);
    whatsapp.title = "Compartir por WhatsApp";
    whatsapp.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false" fill="currentColor"><path d="M12 2a10 10 0 0 0-8.7 15L2 22l5.2-1.3A10 10 0 1 0 12 2zm0 2a8 8 0 0 1 0 16 8 8 0 0 1-4.4-1.3l-2.8.7.7-2.8A8 8 0 0 1 12 4zm-3 3c-.5 0-1.5.7-1.5 2.1 0 2.8 3.6 6.5 6.8 7.2 1.4.3 2.7-.6 2.9-1.5.1-.5 0-.7-.4-.9l-2-1c-.4-.2-.6 0-.9.4l-.6.7c-1.5-.6-2.8-1.8-3.5-3.2l.6-.7c.2-.3.3-.5.1-.9l-.9-2c-.1-.2-.3-.2-.6-.2z"/></svg>';
    whatsapp.addEventListener("click", () => shareDrawWhatsApp(event, link.href));
    const shareActions = document.createElement("div");
    shareActions.className = "gift-share-actions";
    shareActions.append(share, whatsapp);
    header.append(heading);
    if (event.link_enrollment !== false) header.append(shareActions);
    const badges = document.createElement("ul");
    badges.className = "gift-card-status";
    for (const [label,kind,symbol] of [
      [event.open ? "Inscripción abierta" : "Inscripción cerrada", event.open ? "open" : "closed",event.open ? "◷" : "⌑"],
      [event.drawn ? "Sorteo realizado" : "Sorteo pendiente",event.drawn ? "done" : "pending",event.drawn ? "✓" : "↻"],
      [event.gift && event.today ? until(event.gift,event.today) : "Fecha de entrega","date","✦"]
    ]) {
      const badge = document.createElement("li");
      badge.dataset.kind = kind;
      const mark = document.createElement("span");
      mark.className = "badge-icon";
      mark.setAttribute("aria-hidden","true");
      mark.textContent = symbol;
      badge.append(mark,label);
      badges.append(badge);
    }
    card.append(header,badges);
    if (event.has_recipient) card.append(revealControl(event.id,event.drawn && !event.historical));
    return card;
  }

  let listVersion = "";
  let listRequest = 0;

  const drawViews = ["workspace","history","support"];
  const pageSize = 20;
  let drawOffset = 0;
  let changingPage = false;

  async function loadMine(offset = drawOffset) {
    const view = activeView?.slice(1);
    if (!signedIn || !drawViews.includes(view)) return;
    const user = currentUser;
    const request = ++listRequest;
    const {rows,has_more} = await rpc("list_page",{p_view:view,p_offset:offset});
    if (request !== listRequest || currentUser !== user || !signedIn || activeView !== "#"+view) return;
    if (!rows.length && offset) return loadMine(0);
    drawOffset = offset;
    el(view+"-draw-pages").hidden = !offset && !has_more;
    el(view+"-draw-prev").disabled = !offset;
    el(view+"-draw-next").disabled = !has_more;
    const version = JSON.stringify([view,offset,rows]);
    if (version === listVersion) return;
    listVersion = version;
    if (view === "support") {
      supportUI.events(rows,current,offset);
      return;
    }
    closeReveal();
    const history = view === "history";
    el(history ? "history-empty" : "mine-empty").hidden = rows.length !== 0;
    el(history ? "past" : "mine").replaceChildren(...rows.map(drawCard));
  }

  enterDrawList = () => {
    drawOffset = 0;
    changingPage = false;
    listRequest++;
    loadMine().catch(problem => feedback(errorText(problem),"error"));
  };
  for (const view of drawViews) {
    for (const [direction,delta] of [["prev",-pageSize],["next",pageSize]]) {
      el(view+"-draw-"+direction).addEventListener("click",async () => {
        if (changingPage) return;
        changingPage = true;
        try { await loadMine(Math.max(0,drawOffset+delta)); }
        catch (problem) { feedback(errorText(problem),"error"); }
        finally { changingPage = false; }
      });
    }
  }
  const enrollmentMessages = {
    "full-name":"Ingresá tu nombre y apellido, separados por un espacio.",
    phone:"Ingresá un celular con 6 a 20 dígitos. Podés usar +, espacios, paréntesis, puntos o guiones.",
    email:"Ingresá un correo válido, por ejemplo nombre@dominio.com."
  };
  function enrollmentErrors(name,phone,email) {
    const fields = [];
    if (!/\S+\s+\S/.test(name) || name.length > 120) fields.push("full-name");
    const digits = phone.replace(/[^0-9]/g,"").length;
    if (!/^[+0-9 ().-]{6,35}$/.test(phone) || digits < 6 || digits > 20) fields.push("phone");
    if (!/^[^\s@]+@[^\s@]+[.][^\s@]+$/.test(email) || email.length > 254) fields.push("email");
    return fields;
  }

  function enrollmentField(error) {
    if (error.code !== "23514") return null;
    const constraints = {
      members_full_name_check:"full-name", members_phone_check:"phone", members_email_check:"email"
    };
    return Object.keys(constraints).map(key => error.message?.includes(key) ? constraints[key] : null)
      .find(Boolean) ?? null;
  }

  function showEnrollmentField(id,invalid) {
    const field = el(id);
    const message = el(id+"-error");
    message.textContent = invalid ? enrollmentMessages[id] : "";
    message.hidden = !invalid;
    if (invalid) field.setAttribute("aria-invalid","true");
    else field.removeAttribute("aria-invalid");
  }

  for (const id of Object.keys(enrollmentMessages)) {
    el(id).addEventListener("input",() => showEnrollmentField(id,false));
    el(id).addEventListener("invalid",() => showEnrollmentField(id,true));
  }
  el("join").addEventListener("reset",() => {
    for (const id of Object.keys(enrollmentMessages)) showEnrollmentField(id,false);
  });

  function errorText(error) {
    if (error.code === "PGRST202") return "El servicio de sorteos todavía no está configurado.";
    const field = enrollmentField(error);
    if (field) return enrollmentMessages[field];
    if (error.code === "23514" || error.code === "23502") {
      return "Un dato no pasó la validación. Revisá los campos y, si el aviso continúa, contactá a Soporte.";
    }
    if (error.code === "42501" || error.code === "PGRST301") return "Tu sesión no tiene permiso para esta acción. Volvé a iniciar sesión.";
    if (/failed to fetch|networkerror|load failed|network request failed/i.test(error.message ?? "")) {
      return "No pudimos conectar con el servidor. Revisá tu conexión y volvé a intentar.";
    }
    return error.code === "P0001" || !error.code && error instanceof Error
      ? error.message : "No pudimos completar la operación. Volvé a intentar.";
  }
  async function action(button, work) {
    if (button.disabled) return;
    button.disabled = true;
    feedback("");
    try { await work(); } catch (error) { feedback(errorText(error),"error"); }
    finally { button.disabled = false; }
  }

  const joinCodeDialog = el("join-code-dialog");
  for (const id of ["join-code-menu","join-code-guest"]) {
    el(id).addEventListener("click",() => {

      joinCodeDialog.showModal();
    });
  }
  el("close-join-code").addEventListener("click",() => joinCodeDialog.close());
  el("join-code-form").addEventListener("submit",async event => {
    event.preventDefault();
    const code = normalizeDrawCode(el("join-code").value);
    const button = event.submitter;

    if (!code) {
      feedback("Ingresá los 12 caracteres del código del sorteo.","error");
      return;
    }
    if (button.disabled) return;
    button.disabled = true;
    try {
      if (signedIn && !await rpc("resolve_code",{p_code:code})) {
        throw new Error("No encontramos un sorteo con ese código.");
      }
      location.assign(eventLink(code));
    } catch (error) {
      feedback(errorText(error),"error");
    } finally {
      button.disabled = false;
    }
  });

  el("cancel-create").addEventListener("click",() => {
    el("create").reset();
    el("gift").value = "";
    el("close-date").value = "";
    el("gift-value").textContent = "Elegir fecha";
    el("close-value").textContent = "Elegir fecha";
    el("cap-field").hidden = true;
    feedback("");
    focusOnHash = "#workspace";
    location.hash = "#workspace";
  });
  el("create").addEventListener("submit",async event => {
    event.preventDefault();
    el("cancel-create").disabled = true;
    await action(el("create-submit"),async () => {
      const close = el("close-date").value;
      const gift = el("gift").value;
      const fixed = el("mode").value === "fixed";
      const capacity = Number(el("cap").value);
      if (!validCreateDates(close,gift,localDate())) throw new Error("Elegí un cierre posterior a hoy y anterior a la entrega.");
      if (fixed && (!Number.isInteger(capacity) || capacity < 2 || capacity > 50)) {
        throw new Error("Ingresá un cupo de 2 a 50 personas.");
      }
      const id = await rpc("create_with_enrollment",{
        p_title:el("title").value, p_gift:gift, p_close:close,
        p_capacity:fixed ? capacity : null,
        p_link_enrollment:el("link-enrollment").checked
      });
      location.assign(eventLink(id));
    });
    el("cancel-create").disabled = false;
  });
  el("join").addEventListener("submit",event => {
    event.preventDefault();
    action(event.submitter,async () => {
      const name = el("full-name").value.trim().replace(/\s+/g," ");
      const phone = el("phone").value.trim();
      const email = el("email").value.trim();
      const errors = enrollmentErrors(name,phone,email);
      for (const id of Object.keys(enrollmentMessages)) showEnrollmentField(id,errors.includes(id));
      if (errors.length) {
        const first = el(errors[0]);
        if (!first.disabled) first.focus();
        else throw new Error("No encontramos un correo válido asociado a tu cuenta. Volvé a iniciar sesión o contactá a Soporte.");
        return;
      }
      try {
        await rpc("join",{p_event:current,p_name:name,p_phone:phone,p_email:email,p_manual:false});
      } catch (error) {
        const id = enrollmentField(error);
        if (!id || el(id).disabled || el(id).readOnly) throw error;
        showEnrollmentField(id,true);
        el(id).focus();
        return;
      }
      el("join").reset();
      feedback("Inscripción confirmada.","success");
      await Promise.all([loadEvent(),loadMine()]);
    });
  });
  el("run").addEventListener("click",() => {
    if (!shown?.can_draw || !confirm("¿Hacer el sorteo con las personas inscriptas?")) return;
    action(el("run"),async () => {
      await rpc("draw",{p_event:current});
      await loadEvent();
      feedback("Sorteo realizado.","success");
    });
  });
  el("whatsapp-invite").addEventListener("click", () => {
    if (!shown?.owner) return;
    shareDrawWhatsApp(shown, el("invite").value);
  });
  el("copy").addEventListener("click",async () => {
    try { await navigator.clipboard.writeText(el("invite").value); feedback("Enlace copiado.","success"); }
    catch { el("invite").focus(); el("invite").select(); feedback("Enlace seleccionado para copiar."); }
  });

  const pendingKey = "amigo-invitation";
  const oauthError = params.has("error") || new URLSearchParams(location.hash.slice(1)).has("error");
  const {data,error} = await client.auth.getSession();
  if (params.has("code") || oauthError) {
    const pending = sessionStorage.getItem(pendingKey);
    if (invitationKey(pending)) current = invitationKey(pending);
    history.replaceState(null,"",current ? eventLink(current) : root.href);
    sessionStorage.removeItem(pendingKey);
  }

  let profile = null;
  let inactivityTimer;
  let activityKey;
  let lastWrite = 0;
  const idleMs = 30 * 60 * 1000;

  function renderProfile(user, saved) {
    const googleName = user.user_metadata?.full_name || user.user_metadata?.name;
    const username = user.app_metadata?.amigo_auth === "username" && user.email?.endsWith(usernameDomain)
      ? user.email.slice(0,-usernameDomain.length) : null;
    const email = username === null ? user.email || "" : "";
    const display = saved?.display_name || googleName || username || email || "Mi cuenta";
    el("profile-name").textContent = display;
    el("profile-email").textContent = saved?.contact_email || (username ? "@" + username : email);
    el("profile-contact").value = saved?.contact_email || email;
    el("profile-display").value = display.slice(0,100);
    const picture = el("avatar-picture");
    picture.hidden = !saved?.avatar;
    if (saved?.avatar) picture.src = saved.avatar;
    else picture.removeAttribute("src");
    el("avatar-initial").hidden = Boolean(saved?.avatar);
    el("avatar-initial").textContent = Array.from(display.trim())[0]?.toLocaleUpperCase("es-AR") || "?";
    const headerAvatar = el("header-avatar");
    headerAvatar.hidden = picture.hidden;
    if (saved?.avatar) headerAvatar.src = saved.avatar;
    else headerAvatar.removeAttribute("src");
    el("header-initial").hidden = !picture.hidden;
    el("header-initial").textContent = el("avatar-initial").textContent;
  }

  async function loadProfile(user) {
    const {data,error} = await client.from("amigo_profiles").select("display_name,avatar,contact_email")
      .eq("user_id",user.id).maybeSingle();
    if (currentUser !== user.id) return;
    if (error) throw error;
    profile = data;
    renderProfile(user,profile);
  }

  async function avatarData(file) {
    if (!["image/png","image/jpeg","image/webp"].includes(file.type) || file.size > 5*1024*1024) {
      throw new Error("Elegí una imagen JPG, PNG o WebP de hasta 5 MB.");
    }
    const image = await createImageBitmap(file);
    try {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 144;
      const edge = Math.min(image.width,image.height);
      canvas.getContext("2d").drawImage(image,(image.width-edge)/2,(image.height-edge)/2,edge,edge,0,0,144,144);
      const data = canvas.toDataURL("image/webp",.75);
      if (!data.startsWith("data:image/webp;base64,") || data.length > 45000) {
        throw new Error("No pudimos preparar el avatar. Probá con otra imagen.");
      }
      return data;
    } finally { image.close(); }
  }

  async function saveProfile(removeAvatar) {
    const {data:{user},error} = await client.auth.getUser();
    if (error || !user || user.id !== currentUser) throw new Error("Volvé a iniciar sesión.");
    const displayName = el("profile-display").value.trim();
    if (!displayName) throw new Error("Ingresá un nombre para mostrar.");
    const emailField = el("profile-contact");
    if (!emailField.reportValidity()) return;
    const contactEmail = emailField.value.trim().toLowerCase();
    const file = el("avatar-file").files[0];
    const avatar = removeAvatar ? null : file ? await avatarData(file) : profile?.avatar ?? null;
    const {error: writeError} = await client.from("amigo_profiles")
      .upsert({user_id:user.id,display_name:displayName,avatar,contact_email:contactEmail});
    if (writeError?.code === "23505" && writeError.message === "amigo_email_taken") {
      emailField.focus();
      throw new Error("Ese correo ya está asociado a otra cuenta.");
    }
    if (writeError?.code === "23514") throw new Error("Ingresá un correo de contacto válido.");
    if (writeError) throw writeError;
    if (currentUser !== user.id) return;
    profile = {display_name:displayName,avatar,contact_email:contactEmail};
    el("avatar-file").value = "";
    renderProfile(user,profile);
    feedback("Perfil guardado.","success");
  }

  function checkIdle() {
    clearTimeout(inactivityTimer);
    if (!signedIn || !activityKey) return false;
    const remaining = idleMs - (Date.now() - Number(localStorage.getItem(activityKey)));
    if (remaining <= 0) {
      localStorage.removeItem(activityKey);
      refreshSession(null);
      feedback("Sesión cerrada por inactividad.");
      client.auth.signOut({scope:"local"}).catch(() => {});
      return false;
    }
    inactivityTimer = setTimeout(checkIdle,remaining + 20);
    return true;
  }
  function noteActivity(event) {
    if (!event.isTrusted || document.hidden || !checkIdle()) return;
    const now = Date.now();
    if (now - lastWrite < 1000) return;
    lastWrite = now;
    localStorage.setItem(activityKey,String(now));
    checkIdle();
  }
  for (const event of ["pointerdown","keydown","input","scroll"]) {
    window.addEventListener(event,noteActivity,{passive:true,capture:true});
  }
  window.addEventListener("storage",event => { if (event.key === activityKey) checkIdle(); });
  document.addEventListener("visibilitychange",() => { if (!document.hidden) checkIdle(); });

  el("profile-form").addEventListener("submit",event => {
    event.preventDefault();
    action(event.submitter,() => saveProfile(false));
  });
  el("avatar-remove").addEventListener("click",() => action(el("avatar-remove"),() => saveProfile(true)));
  el("delete-confirm").addEventListener("input",() => {
    el("delete-account").disabled = el("delete-confirm").value.trim() !== "ELIMINAR";
  });
  el("delete-account").addEventListener("click",() => action(el("delete-account"),async () => {
    if (el("delete-confirm").value.trim() !== "ELIMINAR") return;
    await rpc("delete_account");
    if (activityKey) localStorage.removeItem(activityKey);
    refreshSession(null);
    await client.auth.signOut({scope:"local"});
    location.replace(root.href);
  }));

  async function resetPassword(userId,password) {
    const {data,error} = await client.functions.invoke("restablecer-contrasena",{body:{userId,password}});
    if (error) {
      const response = await error.context?.json?.().catch(() => null);
      const messages = {
        forbidden:"Solo el administrador global puede restablecer contraseñas.",
        unauthorized:"Volvé a iniciar sesión.",
        social_account:"La cuenta usa un proveedor externo.",
        weak_password:"Elegí una contraseña más segura."
      };
      throw new Error(messages[response?.code] || "No pudimos confirmar el restablecimiento.");
    }
    if (!["updated","updated_without_audit"].includes(data?.code)) throw new Error("No pudimos confirmar el restablecimiento.");
    return data.code;
  }
  async function compactDatabase() {
    const {data,error} = await client.functions.invoke("compactar-base",{method:"POST"});
    if (error) {
      const response = await error.context?.json?.().catch(() => null);
      const messages = {
        forbidden:"Solo el administrador global puede compactar la base.",
        unauthorized:"Volvé a iniciar sesión.",
        in_progress:"Ya hay una compactación en curso. Esperá y actualizá la medición.",
        interrupted:"PostgreSQL interrumpió la compactación por tiempo de espera o un bloqueo. Actualizá la medición antes de volver a intentar."
      };
      throw new Error(messages[response?.code] || "No pudimos confirmar la compactación. Actualizá la medición antes de volver a intentar.");
    }
    if (data?.code !== "completed" || !Number.isFinite(data.before) || !Number.isFinite(data.after)) {
      throw new Error("No pudimos confirmar el resultado. Actualizá la medición.");
    }
    return data;
  }
  supportUI = setupSupport({rpc,action,feedback,errorText,displayDate,resetPassword,compactDatabase});

  function refreshSession(session) {
    const nextUser = session?.user?.id ?? null;
    if (nextUser !== currentUser || !nextUser) {
      closeReveal();
      if (eventDialog.open) eventDialog.close();
      eventFromList = false;
      el("personal").textContent = "";
      el("pairs").replaceChildren();
      el("participants").hidden = true;
      el("participants").open = false;
      el("participants-list").replaceChildren();
      calendarMonth = null;
      el("mine").replaceChildren();
      el("past").replaceChildren();
      listVersion = "";
      drawOffset = 0;
      activeView = null;
      for (const view of drawViews) el(view+"-draw-pages").hidden = true;
      listRequest++;
      eventRequest++;
      adminAllowed = false;
      el("admin-link").hidden = true;
      supportUI.reset();
      accountMenu.open = false;
      el("join").reset();
      shown = null;
      renderManualMembers(null);
      feedback("");
    }
    if (nextUser !== currentUser) {
      clearTimeout(inactivityTimer);
      profile = null;

      el("profile-form").reset();
      if (profileDialog.open) profileDialog.close();

      el("account-delete").open = false;
      el("delete-confirm").value = "";
      el("delete-account").disabled = true;
      el("profile-email").textContent = "";
      el("profile-name").textContent = "";
      el("avatar-picture").removeAttribute("src");
      activityKey = nextUser ? "amigo-idle-" + nextUser : null;
      lastWrite = 0;
      if (activityKey && (params.has("code") || localStorage.getItem(activityKey) === null)) {
        localStorage.setItem(activityKey,String(Date.now()));
      }
    }
    currentUser = nextUser;
    signedIn = Boolean(session);
    hero.hidden = signedIn;
    scheduleRotation();
    accountMenu.hidden = !signedIn;
    showDrawView();
    el("profile").hidden = !signedIn;
    if (signedIn && !checkIdle()) return;
    if (signedIn && sessionStorage.getItem(pendingCreateKey) === "1") {
      sessionStorage.removeItem(pendingCreateKey);
      focusOnHash = "#create-panel";
      if (location.hash === focusOnHash) syncHashView();
      else location.hash = focusOnHash;
    }
    if (session) {
      renderProfile(session.user,null);
      setTimeout(() => loadProfile(session.user).catch(problem => feedback(errorText(problem),"error")),0);
    }
    el("open-login").hidden = signedIn;
    if (signedIn && loginDialog.open) loginDialog.close();
    el("google-logout").hidden = !signedIn;
    if (!signedIn && (oauthError || error)) feedback("No se pudo completar el acceso. Volvé a intentar.","error");
    if (signedIn) setTimeout(() => {
      if (!signedIn) return;
      const user = currentUser;
      rpc("is_admin").then(allowed => {
        if (currentUser !== user) return;
        adminAllowed = allowed === true;
        el("admin-link").hidden = !adminAllowed;
        showDrawView();
      }).catch(() => {});
      loadEvent().catch(problem => feedback(errorText(problem),"error"));
    },0);
  }
  refreshSession(data.session);
  if (!signedIn && normalizeDrawCode(current) && !oauthError) {
    loginDialog.showModal();
    feedback("Iniciá sesión para abrir el sorteo e inscribirte si hay lugar.","info");
  }
  client.auth.onAuthStateChange((event,session) => {
    if (event !== "INITIAL_SESSION" && (session?.user?.id ?? null) !== currentUser) refreshSession(session);
  });

  el("login-form").addEventListener("submit",event => {
    event.preventDefault();
    const isRegistration = registering;
    if (isRegistration && !validateRepeatedPassword()) return;
    const username = el("login-username").value.trim().toLowerCase();
    const password = el("login-password").value;
    if (!/^[a-z0-9][a-z0-9_-]{2,29}$/.test(username)) {
      feedback("Ingresá entre 3 y 30 caracteres. Podés usar letras sin acento, números, guiones y guiones bajos.","error");
      return;
    }
    if (isRegistration && new TextEncoder().encode(password).length > 72) {
      feedback("Elegí una contraseña más corta.","error");
      return;
    }
    action(event.submitter,async () => {
      const switchMode = el("auth-mode");
      switchMode.disabled = true;
      try {
        if (isRegistration) {
          const {data,error} = await client.functions.invoke("registrar-usuario",{body:{username,password,contactEmail:el("signup-email").value.trim()}});
          if (error || data?.code !== "created") {
            const result = await error?.context?.json?.().catch(() => null);
            const messages = {
              email_taken:"Ese correo ya está asociado a una cuenta. Usá otro o iniciá sesión.",
              username_taken:"Ese nombre de usuario ya está en uso. Elegí otro o iniciá sesión.",
              signup_limit:"Hay muchas altas en este momento. Volvé a intentar en un minuto.",
              weak_password:"Elegí una contraseña más segura e ingresala en ambos campos.",
              invalid_input:"Revisá el nombre de usuario, el correo y las contraseñas."
            };
            throw new Error(messages[result?.code] || "No pudimos crear la cuenta. Volvé a intentar.");
          }
          setLoginMode(false);
          el("login-username").value = username;
          el("login-password").focus();
          feedback("Cuenta creada. Ingresá con tu usuario y contraseña.","success");
        } else {
          const {error} = await client.auth.signInWithPassword({email:username+usernameDomain,password});
          if (error) throw new Error("No pudimos iniciar sesión. Revisá el usuario y la contraseña.");
        }
      } finally { switchMode.disabled = false; }
    });
  });
  el("google-login").addEventListener("click",() => action(el("google-login"),async () => {
    if (current) sessionStorage.setItem(pendingKey,current);
    else sessionStorage.removeItem(pendingKey);
    const {error: signInError} = await client.auth.signInWithOAuth({
      provider:"google",options:{redirectTo:root.href}
    });
    if (signInError) throw signInError;
  }));
  el("google-logout").addEventListener("click",() => action(el("google-logout"),async () => {
    const key = activityKey;
    const {error: signOutError} = await client.auth.signOut({scope:"local"});
    if (signOutError) throw signOutError;
    if (key) localStorage.removeItem(key);
  }));
  function refreshVisibleDraws() {
    if (!signedIn || document.hidden) return;
    // Cada vista refresca únicamente su página actual.
    // Supabase determina los estados según la fecha de Argentina.
    if (!changingPage) loadMine().catch(() => {});
    if (current) loadEvent().catch(() => {});
  }
  setInterval(refreshVisibleDraws,30000);
  document.addEventListener("visibilitychange",refreshVisibleDraws);
  window.addEventListener("pageshow",event => {
    if (event.persisted) refreshVisibleDraws();
  });
} catch {
  hero.hidden = false;
  scheduleRotation();
  if (!backendConfigured) {
    el("join-code-guest").disabled = true;
    el("setup-note").hidden = false;
  } else {
    feedback("El inicio de sesión no está disponible en este momento.","error");
  }
}
