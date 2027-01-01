-- Proyecto principal. Solo los objetos de EPPs y Uniformes.
begin;
create schema sst_acceso;
revoke all on schema sst_acceso from public, anon, authenticated;

create table public.epp_usuarios (
  id uuid primary key references auth.users on delete cascade,
  usuario uuid unique not null,
  gerencia text not null,
  nombre text unique not null,
  administrador boolean not null default false,
  activo boolean not null default true,
  check (not administrador or activo)
);
create unique index epp_un_admin on public.epp_usuarios(administrador) where administrador;
alter table public.epp_usuarios enable row level security;
revoke all on public.epp_usuarios from public,anon,authenticated;
grant select on public.epp_usuarios to authenticated;
grant all on public.epp_usuarios to service_role;

create function public.epp_permitido(modulo text) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.epp_usuarios
    where id=auth.uid() and activo and case modulo
      when 'admin' then administrador when 'epps' then true
      when 'uniformes' then true else false end)
$$;
revoke all on function public.epp_permitido(text) from public,anon;
grant execute on function public.epp_permitido(text) to authenticated, service_role;
create policy leer_perfil on public.epp_usuarios for select to authenticated
  using (id=(select auth.uid()) or (select public.epp_permitido('admin')));

create function public.epp_directorio() returns table(gerencia text,nombre text,usuario uuid)
language sql stable security definer set search_path='' as $$
  select u.gerencia,u.nombre,u.usuario from public.epp_usuarios u where activo order by 1,2
$$;
grant execute on function public.epp_directorio to anon,authenticated;

-- Conservar las operaciones que ya permitía cada política y exigir un permiso adicional.
do $$
declare t text; p record; modulo text;
begin
  foreach t in array string_to_array('gerencias,secciones,centros_costo,puestos,plazas,familias,epp,precios,personas,consumo,matriz_estandar,stock,config,uniformes_catalogo,uniformes_cargos,uniformes_matriz,uniformes_asignaciones,stock_corte,stock_minimo,solicitud,solicitud_item,epp_descartado,fichas_epp,consumo_posiciones_sap',',') loop
    modulo := case when t like 'uniformes_%' then 'uniformes' else 'epps' end;
    execute format('revoke all on public.%I from public,anon',t);
    execute format('alter table public.%I enable row level security',t);
    for p in select policyname from pg_policies where schemaname='public' and tablename=t and 'anon'=any(roles) loop
      execute format('alter policy %I on public.%I to authenticated',p.policyname,t);
    end loop;
    execute format('create policy exige_modulo on public.%I as restrictive for all to authenticated
      using ((select public.epp_permitido(%L))) with check ((select public.epp_permitido(%L)))',t,modulo,modulo);
  end loop;
  foreach t in array string_to_array('vw_epp_precio,vw_plazas,vw_matriz_sugerida,vw_matriz_adicional,vw_matriz_detalle,vw_costo_plaza,vw_consumo_plaza,vw_calidad_datos,vw_epp_base,vw_consumo_persona,vw_meta,vw_personas_maestro,vw_consumo_persona_agrupado,vw_uniformes_cargos_org,vw_uniformes_personas_org,vw_consumo_personas_resumen,vw_consumo_persona_detalle,vw_stock_epps,vw_consumo_mensual,vw_epp_sin_catalogo,vw_stock_control,vw_solicitud_estado',',') loop
    modulo := case when t like 'vw_uniformes_%' then 'uniformes' else 'epps' end;
    -- Las vistas de uniformes necesitan cruces internos con personas sin conceder acceso a la tabla.
    execute format('alter view public.%I set schema sst_acceso',t);
    execute format('alter view sst_acceso.%I set (security_invoker=false)',t);
    execute format('create view public.%I with (security_barrier=true) as
      select * from sst_acceso.%I where (select public.epp_permitido(%L))',t,t,modulo);
    execute format('revoke all on public.%I from public,anon,authenticated',t);
    execute format('grant select on public.%I to authenticated,service_role',t);
  end loop;
end $$;

-- Proteger también las operaciones que corren con permisos del propietario.
do $$
declare f record; argumentos text; modulo text;
begin
  for f in select oid,proname,pronargs,pg_get_function_arguments(oid) args,
      pg_get_function_identity_arguments(oid) firma,pg_get_function_result(oid) resultado
    from pg_proc where pronamespace='public'::regnamespace and proname=any(string_to_array(
      'agregar_ficha_epp,cargar_incremental_sap,cargar_stock_actual,cargar_todo,cargar_uniformes,consumo_personas_resumen_json,crear_solicitud,descartar_epp,eliminar_ficha_epp,eliminar_solicitud,estado_solicitud,estado_solpe,guardar_stock_minimo,leer_ficha_epp,listar_fichas_epp,recalcular_matriz,reconciliar_dnis_huerfanos,registrar_epps_nuevos,registrar_solpe',','))
  loop
    modulo := case when f.proname='cargar_uniformes' then 'uniformes' else 'epps' end;
    select coalesce(string_agg('$'||n,', ' order by n),'') into argumentos from generate_series(1,f.pronargs) n;
    execute format('alter function public.%I(%s) set schema sst_acceso',f.proname,f.firma);
    execute format('revoke all on function sst_acceso.%I(%s) from public,anon,authenticated',f.proname,f.firma);
    execute format('create function public.%I(%s) returns %s language plpgsql security definer set search_path=public,pg_temp as $fn$
      begin
        if not public.epp_permitido(%L) then raise insufficient_privilege; end if;
        return sst_acceso.%I(%s);
      end $fn$',f.proname,f.args,f.resultado,modulo,f.proname,argumentos);
    execute format('revoke all on function public.%I(%s) from public,anon',f.proname,f.firma);
    execute format('grant execute on function public.%I(%s) to authenticated',f.proname,f.firma);
  end loop;
end $$;
notify pgrst,'reload schema';
commit;
