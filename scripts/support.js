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
function ticketCard(ticket) {
  const item = card(ticket.subject,[statuses[ticket.status],stamp(ticket.created_at),ticket.event,ticket.author].filter(Boolean).join(" · "));
  item.append(build("p",ticket.message));
  return item;
}

export function setupSupport({rpc,action,feedback,errorText,eventLink,displayDate}) {
  const selectors = {support:"support-tickets",admin:"admin-results"};
  const offsets = {support:0,admin:0};
  const revisions = {support:0,admin:0};
  const kind = get("admin-view");
  const eventPicker = get("support-event");
  let eventsVersion = "";

  async function load(page) {
    const revision = ++revisions[page];
    const view = kind.value;
    const offset = offsets[page];
    const target = get(selectors[page]);
    target.setAttribute("aria-busy","true");
    get(page+"-prev").disabled = get(page+"-next").disabled = true;
    try {
      const rows = page === "support" ? await rpc("support_mine",{p_offset:offset})
        : await rpc("admin_data",{p_view:view,p_offset:offset});
      if (revision !== revisions[page]) return;
      target.replaceChildren(...(rows.length ? rows.map(row => render(page,view,row)) : [build("p","No hay registros en esta página.")]));
      get(page+"-next").disabled = rows.length < 20;
    } catch (error) {
      if (revision === revisions[page]) target.replaceChildren(build("p",errorText(error)));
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
        feedback("Pedido actualizado.");
      });
      item.append(form);
      return item;
    }
    if (view === "users") return card(row.name || row.username || "Cuenta",
      [row.username,row.method,"Alta: "+stamp(row.created_at),"Último ingreso: "+stamp(row.last_sign_in_at)].filter(Boolean).join(" · "));
    if (view === "audit") return card(auditLabels[row.action] || row.action,
      [stamp(row.at),row.actor || "Sistema o cuenta eliminada",row.target].filter(Boolean).join(" · "));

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
    cap.min=2;
    cap.max=50;
    cap.disabled = close.disabled = gift.disabled = row.drawn;
    close.required=gift.required=true;
    labeled(form,"Título",title);
    labeled(form,"Cierre",close);
    labeled(form,"Entrega",gift);
    labeled(form,"Cupo fijo (opcional)",cap);
    submit(form,"Guardar cambios",action,async () => {
      await rpc("admin_edit",{p_id:row.id,p_title:title.value,p_close:close.value,p_gift:gift.value,
        p_capacity:cap.value ? Number(cap.value) : null});
      await load("admin");
      feedback("Sorteo actualizado.");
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
      feedback("Pedido enviado a administración.");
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
  kind.addEventListener("change",() => {
    offsets.admin = 0;
    load("admin");
  });

  return {
    show(target) {
      if (target === "#support") load("support");
      if (target === "#admin") load("admin");
    },
    events(events,current) {
      const active = events.filter(event => !event.historical);
      const key = JSON.stringify(active.map(event => [event.id,event.title]));
      if (eventsVersion === key) return;
      const selected = eventPicker.value || (!eventsVersion && current) || "";
      eventsVersion = key;
      eventPicker.replaceChildren(new Option("Consulta general",""),...active.map(event => new Option(event.title,event.id)));
      eventPicker.value = active.some(event => event.id === selected) ? selected : "";
    },
    reset() {
      for (const page of ["support","admin"]) {
        revisions[page]++;
        offsets[page] = 0;
        get(selectors[page]).replaceChildren();
      }
      get("support-form").reset();
      kind.value = "support";
      eventPicker.replaceChildren(new Option("Consulta general",""));
      eventsVersion = "";
    }
  };
}
