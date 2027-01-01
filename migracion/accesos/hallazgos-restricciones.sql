-- Fase 2. Requiere el frontend, cierres y el recordatorio actualizados.
begin;
drop policy alcance_lectura on public.hallazgos;
alter table public.hallazgos enable row level security;
create policy alcance_lectura on public.hallazgos as restrictive for select to anon,authenticated
 using (public.h_visible("DESC_AREA","DESC_SECCION"));
create policy alcance_alta on public.hallazgos as restrictive for insert to anon,authenticated
 with check (exists(select from public.h_perfil() where es_admin));
create policy alcance_edicion on public.hallazgos as restrictive for update to anon,authenticated
 using (exists(select from public.h_perfil() where es_admin));
-- Secreto de tarea exclusivamente para leer actos abiertos. Solo postgres puede ver el valor.
create schema h_interno;
revoke all on schema h_interno from public,anon,authenticated;
create table h_interno.recordatorio as select gen_random_uuid() as clave;
create function public.h_actos_abiertos() returns table("COD_HALLAZGO" text,"DESC_SECCION" text,
 "FECHA_ACONTECIMIENTO" text,"ACONTECIMIENTO" text,descripcion_acto text)
language plpgsql stable security definer set search_path='' as $$
begin
 if not exists(select from h_interno.recordatorio where clave::text=current_setting('request.headers',true)::json->>'x-recordatorio')
 then raise insufficient_privilege; end if;
 return query select h."COD_HALLAZGO"::text,h."DESC_SECCION"::text,h."FECHA_ACONTECIMIENTO"::text,h."ACONTECIMIENTO"::text,h.descripcion_acto
 from public.hallazgos h where h."ESTADO"='Abierto' and h."DESC_EVENTO"='Acto Subestandar' order by h."DESC_SECCION";
end $$;
grant execute on function public.h_actos_abiertos,public.h_usuarios,public.h_perfil,public.h_visible to anon,authenticated;
notify pgrst,'reload schema';
commit;
