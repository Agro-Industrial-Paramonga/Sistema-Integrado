import { createClient } from "npm:@supabase/supabase-js@2.118.0";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { autoRefreshToken: false, persistSession: false }
});
const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Cache-Control": "no-store"
};
const responder = (mensaje: string, status: number) => Response.json({ mensaje }, { headers, status });
Deno.serve(async req => {
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (req.method !== "POST") return responder("Método inválido", 405);
  try {
    const jwt = req.headers.get("Authorization")?.match(/^Bearer (.+)$/)?.[1];
    if (!jwt) return responder("Inicia sesión", 401);
    const { data: { user } } = await db.auth.getUser(jwt);
    if (!user) return responder("Sesión vencida", 401);
    const { data: admin } = await db.from("epp_usuarios").select("id")
      .eq("id", user.id).eq("activo", true).eq("administrador", true).maybeSingle();
    if (!admin) return responder("Acceso denegado", 403);
    const { accion, id, nombre, gerencia, clave, activo } = await req.json();
    const propio = id === admin.id;
    if (id) {
      if (propio && (accion !== "guardar" || activo !== true)) {
        return responder("No puedes suspender ni eliminar tu acceso de administrador.", 403);
      }
      const { data: cuenta } = await db.from("epp_usuarios").select("id")
        .eq("id", id).eq("administrador", propio).maybeSingle();
      if (!cuenta) return responder("Cuenta no editable.", 403);
      if (accion === "eliminar") {
        const baja = await db.auth.admin.deleteUser(cuenta.id);
        return baja.error ? responder("No se pudo eliminar.", 409) : responder("Usuario eliminado.", 200);
      }
    }
    if (accion !== "guardar" || typeof nombre !== "string" || !nombre.trim() || nombre.length > 100 ||
        typeof gerencia !== "string" || !gerencia.trim() || gerencia.length > 100 ||
        typeof activo !== "boolean" || typeof clave !== "string" ||
        ((!id || clave) && (clave.length < 10 || new TextEncoder().encode(clave).length > 72))) {
      return responder("Revisa el nombre, la gerencia y la contraseña (mínimo 10 caracteres).", 400);
    }
    const perfil = { nombre: nombre.trim().toUpperCase(), gerencia: gerencia.trim().toUpperCase(), activo };
    if (id) {
      const cambio = await db.from("epp_usuarios").update(perfil).eq("id", id).eq("administrador", propio).select("id").single();
      if (cambio.error) return responder("No se pudo guardar. Comprueba el nombre.", 409);
      if (clave && (await db.auth.admin.updateUserById(id, { password: clave })).error) {
        return responder("Perfil actualizado, pero la contraseña no cambió.", 409);
      }
      return responder("Usuario actualizado.", 200);
    }
    const usuario = crypto.randomUUID();
    const { data, error } = await db.auth.admin.createUser({
      email: usuario + "@sst.invalid", email_confirm: true, password: clave
    });
    if (error || !data.user) return responder("No se pudo crear la cuenta.", 409);
    const alta = await db.from("epp_usuarios").insert({ ...perfil, id: data.user.id, usuario });
    if (alta.error) {
      await db.auth.admin.deleteUser(data.user.id);
      return responder("No se pudo crear el perfil. Comprueba el nombre.", 409);
    }
    return responder("Usuario creado.", 201);
  } catch {
    return responder("No se pudo completar la operaci?n.", 400);
  }
});
