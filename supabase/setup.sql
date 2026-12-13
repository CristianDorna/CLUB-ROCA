-- =====================================================================
-- Club Roca · Socios
-- Pegá todo este archivo en Supabase → SQL Editor → New query → Run.
-- Se puede volver a ejecutar sin romper nada.
--
-- Categorías (se calculan por la edad del día de hoy):
--   CADETE I     menos de 5 años   sin cargo
--   CADETE       5 a 14 años       $2500 por mes
--   COLABORADOR  15 años o más     $5000 por mes
--   JUGADOR      cualquier edad    $30000 por mes por cada disciplina (incluye la cuota social)
-- Si cambian los valores, cambialos acá (funciones cuota_de y cuota_mensual)
-- y también en socios.js (CATEGORIAS y CUOTA_JUGADOR), y volvé a ejecutar este archivo.
-- =====================================================================

-- ---------- Categoría y cuota según la fecha de nacimiento ----------
create or replace function public.categoria_de(nacimiento date)
returns text language sql stable as $$
  select case
    when extract(year from age(current_date, nacimiento)) < 5 then 'CADETE I'
    when extract(year from age(current_date, nacimiento)) <= 14 then 'CADETE'
    else 'COLABORADOR'
  end
$$;

create or replace function public.cuota_de(nacimiento date)
returns integer language sql stable as $$
  select case public.categoria_de(nacimiento)
    when 'CADETE I' then 0
    when 'CADETE' then 2500
    else 5000
  end
$$;

-- Lo que paga por mes: el jugador paga $30000 por cada disciplina (ya incluye la social).
create or replace function public.cuota_mensual(nacimiento date, disciplinas text[])
returns integer language sql stable as $$
  select case when coalesce(cardinality(disciplinas), 0) > 0
              then 30000 * cardinality(disciplinas)
              else public.cuota_de(nacimiento) end
$$;

-- ---------- Directivos ----------
-- Pueden ver y editar socios y pagos desde la página. Para nombrar a alguien
-- (primero tiene que crear su cuenta en la página), en el SQL Editor:
--   select public.hacer_directivo('12345678');
create table if not exists public.directivos (
  id uuid primary key references auth.users on delete cascade,
  creado_at timestamptz not null default now()
);
alter table public.directivos enable row level security;
drop policy if exists "ver si soy directivo" on public.directivos;
create policy "ver si soy directivo" on public.directivos
  for select to authenticated using (id = (select auth.uid()));
revoke insert, update, delete on public.directivos from anon, authenticated;
grant select on public.directivos to authenticated;

create or replace function public.es_directivo()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.directivos where id = auth.uid())
$$;
revoke execute on function public.es_directivo() from public, anon;
grant execute on function public.es_directivo() to authenticated;
drop policy if exists "directivos ven directivos" on public.directivos;
create policy "directivos ven directivos" on public.directivos
  for select to authenticated using ((select public.es_directivo()));

-- ---------- Ficha de cada socio ----------
-- estado: registrado (tiene cuenta) → pendiente (pidió el alta)
--         → activo (el club lo aprobó) | rechazado (tiene que volver a pedirla)
create table if not exists public.socios (
  id uuid primary key references auth.users on delete cascade,
  numero bigint generated always as identity unique,
  dni text not null unique check (dni ~ '^\d{7,8}$'),
  nombre text not null,
  apellido text not null,
  fecha_nacimiento date not null,
  telefono text,
  foto_path text,
  estado text not null default 'registrado'
    check (estado in ('registrado', 'pendiente', 'activo', 'rechazado')),
  observacion text,
  solicitado_at timestamptz,
  creado_at timestamptz not null default now()
);

-- Número que figura en el carnet (ej. 962/3). Lo carga el club al aprobar el alta;
-- si queda vacío, el carnet muestra el número automático.
alter table public.socios add column if not exists numero_carnet text;

-- Si además juega: disciplinas que hace (una o varias; vacío = solo socio).
-- Tiene un carnet de jugador por cada una. Para agregar una disciplina, sumala acá
-- (en la lista de socios_disciplinas_validas) y en socios.js / socios.html.
create or replace function public.sin_repetidos(lista text[])
returns boolean language sql immutable as $$
  select coalesce(cardinality(lista), 0) = (select count(distinct x) from unnest(lista) as x)
$$;
alter table public.socios add column if not exists disciplinas text[] not null default '{}';
alter table public.socios drop constraint if exists socios_disciplinas_validas;
alter table public.socios add constraint socios_disciplinas_validas
  check (disciplinas <@ array['futbol-infantil', 'futbol-femenino', 'arqueria', 'taekwondo']::text[]
         and public.sin_repetidos(disciplinas));

-- Antes se guardaba una sola disciplina en la columna "disciplina": se pasa a la lista.
-- (La columna vieja queda vacía y ya no se usa.)
alter table public.socios add column if not exists disciplina text;
update public.socios
   set disciplinas = array[disciplina], disciplina = null
 where disciplina is not null;

alter table public.socios enable row level security;
drop policy if exists "ver mi ficha" on public.socios;
create policy "ver mi ficha" on public.socios
  for select to authenticated using (id = (select auth.uid()));
-- El socio no modifica su ficha directo (el alta pasa por solicitar_alta()).
-- Los directivos ven y editan todas.
revoke insert, update, delete on public.socios from anon, authenticated;
drop policy if exists "directivos ven socios" on public.socios;
create policy "directivos ven socios" on public.socios
  for select to authenticated using ((select public.es_directivo()));
drop policy if exists "directivos editan socios" on public.socios;
create policy "directivos editan socios" on public.socios
  for update to authenticated
  using ((select public.es_directivo())) with check ((select public.es_directivo()));
grant update (nombre, apellido, fecha_nacimiento, telefono, foto_path, estado, observacion, numero_carnet, disciplina, disciplinas)
  on public.socios to authenticated;

-- Al crear la cuenta se crea la ficha con los datos del formulario.
create or replace function public.crear_socio()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.email is distinct from (new.raw_user_meta_data->>'dni') || '@socios.club-roca.com.ar' then
    raise exception 'El DNI no coincide con la cuenta';
  end if;
  insert into public.socios (id, dni, nombre, apellido, fecha_nacimiento, telefono)
  values (
    new.id,
    new.raw_user_meta_data->>'dni',
    trim(new.raw_user_meta_data->>'nombre'),
    trim(new.raw_user_meta_data->>'apellido'),
    (new.raw_user_meta_data->>'fecha_nacimiento')::date,
    nullif(trim(new.raw_user_meta_data->>'telefono'), '')
  );
  return new;
end
$$;

drop trigger if exists al_crear_usuario on auth.users;
create trigger al_crear_usuario
  after insert on auth.users
  for each row execute function public.crear_socio();

-- Las primeras cuentas usaban @socios.clubroca.ar, un dominio que no es del club: se pasan
-- al dominio propio. El DNI y la contraseña para entrar no cambian.
update auth.identities
   set identity_data = jsonb_set(identity_data, '{email}',
         to_jsonb(replace(identity_data->>'email', '@socios.clubroca.ar', '@socios.club-roca.com.ar')))
 where identity_data->>'email' like '%@socios.clubroca.ar';
update auth.users
   set email = replace(email, '@socios.clubroca.ar', '@socios.club-roca.com.ar')
 where email like '%@socios.clubroca.ar';

-- El socio pide el alta con su foto (ya subida a su carpeta) y, si juega, sus disciplinas.
drop function if exists public.solicitar_alta(text);
drop function if exists public.solicitar_alta(text, text);
create or replace function public.solicitar_alta(foto text, disciplinas text[] default '{}')
returns void language plpgsql security definer set search_path = '' as $$
begin
  if foto is null or split_part(foto, '/', 1) <> auth.uid()::text then
    raise exception 'Foto inválida';
  end if;
  update public.socios
     set foto_path = foto, disciplinas = coalesce(solicitar_alta.disciplinas, '{}'), estado = 'pendiente',
         observacion = null, solicitado_at = now()
   where id = auth.uid() and estado in ('registrado', 'rechazado');
  if not found then
    raise exception 'La solicitud ya fue enviada';
  end if;
end
$$;
revoke execute on function public.solicitar_alta(text, text[]) from public, anon;
grant execute on function public.solicitar_alta(text, text[]) to authenticated;

-- ---------- Pagos de cuota (transferencia + comprobante) ----------
create table if not exists public.pagos (
  id bigint generated always as identity primary key,
  socio_id uuid not null default auth.uid() references public.socios on delete cascade,
  periodo text not null check (periodo ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  monto integer not null,
  comprobante_path text not null,
  estado text not null default 'en_revision'
    check (estado in ('en_revision', 'aprobado', 'rechazado')),
  creado_at timestamptz not null default now()
);
-- Sin comprobante = pago registrado por el club (efectivo en la secretaría, etc.).
alter table public.pagos alter column comprobante_path drop not null;
create unique index if not exists pagos_un_pago_por_mes
  on public.pagos (socio_id, periodo) where estado <> 'rechazado';

alter table public.pagos enable row level security;
drop policy if exists "ver mis pagos" on public.pagos;
create policy "ver mis pagos" on public.pagos
  for select to authenticated using (socio_id = (select auth.uid()));
drop policy if exists "informar pago" on public.pagos;
create policy "informar pago" on public.pagos
  for insert to authenticated with check (socio_id = (select auth.uid()));
revoke update, delete on public.pagos from anon, authenticated;
drop policy if exists "directivos ven pagos" on public.pagos;
create policy "directivos ven pagos" on public.pagos
  for select to authenticated using ((select public.es_directivo()));
drop policy if exists "directivos cargan pagos" on public.pagos;
create policy "directivos cargan pagos" on public.pagos
  for insert to authenticated with check ((select public.es_directivo()));
drop policy if exists "directivos aprueban pagos" on public.pagos;
create policy "directivos aprueban pagos" on public.pagos
  for update to authenticated
  using ((select public.es_directivo())) with check ((select public.es_directivo()));
grant update (estado) on public.pagos to authenticated;
-- Los directivos pueden borrar un pago cargado o aprobado por error.
drop policy if exists "directivos borran pagos" on public.pagos;
create policy "directivos borran pagos" on public.pagos
  for delete to authenticated using ((select public.es_directivo()));
grant delete on public.pagos to authenticated;

-- El monto lo pone la base según la categoría, no el navegador.
create or replace function public.preparar_pago()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  s public.socios;
begin
  -- Cargado por el club (panel de Supabase o un directivo): se respeta lo que pone.
  if auth.uid() is null or public.es_directivo() then
    select * into s from public.socios where id = new.socio_id;
    if s.id is null then
      raise exception 'No existe ese socio';
    end if;
    if new.monto is null or new.monto = 0 then
      new.monto := public.cuota_mensual(s.fecha_nacimiento, s.disciplinas);
    end if;
    return new;
  end if;

  -- Informado por el socio desde la página.
  select * into s from public.socios where id = auth.uid();
  if s.id is null or s.estado not in ('pendiente', 'activo') then
    raise exception 'Primero tenés que pedir el alta como socio';
  end if;
  new.socio_id := s.id;
  new.monto := public.cuota_mensual(s.fecha_nacimiento, s.disciplinas);
  new.estado := 'en_revision';
  if new.monto = 0 then
    raise exception 'Tu categoría no paga cuota';
  end if;
  if new.comprobante_path is null or split_part(new.comprobante_path, '/', 1) <> s.id::text then
    raise exception 'Comprobante inválido';
  end if;
  return new;
end
$$;

drop trigger if exists antes_de_informar_pago on public.pagos;
create trigger antes_de_informar_pago
  before insert on public.pagos
  for each row execute function public.preparar_pago();

-- ---------- Para la secretaría: registrar un pago hecho en el club ----------
-- En el SQL Editor, cambiando el DNI y el mes (año-mes):
--   select public.registrar_pago('54724831', '2026-12');
-- Queda aprobado. Si el socio ya había subido un comprobante para ese mes,
-- ese pago se marca como aprobado.
create or replace function public.registrar_pago(dni text, periodo text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  s public.socios;
  existente public.pagos;
begin
  if auth.uid() is not null and not public.es_directivo() then
    raise exception 'Solo los directivos pueden registrar pagos';
  end if;
  select * into s from public.socios where socios.dni = regexp_replace(registrar_pago.dni, '\D', '', 'g');
  if s.id is null then
    raise exception 'No hay ningún socio con DNI %', registrar_pago.dni;
  end if;
  if registrar_pago.periodo !~ '^\d{4}-(0[1-9]|1[0-2])$' then
    raise exception 'El mes tiene que ser año-mes, por ejemplo 2026-12';
  end if;
  select * into existente from public.pagos p
   where p.socio_id = s.id and p.periodo = registrar_pago.periodo and p.estado <> 'rechazado';
  if existente.id is not null then
    update public.pagos set estado = 'aprobado' where id = existente.id;
    return format('Aprobado el pago informado por %s %s para %s ($%s)', initcap(s.nombre), initcap(s.apellido), registrar_pago.periodo, existente.monto);
  end if;
  insert into public.pagos (socio_id, periodo, monto, comprobante_path, estado)
  values (s.id, registrar_pago.periodo, public.cuota_mensual(s.fecha_nacimiento, s.disciplinas), null, 'aprobado');
  return format('Registrado el pago de %s %s para %s ($%s)', initcap(s.nombre), initcap(s.apellido), registrar_pago.periodo,
                public.cuota_mensual(s.fecha_nacimiento, s.disciplinas));
end
$$;
-- Desde el panel de Supabase o desde la página por un directivo (lo controla la función).
revoke execute on function public.registrar_pago(text, text) from public, anon;
grant execute on function public.registrar_pago(text, text) to authenticated;

-- Eliminar un socio (solo directivos): borra su cuenta y con ella su ficha y sus pagos.
-- Las fotos y comprobantes los borra la página antes, con la API de Storage.
create or replace function public.eliminar_socio(socio uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
  s public.socios;
begin
  if auth.uid() is not null and not public.es_directivo() then
    raise exception 'Solo los directivos pueden eliminar socios';
  end if;
  if eliminar_socio.socio = auth.uid() then
    raise exception 'No podés eliminar tu propia cuenta';
  end if;
  if exists (select 1 from public.directivos d where d.id = eliminar_socio.socio) then
    raise exception 'No se puede eliminar a un directivo';
  end if;
  select * into s from public.socios where id = eliminar_socio.socio;
  if s.id is null then
    raise exception 'No existe ese socio';
  end if;
  delete from auth.users where id = s.id;   -- en cascada: socios y pagos
  return format('Se eliminó a %s %s (DNI %s)', initcap(s.nombre), initcap(s.apellido), s.dni);
end
$$;
revoke execute on function public.eliminar_socio(uuid) from public, anon;
grant execute on function public.eliminar_socio(uuid) to authenticated;

-- Nombrar directivo a alguien que ya tiene cuenta (solo desde el SQL Editor).
create or replace function public.hacer_directivo(dni text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  s public.socios;
begin
  select * into s from public.socios where socios.dni = regexp_replace(hacer_directivo.dni, '\D', '', 'g');
  if s.id is null then
    raise exception 'No hay ninguna cuenta con DNI %. Primero tiene que crearla en la página.', hacer_directivo.dni;
  end if;
  insert into public.directivos (id) values (s.id) on conflict do nothing;
  return format('%s %s ahora es directivo', initcap(s.nombre), initcap(s.apellido));
end
$$;
revoke execute on function public.hacer_directivo(text) from public, anon, authenticated;

-- ---------- Archivos: fotos y comprobantes (privados) ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('fotos-socios', 'fotos-socios', false, 5242880, array['image/jpeg', 'image/png', 'image/webp']),
  ('comprobantes', 'comprobantes', false, 5242880, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do nothing;

-- Cada socio sube y ve solo los archivos de su carpeta (su id).
drop policy if exists "socios suben sus archivos" on storage.objects;
create policy "socios suben sus archivos" on storage.objects
  for insert to authenticated
  with check (
    bucket_id in ('fotos-socios', 'comprobantes')
    and (storage.foldername(name))[1] = (select auth.uid()::text)
  );
drop policy if exists "directivos ven archivos" on storage.objects;
create policy "directivos ven archivos" on storage.objects
  for select to authenticated
  using (bucket_id in ('fotos-socios', 'comprobantes') and (select public.es_directivo()));
drop policy if exists "directivos borran archivos" on storage.objects;
create policy "directivos borran archivos" on storage.objects
  for delete to authenticated
  using (bucket_id in ('fotos-socios', 'comprobantes') and (select public.es_directivo()));
drop policy if exists "directivos suben fotos" on storage.objects;
create policy "directivos suben fotos" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'fotos-socios' and (select public.es_directivo()));
drop policy if exists "socios ven sus archivos" on storage.objects;
create policy "socios ven sus archivos" on storage.objects
  for select to authenticated
  using (
    bucket_id in ('fotos-socios', 'comprobantes')
    and (storage.foldername(name))[1] = (select auth.uid()::text)
  );

-- ---------- Permisos para la página ----------
-- Explícitos, así funciona aunque el proyecto no exponga las tablas nuevas
-- automáticamente. Las políticas de arriba limitan cada socio a lo suyo.
grant usage on schema public to authenticated;
grant select on public.socios to authenticated;
grant select, insert on public.pagos to authenticated;

-- ---------- Vista para la secretaría ----------
-- En Table Editor abrí "socios_resumen" para ver categoría, cuota y si
-- pagó el mes actual. Para aprobar: tabla socios → estado = activo;
-- tabla pagos → estado = aprobado. Fotos y comprobantes: Storage.
drop view if exists public.socios_resumen;
create view public.socios_resumen with (security_invoker = true) as
select
  s.numero,
  s.numero_carnet,
  s.apellido,
  s.nombre,
  s.dni,
  s.fecha_nacimiento,
  public.categoria_de(s.fecha_nacimiento) as categoria,
  public.cuota_mensual(s.fecha_nacimiento, s.disciplinas) as cuota,
  s.estado,
  array_to_string(s.disciplinas, ', ') as disciplinas,
  s.telefono,
  (select p.estado from public.pagos p
    where p.socio_id = s.id and p.periodo = to_char(current_date, 'YYYY-MM')
      and p.estado <> 'rechazado') as pago_mes_actual
from public.socios s;
revoke all on public.socios_resumen from anon, authenticated;

-- Pagos con el nombre de quién pagó, primero los que hay que revisar.
-- Para aprobar uno: tabla pagos → fila con ese id → estado = aprobado
-- (o en el SQL Editor: select public.registrar_pago('DNI', 'AAAA-MM');).
-- comprobante vacío = pagado en el club.
drop view if exists public.pagos_para_revisar;
create view public.pagos_para_revisar with (security_invoker = true) as
select
  p.id,
  p.estado,
  p.periodo,
  p.monto,
  s.apellido,
  s.nombre,
  s.dni,
  s.numero_carnet,
  array_to_string(s.disciplinas, ', ') as disciplinas,
  p.comprobante_path as comprobante,
  p.creado_at
from public.pagos p
join public.socios s on s.id = p.socio_id
order by (p.estado = 'en_revision') desc, p.creado_at desc;
revoke all on public.pagos_para_revisar from anon, authenticated;

-- ---------- Si un socio se olvida la contraseña ----------
-- Ejecutá esto cambiando el DNI y la contraseña provisoria (que no tenga el DNI).
-- Al entrar, la página le pide elegir una propia:
-- update auth.users
--    set encrypted_password = extensions.crypt('PONER-UNA-AL-AZAR', extensions.gen_salt('bf')),
--        raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb) || '{"clave_temporal": true}'::jsonb
--  where email = '12345678@socios.club-roca.com.ar';

-- ---------- Al final: que la página vea enseguida los cambios de la base ----------
notify pgrst, 'reload schema';
