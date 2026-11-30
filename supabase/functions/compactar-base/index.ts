import postgres from "npm:postgres@3.4.7";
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

  const databaseUrl = Deno.env.get("SUPABASE_DB_URL");
  if (!databaseUrl) return respond(503,"unavailable");
  const sql = postgres(databaseUrl,{max:1,prepare:false,connect_timeout:5});
  try {
    const connection = await sql.reserve();
    try {
      const [lock] = await connection`select pg_try_advisory_lock(42901570234611) as acquired`;
      if (!lock.acquired) return respond(409,"in_progress");
      await connection`set statement_timeout = '85s'`;
      await connection`set lock_timeout = '2s'`;
      const [before] = await connection`select pg_database_size(current_database())::text as size`;
      await connection`vacuum (full, analyze, skip_locked)`.simple();
      const [after] = await connection`select pg_database_size(current_database())::text as size`;
      return Response.json({code:"completed",before:Number(before.size),after:Number(after.size)},{headers});
    } finally {
      connection.release();
    }
  } catch (error) {
    const code = (error as {code?:string})?.code;
    if (code === "57014" || code === "55P03") return respond(503,"interrupted");
    return respond(503,"unavailable");
  } finally {
    // Cierra la sesión y libera el advisory lock, incluso si falla el comando.
    await sql.end({timeout:2}).catch(() => {});
  }
});
