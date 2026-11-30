const {test} = require("node:test");
const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const {join} = require("node:path");
const {stripTypeScriptTypes} = require("node:module");
const {runInNewContext} = require("node:vm");

const source = readFileSync(join(__dirname,"../supabase/functions/compactar-base/index.ts"),"utf8");
const handler = stripTypeScriptTypes(source.replace(/^import .*\n/gm,""));
const origin = "https://christiangrimberg.github.io";

function fixture({admin = true, locked = false} = {}) {
  let serve;
  let size = 1200;
  const commands = [];
  const connection = ([query]) => {
    commands.push(query);
    if (query.startsWith("select pg_try_advisory_lock")) return [{acquired:!locked}];
    if (query.startsWith("select pg_database_size")) return [{size}];
    if (query.startsWith("vacuum")) return {simple:async () => {size = 1000;}};
  };
  connection.release = () => {commands.push("release");};
  runInNewContext(handler,{
    Response,
    Deno:{env:{get:key=>key},serve:fn=>{serve=fn;}},
    createClient:()=>({
      auth:{getUser:async ()=>({data:{user:{id:"actor"}}})},
      rpc:async ()=>({data:admin})
    }),
    postgres:()=>({reserve:async ()=>connection,end:async ()=>{commands.push("end");}})
  });
  return {commands,request:()=>serve(new Request(origin+"/",{
    method:"POST",headers:{Origin:origin,Authorization:"Bearer test"}
  }))};
}

test("la compactación verifica el rol y rechaza ejecuciones simultáneas", async () => {
  const forbidden = fixture({admin:false});
  assert.equal((await forbidden.request()).status,403);
  assert.deepEqual(forbidden.commands,[]);
  const busy = fixture({locked:true});
  assert.equal((await busy.request()).status,409);
  assert.ok(busy.commands.every(query=>!query.startsWith("vacuum")));
  assert.equal(busy.commands.at(-1),"end");
});

test("la compactación ejecuta un comando fijo y devuelve las dos mediciones", async () => {
  const {commands,request} = fixture();
  assert.deepEqual(await (await request()).json(),{code:"completed",before:1200,after:1000});
  assert.ok(commands.includes("vacuum (full, analyze, skip_locked)"));
  assert.equal(commands.at(-1),"end");
});
