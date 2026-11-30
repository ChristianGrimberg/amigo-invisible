import { createClient } from "npm:@supabase/supabase-js@2.89.0";

const origin = "https://christiangrimberg.github.io";
const url = Deno.env.get("SUPABASE_URL")!;
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const auth = {persistSession:false,autoRefreshToken:false};
const server = createClient(url,serviceKey,{auth});
const headers = {
  "Access-Control-Allow-Origin":origin,
  "Access-Control-Allow-Methods":"POST, OPTIONS",
  "Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info, x-region, x-sb-client-platform, x-sb-client-platform-version, x-sb-client-runtime, x-sb-client-runtime-version",
  "Cache-Control":"no-store",
  "Vary":"Origin"
};
const respond = (status:number,code:string) => Response.json({code},{status,headers});

Deno.serve(async request => {
  if (request.headers.get("Origin") !== origin) return respond(403,"forbidden");
  if (request.method === "OPTIONS") return new Response(null,{status:204,headers});
  if (request.method !== "POST") return respond(405,"method_not_allowed");
  const token = request.headers.get("Authorization")?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token) return respond(401,"unauthorized");
  const {data:identity,error:identityError} = await server.auth.getUser(token);
  if (identityError || !identity.user) return respond(401,"unauthorized");
  const caller = createClient(url,Deno.env.get("SUPABASE_ANON_KEY")!,{auth,global:{headers:{Authorization:"Bearer "+token}}});
  const {data:allowed,error:permissionError} = await caller.rpc("amigo_is_admin");
  if (permissionError || allowed !== true) return respond(403,"forbidden");

  let input;
  try {
    const reader = request.body?.getReader();
    if (!reader) return respond(400,"invalid_input");
    const decoder = new TextDecoder();
    let body = "";
    let size = 0;
    while (true) {
      const {done,value} = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 1024) { await reader.cancel(); return respond(413,"invalid_input"); }
      body += decoder.decode(value,{stream:true});
    }
    input = JSON.parse(body + decoder.decode());
  } catch { return respond(400,"invalid_input"); }
  const {userId,password} = input ?? {};
  if (typeof userId !== "string" || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(userId) ||
      typeof password !== "string" || password.length < 8 || new TextEncoder().encode(password).length > 72) {
    return respond(400,"invalid_input");
  }
  const {data:target,error:targetError} = await server.auth.admin.getUserById(userId);
  if (targetError || !target.user) return respond(404,"not_found");
  if (target.user.app_metadata.amigo_auth !== "username" ||
      !target.user.email?.endsWith("@amigo-invisible.invalid") ||
      target.user.identities?.some(identity => identity.provider !== "email")) {
    return respond(400,"social_account");
  }
  const {error:updateError} = await server.auth.admin.updateUserById(userId,{password});
  if (updateError) return respond(400,updateError.code === "weak_password" ? "weak_password" : "update_failed");
  const {error:auditError} = await server.rpc("amigo_log_password_reset",{p_actor:identity.user.id,p_target:userId});
  return respond(200,auditError ? "updated_without_audit" : "updated");
});
