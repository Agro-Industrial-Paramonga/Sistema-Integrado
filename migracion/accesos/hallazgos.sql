-- Fase 1. Directorio y administración de Hallazgos. No cambia las claves existentes.
begin;
create extension if not exists pgcrypto with schema extensions;
alter table public.gerencias_acceso add column activo boolean not null default true;
alter table public.gerencias_acceso add column gestionado boolean not null default false;
revoke all on public.gerencias_acceso from public,anon,authenticated;
grant select(nombre,gerencia_key,desc_seccion,es_gerente,es_admin,activo) on public.gerencias_acceso to anon,authenticated;
revoke all on public.cierre_sesiones,public.cierre_usuarios,public.cierre_listado,public.cierre_compromisos from public,anon,authenticated;
create or replace function public.validar_acceso(p_nombre text,p_password text)
returns table(nombre text,es_admin boolean,gerencia_key text,es_gerente boolean,desc_seccion text)
language sql security definer set search_path='' as $$
 select u.nombre,u.es_admin,u.gerencia_key,u.es_gerente,u.desc_seccion from public.gerencias_acceso u
 where u.activo and u.nombre=p_nombre and case when u.gestionado then u.password=extensions.crypt(p_password,u.password) else u.password=p_password end
$$;
create or replace function public.cambiar_password_acceso(p_nombre text,p_actual text,p_nueva text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if p_nueva is null or length(p_nueva)<6 or octet_length(p_nueva)>72 then return false; end if;
 update public.gerencias_acceso set password=case when gestionado then extensions.crypt(p_nueva,extensions.gen_salt('bf',11)) else p_nueva end
 where nombre=p_nombre and activo and case when gestionado then password=extensions.crypt(p_actual,password) else password=p_actual end;
 return found;
end $$;

create function public.h_perfil() returns table(nombre text,es_admin boolean,es_gerente boolean,gerencia_key text,desc_seccion text)
language sql stable security definer set search_path='' as $$
 select u.nombre,u.es_admin,u.es_gerente,u.gerencia_key,u.desc_seccion
 from public.cierre_sesiones s join public.gerencias_acceso u using(nombre)
 where s.vence>now() and u.activo and s.token::text=current_setting('request.headers',true)::json->>'x-hallazgos'
$$;

create or replace function public.h_usuarios(accion text, datos jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 identificador uuid:=(datos->>'id')::uuid;
 anterior public.gerencias_acceso%rowtype;
 persona text:=trim(datos->>'nombre');
 g text:=datos->>'gerencia';
 a text:=nullif(datos->>'seccion','');
 clave text:=datos->>'clave';
begin
 if not exists(select from public.h_perfil() p where p.es_admin and p.nombre<>'Relaciones Laborales') then
   raise insufficient_privilege;
 end if;
 if accion='listar' then
   return jsonb_build_object(
    'perfiles',coalesce((select jsonb_agg(jsonb_build_object(
      'id',id,'nombre',nombre,'gerencia',gerencia_key,'seccion',desc_seccion,'activo',activo,
      'gerente',es_gerente,'protegido',es_admin or nombre='Relaciones Laborales'
    ) order by upper(nombre)) from public.gerencias_acceso),'[]'),
    'areas',coalesce((select jsonb_agg(x) from (select distinct "DESC_AREA" gerencia,"DESC_SECCION" seccion
      from public.hallazgos where trim("DESC_SECCION")<>'' and trim("DESC_AREA")<>'' and "DESC_AREA" not ilike '%senati%'
      and "DESC_AREA" not in ('Relaciones Laborales','GERENCIA LEGAL Y RELAC LABORAL')) x),'[]'));
 end if;
 if identificador is not null then
   select * into strict anterior from public.gerencias_acceso where id=identificador for update;
   if anterior.es_admin or anterior.nombre='Relaciones Laborales' then
     raise exception 'Este perfil especial es de solo lectura.';
   end if;
   delete from public.cierre_sesiones where nombre=anterior.nombre;
   if accion='eliminar' then
     delete from public.gerencias_acceso where id=identificador;
     return 'true';
   end if;
 end if;
 if persona is distinct from anterior.nombre then persona:=upper(persona); end if;
 if accion is distinct from 'guardar' or coalesce(length(persona),0) not between 2 and 100
   or persona ~ '[<>]' or persona in ('SEGURIDAD INDUSTRIAL','RELACIONES LABORALES')
   or exists(select from public.gerencias_acceso where upper(nombre)=upper(persona) and id is distinct from identificador)
   then raise exception 'Comprueba el usuario, la gerencia y la sección.'; end if;
 if identificador is null or g is distinct from anterior.gerencia_key or a is distinct from anterior.desc_seccion then
   if anterior.es_gerente or not exists(select from public.hallazgos where "DESC_AREA"=g and "DESC_SECCION"=a
     and trim(a)<>'' and trim(g)<>'' and g not ilike '%senati%' and g not in ('Relaciones Laborales','GERENCIA LEGAL Y RELAC LABORAL'))
   then raise exception 'Comprueba la gerencia y la sección.'; end if;
 end if;
 if (identificador is null or clave<>'') and (coalesce(length(clave),0)<10 or octet_length(clave)>72)
   then raise exception 'La contraseña debe tener al menos 10 caracteres y un máximo de 72 bytes.'; end if;
 if identificador is null then
   insert into public.gerencias_acceso(nombre,password,gerencia_key,desc_seccion,activo,gestionado,es_admin,es_gerente)
   values(persona,extensions.crypt(clave,extensions.gen_salt('bf',11)),g,a,(datos->>'activo')::boolean,true,false,false);
 else
   update public.gerencias_acceso set nombre=persona,gerencia_key=g,desc_seccion=a,activo=(datos->>'activo')::boolean,
     gestionado=case when clave<>'' then true else gestionado end,
     password=case when clave<>'' then extensions.crypt(clave,extensions.gen_salt('bf',11)) else password end
   where id=identificador;
 end if;
 return 'true';
end $$;

create function public.h_visible(g text,a text) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select from public.h_perfil() p where p.es_admin or p.nombre='Relaciones Laborales'
   or (p.es_gerente and p.gerencia_key in ('GERENCIA GENERAL','GERENCIA LEGAL Y RELAC LABORAL'))
   or (g=p.gerencia_key and (p.es_gerente or p.desc_seccion is null or a=p.desc_seccion)))
$$;
-- Compatibilidad temporal con la web anterior y el recordatorio sin sesión.
-- Las solicitudes del nuevo panel incluyen x-hallazgos. La fase 2 exige sesión en toda la API.
alter table public.hallazgos enable row level security;
create policy alcance_lectura on public.hallazgos as restrictive for select to anon,authenticated
 using (not (coalesce(nullif(current_setting('request.headers',true),''),'{}')::jsonb ? 'x-hallazgos') or public.h_visible("DESC_AREA","DESC_SECCION"));
do $$
declare t text;
begin
 foreach t in array array['imagenes_hallazgos','hallazgo_faltas','relaciones_casos','condiciones_inseguras_seleccionadas'] loop
   execute format('create policy alcance_registro on public.%I as restrictive for select to anon,authenticated
     using (exists(select from public.hallazgos h where h."COD_HALLAZGO"=%I::text))',t,
     case when t='condiciones_inseguras_seleccionadas' then 'codigo_hallazgo' else 'hallazgo_id' end);
 end loop;
end $$;

grant execute on function public.h_usuarios,public.h_perfil,public.h_visible to anon,authenticated;
notify pgrst,'reload schema';
commit;
