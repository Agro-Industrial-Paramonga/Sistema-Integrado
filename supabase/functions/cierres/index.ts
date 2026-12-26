import { createClient } from "npm:@supabase/supabase-js@2.118.0";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false, autoRefreshToken: false }
});
const bucket = db.storage.from("cierres-hallazgos");
const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Cache-Control": "no-store"
};
const enviar = (data: unknown) => Response.json(data, { headers });
const fallo = (error: string) => enviar({ error });

Deno.serve(async req => {
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (req.method !== "POST") return fallo("Método no permitido");
  try {
    const { accion, token, nombre, clave, filas, inicio, limite, codigo, rutas } = await req.json();
    if (accion === "sesion") {
      const { data, error } = await db.rpc("validar_acceso", { p_nombre: nombre, p_password: clave });
      if (error || data?.length !== 1 || data[0].nombre === "Relaciones Laborales" ||
          (data[0].es_admin && data[0].nombre !== "Seguridad Industrial")) {
        return fallo("Acceso no autorizado");
      }
      await db.from("cierre_sesiones").delete().lt("vence", new Date().toISOString());
      const sesion = await db.from("cierre_sesiones").insert({ nombre: data[0].nombre }).select("token").single();
      if (sesion.error) throw sesion.error;
      const { nombre: usuario, es_admin, gerencia_key, es_gerente, desc_seccion } = data[0];
      return enviar({ ...sesion.data, usuario: { nombre: usuario, es_admin, gerencia_key, es_gerente, desc_seccion } });
    }
    const { data: u, error: errorSesion } = await db.from("cierre_usuarios").select("*").eq("token", token).maybeSingle();
    if (errorSesion) throw errorSesion;
    if (!u || u.nombre !== nombre) return enviar({ vencida: true });
    if (accion === "salir") {
      await db.from("cierre_sesiones").delete().eq("token", token);
      return enviar({ ok: true });
    }
    const hora = 3600000;
    if (Date.parse(u.vence) < Date.now() + 7 * hora) {
      await db.from("cierre_sesiones").update({ vence: new Date(Date.now() + 8 * hora).toISOString() })
        .eq("token", token).eq("vence", u.vence);
    }
    const todos = u.es_admin || (u.es_gerente &&
      ["GERENCIA GENERAL", "GERENCIA LEGAL Y RELAC LABORAL"].includes(u.gerencia_key));
    const visibles = () => {
      let q = db.from("cierre_listado").select("*");
      if (!todos) {
        if (!u.gerencia_key) throw Error("Sin gerencia");
        q = q.eq("gerencia", u.gerencia_key);
        if (!u.es_gerente && u.desc_seccion) q = q.eq("area", u.desc_seccion);
      }
      return q;
    };
    if (accion === "listar" && Number.isSafeInteger(inicio) && inicio >= 0) {
      const { data, error } = await visibles().order("codigo").range(inicio, inicio + (limite === 1000 ? 999 : 249));
      if (error) throw error;
      return enviar(data);
    }
    if (accion === "ver") {
      const { data, error } = await visibles().eq("codigo", codigo).single();
      if (error || !data) return fallo("Compromiso no disponible");
      if (!data.archivos.length) return enviar([]);
      const fotos = await bucket.createSignedUrls(data.archivos, 900);
      if (fotos.error) throw fotos.error;
      return enviar(fotos.data);
    }
    if (!u.es_admin || u.nombre !== "Seguridad Industrial") return fallo("Se requiere acceso de Seguridad Industrial");
    if (accion === "guardar" && Array.isArray(filas) && filas.length) {
      const { error } = await db.from("cierre_compromisos").upsert(filas, { onConflict: "codigo" });
      if (error) return fallo(error.code === "23503" ? "Falta un hallazgo. Actualiza el maestro primero." : error.message);
      return enviar({ total: filas.length });
    }
    if (accion === "preparar" && Array.isArray(rutas) && rutas.length && rutas.length <= 12) {
      const patron = /^\d+\/\d+\/obs_\d+\.(jpg|png)$/;
      if (!rutas.every(r => typeof r === "string" && patron.test(r))) return fallo("Ruta inválida");
      const { data, error } = await db.from("cierre_compromisos").select("hallazgo,codigo")
        .in("codigo", rutas.map(r => r.split("/")[1]));
      if (error) throw error;
      const pares = new Set(data.map(c => c.hallazgo + "/" + c.codigo));
      if (rutas.some(r => !pares.has(r.split("/").slice(0,2).join("/")))) return fallo("Vínculo inválido");
      return enviar(await Promise.all(rutas.map(async ruta => {
        const { data } = await bucket.createSignedUploadUrl(ruta, { upsert: false });
        return data?.token ?? null;
      })));
    }
    return fallo("Operación no válida");
  } catch {
    return fallo("No se pudo procesar la solicitud de cierres. Revisa la configuración y vuelve a intentar.");
  }
});
