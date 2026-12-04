export function adminEditRules(row, close, today) {
  const changed = close !== row.close_date;
  return {
    capacityLocked: !changed && (row.drawn || row.close_date <= today),
    resetRequired: Boolean(row.drawn && changed)
  };
}
const get = id => document.getElementById(id);
const build = (tag,text) => {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
};
const dateTime = new Intl.DateTimeFormat("es-AR",{
  dateStyle:"short",timeStyle:"short",timeZone:"America/Argentina/Buenos_Aires"
});
const stamp = date => date ? dateTime.format(new Date(date)) : "—";
const statuses = {"pendiente":"Pendiente","en revision":"En revisión","resuelto":"Resuelto"};
const auditLabels = {
  "events.insert":"Creó un sorteo","events.update":"Editó un sorteo","events.draw":"Realizó un sorteo",
  "events.delete":"Eliminó un sorteo","members.insert":"Agregó una inscripción",
  "amigo_profiles.insert":"Creó su perfil","amigo_profiles.update":"Editó su perfil","amigo_profiles.delete":"Eliminó el perfil",
  "support_requests.insert":"Envió un pedido","support_requests.update":"Actualizó un pedido",
  "auth.password_reset_by_admin":"Restableció una contraseña",
  "auth.login":"Inició sesión","auth.logout":"Cerró sesión","auth.user_signedup":"Registró una cuenta","auth.user_deleted":"Eliminó una cuenta"
};
function card(title,detail) {
  const item = build("article");
  item.className = "admin-card";
  item.append(build("h3",title),build("small",detail));
  return item;
}
function labeled(form,label,field) {
  const wrap = build("label",label);
  wrap.append(field);
  form.append(wrap);
}
function input(type,value) {
  const field = build("input");
  field.type = type;
  field.value = value ?? "";
  return field;
}
function submit(form,label,action,work) {
  const button = build("button",label);
  form.append(button);
  form.addEventListener("submit",event => {
    event.preventDefault();
    action(button,work);
  });
}
function actorBadge(name,avatar) {
  const badge = build("p");
  badge.className = "admin-actor";
  const initials = build("span",name.split(/\s+/).slice(0,2).map(word => Array.from(word)[0]).join("").toLocaleUpperCase("es-AR"));
  initials.className = "participant-avatar";
  initials.setAttribute("aria-hidden","true");
  if (avatar) {
    const image = build("img");
    image.alt = "";
    image.className = "participant-avatar";
    image.loading = "lazy";
    image.addEventListener("error",() => image.replaceWith(initials),{once:true});
    image.src = avatar;
    badge.append(image);
  } else badge.append(initials);
  badge.append(build("span",name));
  return badge;
}

const numberFormat = new Intl.NumberFormat("es-AR",{maximumFractionDigits:1});
function databaseCard(row,refresh,compact) {
  const used = numberFormat.format(row.used_bytes / 1000000);
  const limit = numberFormat.format(row.limit_bytes / 1000000);
  const percent = 100 * row.used_bytes / row.limit_bytes;
  const item = card("Base de datos de Supabase","Plan "+row.plan+" · "+used+" MB de "+limit+" MB");
  const meter = build("progress");
  meter.max = 100;
  meter.value = Math.min(percent,100);
  meter.setAttribute("aria-label","Espacio usado de la base de datos");
  item.append(meter,build("p",numberFormat.format(percent)+" % de la cuota de la base de datos"));
  const refreshButton = build("button","Actualizar medición");
  refreshButton.type = "button";
  refreshButton.className = "secondary";
  refreshButton.addEventListener("click",() => {
    refreshButton.disabled = true;
    refresh();
  });
  const compactButton = build("button","Ejecutar VACUUM FULL");
  compactButton.type = "button";
  compactButton.addEventListener("click",() => compact(compactButton));
  const actions = build("div");
  actions.className = "database-actions";
  actions.append(compactButton,refreshButton);
  item.append(actions);
  return item;
}

function ticketCard(ticket) {
  const item = card(ticket.subject,[statuses[ticket.status],stamp(ticket.created_at),ticket.event].filter(Boolean).join(" · "));
  if (ticket.id) {
    const reference = build("p","Ticket ");
    reference.append(build("code",ticket.id));
    item.append(reference);
  }
  if (ticket.author) item.append(actorBadge(ticket.author,ticket.author_avatar));
  item.append(build("p",ticket.message));
  return item;
}

export function setupSupport({rpc,action,feedback,errorText,displayDate,resetPassword,compactDatabase}) {
  const selectors = {support:"support-tickets",admin:"admin-results"};
  const offsets = {support:0,admin:0};
  const revisions = {support:0,admin:0};
  let adminView = null;
  const adminDialog = get("admin");
  const eventPicker = get("support-event");
  let eventsVersion = "";
  let pickerOffset = 0;
  let selectedOffset = 0;
  eventPicker.addEventListener("change",() => { selectedOffset = pickerOffset; });

  async function load(page) {
    const revision = ++revisions[page];
    const view = adminView;
    const offset = offsets[page];
    const target = get(selectors[page]);
    target.setAttribute("aria-busy","true");
    const paginated = page !== "admin" || view !== "database";
    get(page+"-prev").hidden = get(page+"-next").hidden = !paginated;
    get(page+"-prev").disabled = get(page+"-next").disabled = true;
    try {
      const rows = page === "support" ? await rpc("support_mine",{p_offset:offset})
        : await rpc("admin_data",{p_view:view,p_offset:offset});
      if (revision !== revisions[page]) return;
      target.replaceChildren(...(rows.length ? rows.map(row => render(page,view,row)) : [build("p","No hay registros en esta página.")]));
      get(page+"-next").disabled = rows.length < 20;
    } catch (error) {
      if (revision === revisions[page]) {
        target.replaceChildren();
        feedback(errorText(error),"error");
      }
    } finally {
      if (revision === revisions[page]) {
        get(page+"-prev").disabled = offset === 0;
        target.removeAttribute("aria-busy");
      }
    }
  }

  function render(page,view,row) {
    if (page === "support" || view === "support") {
      const item = ticketCard(row);
      if (page === "support") {
        if (row.response) item.append(build("h4","Respuesta de soporte"),build("p",row.response));
        return item;
      }
      const form = build("form");
      form.className = "nested";
      const state = build("select");
      for (const [value,label] of Object.entries(statuses)) state.add(new Option(label,value));
      state.value = row.status;
      const reply = build("textarea");
      reply.rows = 3;
      reply.maxLength = 2000;
      reply.value = row.response ?? "";
      labeled(form,"Estado",state);
      labeled(form,"Respuesta para el usuario",reply);
      submit(form,"Guardar revisión",action,async () => {
        await rpc("admin_support",{p_id:row.id,p_status:state.value,p_response:reply.value});
        await load("admin");
        feedback("Pedido actualizado.","success");
      });
      item.append(form);
      return item;
    }
    if (view === "database") return databaseCard(row,() => load("admin"),
      button => {
        if (!confirm("¿Ejecutar VACUUM FULL en la base de datos? Las tablas procesadas se bloquearán temporalmente.")) return;
        action(button,async () => {
          button.textContent = "Compactando…";
          try {
            const {before,after} = await compactDatabase();
            if (adminView === "database" && adminDialog.open) await load("admin");
            feedback("Compactación terminada. Antes: "+numberFormat.format(before / 1000000)+
              " MB. Después: "+numberFormat.format(after / 1000000)+" MB.","success");
          } finally {
            button.textContent = "Ejecutar VACUUM FULL";
          }
        });
      });
    if (view === "users") {
      const item = card(row.name || row.username || "Cuenta",
        [row.username,row.method,"Alta: "+stamp(row.created_at),"Último ingreso: "+stamp(row.last_sign_in_at)].filter(Boolean).join(" · "));
      if (!row.can_reset) return item;
      const details = build("details");
      details.append(build("summary","Restablecer contraseña"));
      const form = build("form");
      form.className = "nested";
      const password = input("password");
      const repeat = input("password");
      for (const field of [password,repeat]) {
        field.autocomplete = "new-password";
        field.required = true;
        field.minLength = 8;
      }
      details.addEventListener("toggle",() => { if (!details.open) form.reset(); });
      labeled(form,"Nueva contraseña",password);
      labeled(form,"Repetí la nueva contraseña",repeat);
      submit(form,"Restablecer contraseña",action,async () => {
        if (password.value !== repeat.value) throw new Error("Las contraseñas no coinciden.");
        if (new TextEncoder().encode(password.value).length > 72) throw new Error("Elegí una contraseña más corta.");
        if (!confirm("¿Restablecer la contraseña de "+(row.username || row.name)+"?")) return;
        const result = await resetPassword(row.id,password.value);
        form.reset();
        details.open = false;
        feedback(result === "updated" ? "Contraseña restablecida." :
          "Contraseña restablecida. El registro en el historial quedó pendiente.",result === "updated" ? "success" : "info");
      });
      details.append(form);
      item.append(details);
      return item;
    }
    if (view === "audit") {
      const item = card(auditLabels[row.action] || row.action,[stamp(row.at),row.target].filter(Boolean).join(" · "));
      item.append(actorBadge(row.actor || "Sistema o cuenta eliminada",row.actor_avatar));
      return item;
    }

    const item = card(row.title,[
      row.drawn ? "Realizado" : "Pendiente",row.count+" inscriptos",
      "Cierre: "+displayDate(row.close_date),"Entrega: "+displayDate(row.gift_date)
    ].join(" · "));
    if (view !== "active") return item;
    const details = build("details");
    details.append(build("summary","Editar sorteo"));
    const form = build("form");
    form.className = "nested";
    const title = input("text",row.title);
    title.maxLength=100;
    title.required=true;
    const close = input("date",row.close_date);
    const gift = input("date",row.gift_date);
    const cap = input("number",row.capacity);
    cap.min=Math.max(2,row.count);
    cap.max=50;
    const localToday = () => new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Argentina/Buenos_Aires"}).format(new Date());
    const reset = input("checkbox");
    const resetLabel = build("label","Anular las asignaciones y dejar el sorteo pendiente");
    resetLabel.prepend(reset);
    function syncDates() {
      const today = localToday();
      const rules = adminEditRules(row,close.value,today);
      const changed = close.value !== row.close_date;
      close.min = changed || row.close_date >= today ? today : row.close_date;
      gift.min = gift.value !== row.gift_date || row.gift_date >= today ? today : row.gift_date;
      cap.disabled = rules.capacityLocked;
      resetLabel.hidden = !rules.resetRequired;
      reset.required = rules.resetRequired;
      if (resetLabel.hidden) reset.checked = false;
    }
    close.addEventListener("input",syncDates);
    close.addEventListener("change",syncDates);
    gift.addEventListener("input",syncDates);
    gift.addEventListener("change",syncDates);
    syncDates();
    close.required=gift.required=true;
    labeled(form,"Título",title);
    labeled(form,"Cierre",close);
    labeled(form,"Entrega",gift);
    labeled(form,"Cupo fijo (vacío para ilimitado)",cap);
    form.append(resetLabel);
    submit(form,"Guardar cambios",action,async () => {
      syncDates();
      if (!form.reportValidity()) return;
      if (adminEditRules(row,close.value,localToday()).resetRequired && !reset.checked) {
        throw new Error("Para modificar el cierre de un sorteo realizado, marcá la opción de anular las asignaciones.");
      }
      if (reset.checked && !confirm("¿Anular las asignaciones actuales? Cuando cierre la inscripción, se podrá volver a sortear.")) return;
      await rpc("admin_reschedule",{p_id:row.id,p_title:title.value,p_close:close.value,p_gift:gift.value,
        p_capacity:cap.disabled ? row.capacity : (cap.value ? Number(cap.value) : null),p_reset:reset.checked});
      await load("admin");
      feedback("Sorteo actualizado.","success");
    });
    details.append(form);
    item.append(details);
    return item;
  }

  get("support-form").addEventListener("submit",event => {
    event.preventDefault();
    action(event.submitter,async () => {
      await rpc("support_create",{
        p_subject:get("support-subject").value,p_message:get("support-message").value,p_event:eventPicker.value || null
      });
      get("support-form").reset();
      offsets.support = 0;
      await load("support");
      feedback("Pedido enviado a administración.","success");
    });
  });
  for (const page of ["support","admin"]) {
    for (const [control,delta] of [["prev",-20],["next",20]]) {
      get(page+"-"+control).addEventListener("click",() => {
        offsets[page] = Math.max(0,offsets[page]+delta);
        load(page);
      });
    }
  }
  for (const option of get("admin-dashboard").querySelectorAll("[data-admin-view]")) {
    option.addEventListener("click",() => {
      adminView = option.dataset.adminView;
      offsets.admin = 0;
      get("admin-title").textContent = option.textContent;
      adminDialog.showModal();
      load("admin");
    });
  }
  adminDialog.addEventListener("close",() => {
    revisions.admin++;
    get("admin-results").replaceChildren();
  });

  return {
    show(target) {
      if (target === "#support") load("support");
    },
    events(rows,current,offset) {
      const key = JSON.stringify([offset,rows]);
      if (eventsVersion === key) return;
      const selected = eventPicker.value || (!eventsVersion && current) || "";
      const previous = eventPicker.selectedOptions[0];
      const options = rows.map(row => new Option(row.title,row.id));
      if (rows.some(row => row.id === selected)) selectedOffset = offset;
      else if (selected && selectedOffset !== offset && previous?.value === selected) {
        options.unshift(new Option(previous.text,selected));
      }
      pickerOffset = offset;
      eventsVersion = key;
      eventPicker.replaceChildren(new Option("Consulta general",""),...options);
      eventPicker.value = options.some(option => option.value === selected) ? selected : "";
    },
    reset() {
      for (const page of ["support","admin"]) {
        revisions[page]++;
        offsets[page] = 0;
        get(selectors[page]).replaceChildren();
      }
      get("support-form").reset();
      adminView = null;
      eventPicker.replaceChildren(new Option("Consulta general",""));
      eventsVersion = "";
    }
  };
}
