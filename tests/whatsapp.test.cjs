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
 for(const id of ["whatsapp-login","whatsapp-guest","whatsapp-invite"]) assert.ok(html.includes('id="'+id+'"'));
 assert.ok(app.includes("shareWhatsApp(siteMessage, root.href)"));
 assert.ok(app.includes("shareActions.append(share, whatsapp)"));
 assert.ok(app.includes("if (!shown?.owner) return;"));
});
