const {test}=require("node:test");
const assert=require("node:assert/strict");
const {readFileSync}=require("node:fs");
const {runInNewContext}=require("node:vm");
const {join}=require("node:path");
const app=readFileSync(join(__dirname,"../scripts/app.js"),"utf8");
const html=readFileSync(join(__dirname,"../index.html"),"utf8");
test("WhatsApp sin destinatario y con texto y enlace codificados",()=>{
 const calls=[]; const ctx={window:{open:(...args)=>calls.push(args)}};
 runInNewContext(app.slice(app.indexOf("function whatsappUrl("),app.indexOf("const siteMessage")),ctx);
 const url="https://example.org/fork/?s=ABC&x=1"; const message="🎁 Sorteo: Año nuevo";
 ctx.shareWhatsApp(message,url);
 const parsed=new URL(calls[0][0]);
 assert.equal(parsed.origin,"https://wa.me"); assert.equal(parsed.pathname,"/");
 assert.equal(parsed.searchParams.get("text"),message+"\n\n"+url);
 assert.deepEqual(calls[0].slice(1),["_blank","noopener,noreferrer"]);
});
test("accesos públicos y de invitación presentes",()=>{
 assert.equal((html.match(/id="whatsapp-site"/g) ?? []).length, 1);
 assert.match(html, /id="whatsapp-site"[^>]*aria-label="Compartir sitio por WhatsApp"/);
 assert.doesNotMatch(html, /id="whatsapp-(login|guest)"/);
 assert.match(html, /id="whatsapp-invite"/);
 assert.ok(app.includes("shareWhatsApp(siteMessage, root.href)"));
 assert.ok(app.includes("shareActions.append(share, whatsapp)"));
 assert.ok(app.includes("if (!shown?.owner) return;"));
});

const floatingShare = readFileSync(join(__dirname, "../scripts/floating-share.js"), "utf8");

function setupButton(storage = new Map()) {
  const button = new EventTarget();
  const window = new EventTarget();
  const document = new EventTarget();
  let shares = 0;
  let modal = false;
  document.documentElement = {clientWidth:360, clientHeight:600};
  document.querySelector = selector => selector === "dialog[open]" && modal;
  button.style = {};
  button.getBoundingClientRect = () => ({
    left:parseFloat(button.style.left ?? 288), top:parseFloat(button.style.top ?? 500),
    width:56, height:56
  });
  button.setPointerCapture = () => {};
  const attributes = new Map();
  button.setAttribute = (name, value) => attributes.set(name, value);
  button.removeAttribute = name => attributes.delete(name);
  button.hasAttribute = name => attributes.has(name);
  const localStorage = {getItem:key => storage.get(key) ?? null, setItem:(key,value) => storage.set(key,value)};
  runInNewContext(floatingShare.replace("export ", "") + "\nsetupFloatingShare(button, share);", {
    button, document, window, localStorage, location:{pathname:"/fork/"}, share:() => shares++
  });

  function send(type, props = {}) {
    const event = Object.assign(new Event(type, {cancelable:true}), props);
    button.dispatchEvent(event);
    return event;
  }

  function point(type, clientX, clientY, pointerType) {
    send(type, {clientX, clientY, pointerType, pointerId:1, isPrimary:true, button:0});
  }

  return {
    button, point, send, shares:() => shares,
    showModal:() => { modal = true; },
    closeModal:() => { modal = false; document.dispatchEvent(new Event("close")); },
    resize:width => {
      document.documentElement.clientWidth = width;
      window.dispatchEvent(new Event("resize"));
    }
  };
}

test("mouse y touch distinguen el arrastre del clic y respetan los límites", () => {
  for (const pointerType of ["mouse", "touch"]) {
    const {button, point, send, shares} = setupButton();
    point("pointerdown", 305, 515, pointerType);
    assert.equal(button.hasAttribute("data-pressed"), true);
    point("pointermove", 308, 518, pointerType);
    point("pointerup", 308, 518, pointerType);
    assert.equal(button.hasAttribute("data-pressed"), false);
    send("click", {detail:1});
    assert.equal(shares(), 1);
    assert.equal(button.style.left, undefined);

    point("pointerdown", 305, 515, pointerType);
    point("pointermove", -40, 800, pointerType);
    point("pointerup", -40, 800, pointerType);
    send("click", {detail:1});
    assert.equal(shares(), 1);
    assert.equal(button.style.left, "8px");
    assert.equal(button.style.top, "536px");
    send("click", {detail:0});
    assert.equal(shares(), 2);
  }
});

test("las flechas mueven el botón y su posición se restaura al recargar y al cerrar un diálogo", () => {
  const storage = new Map();
  const first = setupButton(storage);
  assert.equal(first.send("keydown", {key:"ArrowLeft"}).defaultPrevented, true);
  assert.equal(first.button.style.left, "264px");

  const second = setupButton(storage);
  assert.equal(second.button.style.left, "264px");
  second.showModal();
  second.resize(220);
  assert.equal(second.button.style.left, "264px");
  second.closeModal();
  assert.equal(second.button.style.left, "156px");
  second.resize(360);
  assert.equal(second.button.style.left, "264px");
});
