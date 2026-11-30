const {test} = require("node:test");
const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const {join} = require("node:path");
const {stripTypeScriptTypes} = require("node:module");
const {runInNewContext} = require("node:vm");

const source = readFileSync(join(__dirname,"../supabase/functions/restablecer-contrasena/index.ts"),"utf8");
const handler = stripTypeScriptTypes(source.replace(/^import .*\n/,""));
const userId = "00000000-0000-4000-8000-000000000001";
const origin = "https://christiangrimberg.github.io";

function fixture({valid = true, admin = true, social = false} = {}) {
  const calls = [];
  const target = {
    email:"cuenta@amigo-invisible.invalid", app_metadata:{amigo_auth:"username"},
    identities:[{provider:social ? "google" : "email"}]
  };
  let serve;
  runInNewContext(handler,{
    TextDecoder, TextEncoder, Response,
    Deno:{env:{get:key=>key},serve:fn=>{serve=fn;}},
    createClient(_url,key) {
      if (key === "SUPABASE_ANON_KEY") return {rpc:async () => ({data:admin})};
      return {
        auth:{
          getUser:async () => ({data:{user:valid ? {id:"actor"} : null}}),
          admin:{
            getUserById:async () => ({data:{user:target}}),
            updateUserById:async () => {calls.push("update"); return {};}
          }
        },
        rpc:async (_name,params) => {calls.push(params); return {};}
      };
    }
  });
  return {calls,request:()=>serve(new Request(origin+"/",{
    method:"POST",headers:{Origin:origin,Authorization:"Bearer test"},
    body:JSON.stringify({userId,password:"example-only-8"})
  }))};
}

test("una sesión inválida, un usuario sin rol o una cuenta social impiden el cambio",async () => {
  for (const [options,status] of [[{valid:false},401],[{admin:false},403],[{social:true},400]]) {
    const {calls,request} = fixture(options);
    assert.equal((await request()).status,status);
    assert.equal(calls.length,0);
  }
});

test("un administrador puede restablecer una cuenta local y auditarla sin contraseña",async () => {
  const {calls,request} = fixture();
  assert.equal((await (await request()).json()).code,"updated");
  assert.equal(calls[0],"update");
  assert.equal(JSON.stringify(calls[1]),JSON.stringify({p_actor:"actor",p_target:userId}));
});
