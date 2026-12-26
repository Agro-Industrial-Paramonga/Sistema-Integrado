-- Ejecutar únicamente en el proyecto de Hallazgos.
begin;
create table if not exists public.cierre_sesiones (
 token uuid primary key default gen_random_uuid(),
 nombre text not null,
 vence timestamptz not null default now() + interval '8 hours'
);
create table if not exists public.cierre_compromisos (
 codigo text primary key check (codigo ~ '^[0-9]+$'),
 hallazgo text not null references public.hallazgos("COD_HALLAZGO") check (hallazgo ~ '^[0-9]+$'),
 ingreso date, plazo date, prioridad text, responsable text, compromiso text, observacion text,
 cierre date, verificado date, estado text, verificacion text,
 fotos integer not null check (fotos >= 0)
);
create index if not exists cierre_por_hallazgo on public.cierre_compromisos(hallazgo);
alter table public.cierre_sesiones enable row level security;
alter table public.cierre_compromisos enable row level security;
revoke all on public.cierre_sesiones, public.cierre_compromisos from public, anon, authenticated;
grant select, insert, update, delete on public.cierre_sesiones to service_role;
grant select, insert, update on public.cierre_compromisos to service_role;

create or replace function public.cierre_mantener_vinculo() returns trigger
language plpgsql set search_path = '' as $$
begin
 if old.hallazgo <> new.hallazgo then
   raise exception 'El compromiso % ya pertenece al hallazgo %', old.codigo, old.hallazgo;
 end if;
 return new;
end $$;
drop trigger if exists cierre_vinculo on public.cierre_compromisos;
create trigger cierre_vinculo before update on public.cierre_compromisos
for each row execute function public.cierre_mantener_vinculo();

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('cierres-hallazgos','cierres-hallazgos',false,10485760,array['image/jpeg','image/png'])
on conflict(id) do update set public=false;
-- Una política amplia de otro módulo tampoco debe dar acceso al bucket privado.
drop policy if exists cierres_privados on storage.objects;
create policy cierres_privados on storage.objects as restrictive for all to anon, authenticated
 using (bucket_id <> 'cierres-hallazgos') with check (bucket_id <> 'cierres-hallazgos');

create or replace view public.cierre_listado as
select c.*, h."DESC_AREA" as gerencia, h."DESC_SECCION" as area,
 h."FECHA_ACONTECIMIENTO" as fecha, h."ACONTECIMIENTO" as descripcion,
 h."ESTADO" as estado_actual, coalesce(f.archivos, array[]::text[]) as archivos
from public.cierre_compromisos c join public.hallazgos h on h."COD_HALLAZGO"=c.hallazgo
left join (
 select split_part(name,'/',1) as hallazgo, split_part(name,'/',2) as codigo,
 array_agg(name order by name) as archivos from storage.objects
 where bucket_id='cierres-hallazgos' group by 1,2
) f on f.hallazgo=c.hallazgo and f.codigo=c.codigo;
revoke all on public.cierre_listado from public, anon, authenticated;
grant select on public.cierre_listado to service_role;

create or replace view public.cierre_usuarios as
select s.token, u.es_admin, u.es_gerente, u.gerencia_key, u.desc_seccion, u.nombre, s.vence
from public.cierre_sesiones s join public.gerencias_acceso u on u.nombre=s.nombre
where s.vence>now();
revoke all on public.cierre_usuarios from public, anon, authenticated;
grant select on public.cierre_usuarios to service_role;
commit;
