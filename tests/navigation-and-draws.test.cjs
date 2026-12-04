const {test} = require("node:test");
const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const {runInNewContext} = require("node:vm");
const {join} = require("node:path");

const app = readFileSync(join(__dirname,"../scripts/app.js"),"utf8");
const html = readFileSync(join(__dirname,"../index.html"),"utf8");

function between(start,end) {
  const first = app.indexOf(start);
  const last = app.indexOf(end,first+start.length);
  assert.ok(first >= 0 && last > first, "Se encontró el bloque del código real");
  return app.slice(first,last);
}

function node() {
  return {
    hidden: true,
    showModal() { this.open = true; },
    close() { this.open = false; },
    children: [], attributes: new Map(),
    setAttribute(name,value) { this.attributes.set(name,value); },
    removeAttribute(name) { this.attributes.delete(name); },
    replaceChildren(...items) { this.children = items; },
    matches() { return !this.hidden; },
    focus() { this.focused = true; },
    addEventListener(name,handler) { this[name] = handler; }
  };
}

function fixture() {
  const nodes = Object.fromEntries([...html.matchAll(/\bid="([^"]+)"/g)].map(([,id])=>[id,node()]));
  const links = [...html.matchAll(/<a[^>]*href="(#[^"]+)"/g)]
    .filter(([,hash])=>["#history","#workspace","#create-panel","#admin","#support"].includes(hash))
    .map(([,hash])=>Object.assign(hash === "#support" ? nodes["support-link"] : node(),{hash}));
  nodes["quick-nav"].querySelectorAll = () => links.filter(link=>!["#support","#admin"].includes(link.hash));
  nodes["admin-link"].hash = "#admin";
  const window = node();
  const document = node();
  document.hidden = false;
  const views = [];
  const calls = [];
  const ctx = {
    window, document, location:{hash:""}, el:id=>nodes[id],
    uuid:/^[0-9a-f-]{36}$/i,
    signedIn:true, adminAllowed:false, current:null, shown:null, currentUser:"A",
    activeView:"#workspace", supportUI:{show:view=>views.push(view),events(){}},
    rpc(name,args) {
      return new Promise(resolve=>calls.push({name,args,resolve}));
    },
    drawCard: event => ({id:event.id,historical:event.historical}),
    closeReveal(){}, render(){},
    setInterval(fn,ms){ this.interval = {fn,ms}; }
  };
  ctx.setInterval = (fn,ms) => {ctx.interval={fn,ms};};
  runInNewContext([
    between('const quickNav =','const root ='),
    between('  let eventRequest =','  const svgIcon ='),
    between('  let listVersion =','  function errorText'),
    between('  function refreshVisibleDraws()','\n} catch {\n  hero.hidden')
  ].join("\n"),ctx);
  const take = name => {
    const index = calls.findIndex(call=>call.name===name);
    assert.notEqual(index,-1,"Se llamó RPC "+name);
    return calls.splice(index,1)[0];
  };
  return {ctx,nodes,links,views,calls,take,window,document};
}

test("el hash gobierna el enlace directo, la navegación y Atrás",()=>{
  const {ctx,nodes,links,views,window} = fixture();
  ctx.location.hash="#history";
  window.hashchange();
  assert.equal(nodes.history.hidden,false);
  assert.equal(nodes.workspace.hidden,true);
  const help=links.find(link=>link.hash==="#support");
  help.click({button:0,preventDefault(){}});
  assert.equal(ctx.location.hash,"#support");
  assert.equal(nodes.history.hidden,false,"la vista cambia a través de hashchange");
  window.hashchange();
  assert.equal(nodes.support.hidden,false);
  assert.equal(nodes.history.hidden,true);
  assert.equal(nodes["support-title"].focused,true);
  assert.equal(help.attributes.get("aria-current"),"location");
  ctx.location.hash="#history";
  window.hashchange();
  assert.equal(nodes.history.hidden,false);
  assert.equal(nodes.support.hidden,true);
  assert.equal(help.attributes.has("aria-current"),false);
  assert.deepEqual(views,["#history","#support","#history"]);
});

test("el hash de administración no abre vistas privadas sin permisos",()=>{
  const {ctx,nodes,window} = fixture();
  ctx.location.hash="#admin";
  window.hashchange();
  assert.equal(nodes.admin.hidden,true);
  assert.equal(nodes.workspace.hidden,false);
  ctx.adminAllowed=true;
  window.hashchange();
  assert.equal(nodes['admin-dashboard'].hidden,false);
  assert.equal(nodes.admin.open,undefined);
  ctx.signedIn=false;
  window.hashchange();
  assert.equal(nodes.admin.hidden,true);
  assert.equal(nodes.workspace.hidden,true);
});

const flush = () => new Promise(resolve=>setImmediate(resolve));
test("cada vista solicita su filtro y el refresco conserva la página",async ()=>{
  const {ctx,nodes,take,window} = fixture();
  ctx.interval.fn();
  const first = take("list_page");
  assert.equal(first.args.p_view,"workspace");
  first.resolve({rows:Array.from({length:20},(_,id)=>({id})),has_more:true});
  await flush();
  nodes["workspace-draw-next"].click();
  const next = take("list_page");
  assert.equal(next.args.p_offset,20);
  next.resolve({rows:[{id:"último"}],has_more:false});
  await flush();
  assert.equal(nodes["workspace-draw-next"].disabled,true);
  ctx.interval.fn();
  const refresh = take("list_page");
  assert.equal(refresh.args.p_offset,20);
  for (const view of ["history","support"]) {
    ctx.location.hash="#"+view;
    window.hashchange();
    const call = take("list_page");
    assert.equal(call.args.p_view,view);
    assert.equal(call.args.p_offset,0);
    call.resolve({rows:[],has_more:false});
    await flush();
    assert.equal(nodes[view+"-draw-pages"].hidden,true);
  }
  refresh.resolve({rows:[{id:"tardío"}],has_more:false});
  await flush();
  assert.equal(nodes.mine.children[0].id,"último");
});

test("volver a la pestaña reconsulta la lista y el detalle",async ()=>{
  const {ctx,document,take,calls,nodes} = fixture();
  ctx.current="2f214674-e609-4b38-907f-ae1b5e499686";
  document.hidden=true;
  ctx.interval.fn();
  assert.equal(calls.length,0);
  document.hidden=false;
  document.visibilitychange();
  take("event_detail").resolve({});
  take("list_page").resolve({rows:[{id:"entrega",historical:true}],has_more:false});
  await flush();
  assert.equal(nodes.mine.children[0].id,"entrega");
});

test("una respuesta vieja no revierte el histórico ni pinta datos tras cerrar sesión",async ()=>{
  const {ctx,take,nodes} = fixture();
  ctx.interval.fn();
  const old=take("list_page");
  ctx.interval.fn();
  take("list_page").resolve({rows:[{id:"entrega",historical:true}],has_more:false});
  await flush();
  old.resolve({rows:[{id:"anterior"}],has_more:false});
  await flush();
  assert.equal(nodes.mine.children[0].id,"entrega");
  ctx.interval.fn();
  ctx.signedIn=false;
  ctx.currentUser=null;
  take("list_page").resolve({rows:[{id:"dato-tardio",historical:true}],has_more:false});
  await flush();
  assert.equal(nodes.mine.children[0].id,"entrega");
});

test("el calendario alinea las semanas de lunes a domingo y marca los hitos", () => {
  const nodes = Object.fromEntries(
    ["calendar-month","calendar-days","calendar-prev","calendar-next"].map(id => [id,node()])
  );
  const event = {today:"2026-11-29", close:"2026-11-29", gift:"2026-12-25", drawn:true, draw_date:"2026-11-29"};
  const ctx = {
    el: id => nodes[id],
    shown: event,
    document: {createElement() {
      return Object.assign(node(), {classList: new Set(), append(...items) { this.children.push(...items); }});
    }}
  };
  runInNewContext([
    between('const dateFmt =','const localDate ='),
    between('  const calendarFormat =','  const datePicker ='),
    'renderEventCalendar(shown);'
  ].join("\n"),ctx);
  assert.equal(nodes["calendar-month"].textContent,"Noviembre 2026");
  const rows = () => nodes["calendar-days"].children;
  const day = date => rows().flatMap(row => row.children).find(cell => cell.children[0]?.dateTime === date);
  assert.equal(rows()[0].children[6].children[0].dateTime,"2026-11-01");
  assert.ok(rows().every(row => row.children.length === 7));
  const today = day(event.today);
  assert.equal(day("2026-11-28").className,undefined);
  assert.equal(today.className,"calendar-in-range");
  assert.ok(today.classList.has("calendar-range-start"));
  assert.equal(today.children[0].attributes.get("aria-current"),"date");
  assert.deepEqual(today.children.slice(1).map(marker => marker.title),["Cierre de inscripción","Sorteo realizado"]);
  nodes["calendar-next"].click();
  assert.equal(nodes["calendar-month"].textContent,"Diciembre 2026");
  assert.equal(day("2026-12-01").className,"calendar-in-range");
  assert.ok(day(event.gift).classList.has("calendar-range-end"));
  assert.equal(day("2026-12-26").className,undefined);
  assert.equal(day(event.gift).children[1].title,"Entrega del regalo");
  nodes["calendar-prev"].click();
  assert.equal(day(event.today).children.length,3);
});

test("el menú muestra las etiquetas nuevas y copiar tiene un nombre accesible", () => {
  assert.match(html, /href="#workspace"[^>]*>[^]*?<img[^>]*>Mis sorteos<\/a>/);
  assert.match(html, /href="#create-panel"[^>]*>[^]*?<img[^>]*>Nuevo<\/a>/);
  assert.match(html, /id="invite" readonly>\s*<button id="copy"[^>]*aria-label="Copiar enlace"[^]*?<\/span><\/button>/);
});

test("el detalle distingue inscripción cerrada, sorteo realizado e histórico", () => {
  const ctx = {event:{today:"2026-11-29",close:"2026-11-29",gift:"2026-12-25",open:false,total:2,drawn:true,draw_date:"2026-11-29"}};
  runInNewContext([
    between('const dateFmt =','const localDate ='),
    app.match(/const daysBetween =[\s\S]*?\n};/)[0],
    between('  function eventMilestoneStatuses(event)','  function render(event)'),
    'this.status = () => eventMilestoneStatuses(event);'
  ].join("\n"),ctx);
  assert.match(ctx.status().close,/Inscripción cerrada.*Hoy/);
  assert.match(ctx.status().draw,/Sorteo realizado/);
  assert.equal(ctx.status().historical,false);
  ctx.event.today = "2026-12-25";
  assert.equal(ctx.status().historical,true);
  ctx.event.drawn = false;
  assert.equal(ctx.status().historical,false);
  assert.match(ctx.status().draw,/Pendiente/);
});

test("la lista usa el avatar guardado, ofrece iniciales y limpia los datos al ocultarse", () => {
  const nodes = Object.fromEntries(
    ["participants","participants-title","participants-empty","participants-list"].map(id => [id,node()])
  );
  const ctx = {
    el: id => nodes[id],
    document: {createElement(tag) {
      return Object.assign(node(), {tag, append(...items) { this.children.push(...items); }});
    }}
  };
  runInNewContext(between('  function renderParticipants(event)','  function render(event)') +
    "\nthis.render = renderParticipants;",ctx);
  ctx.render({participant_profiles:[{name:"Ana Pérez",avatar:"data:image/webp;base64,AA=="},{name:"Érica Gómez"}]});
  assert.equal(nodes.participants.open,true);
  nodes.participants.open = false;
  ctx.render({participants:["Ana Pérez","Érica Gómez"]});
  assert.equal(nodes.participants.open,false);
  ctx.render({participant_profiles:[{name:"Ana Pérez",avatar:"data:image/webp;base64,AA=="},{name:"Érica Gómez"}]});
  const [first,second] = nodes["participants-list"].children;
  assert.equal(first.children[0].tag,"img");
  assert.equal(first.children[1].textContent,"Ana Pérez");
  assert.equal(second.children[0].textContent,"ÉG");
  ctx.render({participants:null,participant_profiles:null});
  assert.equal(nodes.participants.hidden,true);
  assert.equal(nodes["participants-list"].children.length,0);
  ctx.render({participants:Array(11).fill("Ana Pérez")});
  assert.equal(nodes.participants.open,false);
  ctx.render({participants:null});
  ctx.render({participants:Array(10).fill("Ana Pérez")});
  assert.equal(nodes.participants.open,true);
});

test("el detalle muestra las acciones y los participantes arriba del calendario", () => {
  assert.match(html, /id="event-title"[\s\S]*?id="share"[\s\S]*?id="personal"[\s\S]*?id="participants"[\s\S]*?class="event-calendar"/);
});

test("los códigos escritos a mano se normalizan y conservan los enlaces UUID", () => {
  const ctx = {
    URL, URLSearchParams,
    location:{href:"https://example.test/amigo-invisible/?s=abcdef-123456",search:"?s=abcdef-123456"}
  };
  runInNewContext(between('const root =','function whatsappUrl') + between('const params =','const dateFmt =') +
    "\nthis.links = {eventLink,invitation,invitationKey,normalizeDrawCode};",ctx);
  const {eventLink,invitation,invitationKey,normalizeDrawCode} = ctx.links;
  const legacy = "2f214674-e609-4b38-907f-ae1b5e499686";
  assert.equal(invitation,"ABCDEF123456");
  assert.equal(normalizeDrawCode(" abcd ef-123456 "),"ABCDEF123456");
  assert.equal(normalizeDrawCode("ABCDEF12345Z"),null);
  assert.equal(invitationKey(legacy),legacy);
  assert.equal(eventLink(invitation),"https://example.test/amigo-invisible/?s=ABCDEF123456");
  assert.equal(eventLink(legacy),"https://example.test/amigo-invisible/?sorteo="+legacy);
});

test("la invitación corta se resuelve antes de consultar el detalle", async () => {
  const {ctx,take} = fixture();
  ctx.current = "ABCDEF123456";
  const id = "2f214674-e609-4b38-907f-ae1b5e499686";
  const loading = ctx.interval.fn();
  take("list_page").resolve({rows:[],has_more:false});
  take("resolve_code").resolve(id);
  await flush();
  take("event_detail").resolve({});
  await loading;
  await flush();
  assert.equal(ctx.current,id);
});

test("el cierre debe ser posterior a hoy y anterior a la entrega", () => {
  const ctx = {};
  runInNewContext(between('function validCreateDates','el("mode").addEventListener') +
    "\nthis.valid = validCreateDates;",ctx);
  assert.equal(ctx.valid("2026-11-30","2026-12-01","2026-11-29"),true);
  assert.equal(ctx.valid("2026-11-29","2026-12-01","2026-11-29"),false);
  assert.equal(ctx.valid("2026-12-01","2026-12-01","2026-11-29"),false);
  assert.equal(ctx.valid("2026-12-02","2026-12-01","2026-11-29"),false);
  assert.equal(ctx.valid("","2026-12-01","2026-11-29"),false);
});

test("el sorteo directo abre el detalle modal con Mis sorteos detrás", () => {
  const {ctx,nodes,window} = fixture();
  ctx.current = "2f214674-e609-4b38-907f-ae1b5e499686";
  ctx.shown = {};
  window.hashchange();
  assert.equal(nodes.event.open,true);
  assert.equal(nodes.workspace.hidden,false);
  ctx.location.hash = "#history";
  window.hashchange();
  assert.equal(nodes.event.open,false);
  assert.equal(nodes.history.hidden,false);
});

test("la inscripción informa por separado los errores de nombre y celular", () => {
  const ctx = {};
  runInNewContext(between('  function enrollmentErrors','  function showEnrollmentField') +
    "\nthis.validate = enrollmentErrors; this.field = enrollmentField;",ctx);
  assert.equal(ctx.validate("Pepa","123","bad").join(","),"full-name,phone,email");
  assert.equal(ctx.validate("Juana Pérez","+54 9 11 1234 5678","pepa@amigo-invisible.invalid").length,0);
  assert.equal(ctx.field({code:"23514",message:"members_phone_check"}),"phone");
  assert.equal(ctx.field({code:"P0001",message:"El cupo ya se completó."}),null);
});
