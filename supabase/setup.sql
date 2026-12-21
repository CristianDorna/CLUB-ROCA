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

-- Para actuar como directivo hay que haber entrado con los dos pasos: contraseña y código
-- del celular ("aal2"). Solo con la contraseña, la cuenta ve nada más que sus propios datos.
create or replace function public.es_directivo()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
     and exists (select 1 from public.directivos where id = auth.uid())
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

-- La cuenta es siempre DNI@socios.club-roca.com.ar: no se puede cambiar por otro correo.
create or replace function public.cuidar_correo()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.socios s
                  where s.id = new.id and new.email = s.dni || '@socios.club-roca.com.ar') then
    raise exception 'El correo de la cuenta no se puede cambiar';
  end if;
  return new;
end
$$;
drop trigger if exists al_cambiar_correo on auth.users;
create trigger al_cambiar_correo
  before update of email on auth.users
  for each row when (new.email is distinct from old.email)
  execute function public.cuidar_correo();

-- Controles de los datos de la ficha (los hace la base, aunque alguien se saltee la página).
-- Al editar solo se revisa lo que cambia, así una ficha vieja no traba otros cambios.
create or replace function public.validar_socio()
returns trigger language plpgsql set search_path = '' as $$
declare
  nuevo boolean := tg_op = 'INSERT';
begin
  if (nuevo or new.nombre is distinct from old.nombre)
     and (coalesce(trim(new.nombre), '') = '' or length(new.nombre) > 60) then
    raise exception 'El nombre tiene que tener entre 1 y 60 letras';
  end if;
  if (nuevo or new.apellido is distinct from old.apellido)
     and (coalesce(trim(new.apellido), '') = '' or length(new.apellido) > 60) then
    raise exception 'El apellido tiene que tener entre 1 y 60 letras';
  end if;
  if (nuevo or new.fecha_nacimiento is distinct from old.fecha_nacimiento)
     and (new.fecha_nacimiento is null or new.fecha_nacimiento > current_date
          or new.fecha_nacimiento < current_date - interval '120 years') then
    raise exception 'La fecha de nacimiento no es válida';
  end if;
  if (nuevo or new.telefono is distinct from old.telefono) and length(new.telefono) > 30 then
    raise exception 'El teléfono es demasiado largo (máximo 30)';
  end if;
  if (nuevo or new.numero_carnet is distinct from old.numero_carnet) and length(new.numero_carnet) > 20 then
    raise exception 'El número de carnet es demasiado largo (máximo 20)';
  end if;
  if (nuevo or new.observacion is distinct from old.observacion) and length(new.observacion) > 300 then
    raise exception 'El aviso es demasiado largo (máximo 300 letras)';
  end if;
  return new;
end
$$;
drop trigger if exists antes_de_guardar_socio on public.socios;
create trigger antes_de_guardar_socio
  before insert or update on public.socios
  for each row execute function public.validar_socio();

-- El socio pide el alta con su foto (ya subida a su carpeta) y, si juega, sus disciplinas.
drop function if exists public.solicitar_alta(text);
drop function if exists public.solicitar_alta(text, text);
create or replace function public.solicitar_alta(foto text, disciplinas text[] default '{}')
returns void language plpgsql security definer set search_path = '' as $$
begin
  if foto is null or split_part(foto, '/', 1) <> auth.uid()::text then
    raise exception 'Foto inválida';
  end if;
  if not exists (select 1 from storage.objects o where o.bucket_id = 'fotos-socios' and o.name = foto) then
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
-- Datos para el libro contable: cómo se pagó, número de la transferencia, quién pagó y qué día.
-- Los pagos viejos con comprobante son transferencias; los que no tienen quedan "sin especificar".
alter table public.pagos add column if not exists medio text;
alter table public.pagos add column if not exists numero_comprobante text;
alter table public.pagos add column if not exists pagador text;
alter table public.pagos add column if not exists fecha_pago date;
alter table public.pagos alter column fecha_pago set default (now() at time zone 'America/Argentina/Buenos_Aires')::date;
alter table public.pagos drop constraint if exists pagos_datos_validos;
alter table public.pagos add constraint pagos_datos_validos
  check (medio in ('efectivo', 'transferencia') and length(numero_comprobante) <= 40 and length(pagador) <= 120);
drop trigger if exists revisar_pago on public.pagos;  -- se vuelve a crear más abajo
update public.pagos set medio = 'transferencia' where medio is null and comprobante_path is not null;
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
grant update (estado, medio, numero_comprobante, pagador, fecha_pago) on public.pagos to authenticated;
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
  hoy date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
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
  new.medio := 'transferencia';   -- el efectivo lo registra el club
  if coalesce(trim(new.numero_comprobante), '') = '' then
    raise exception 'Falta el número de comprobante de la transferencia';
  end if;
  if new.fecha_pago is null or new.fecha_pago > hoy or new.fecha_pago < hoy - interval '13 months' then
    raise exception 'La fecha del pago no es válida';
  end if;
  if new.comprobante_path is null or split_part(new.comprobante_path, '/', 1) <> s.id::text then
    raise exception 'Comprobante inválido';
  end if;
  if not exists (select 1 from storage.objects o where o.bucket_id = 'comprobantes' and o.name = new.comprobante_path) then
    raise exception 'Comprobante inválido';
  end if;
  -- Se puede pagar hasta un año atrás o un año adelantado.
  if to_date(new.periodo, 'YYYY-MM') not between current_date - interval '13 months' and current_date + interval '12 months' then
    raise exception 'El mes tiene que ser de este año o cercano';
  end if;
  new.creado_at := now();
  return new;
end
$$;

drop trigger if exists antes_de_informar_pago on public.pagos;
create trigger antes_de_informar_pago
  before insert on public.pagos
  for each row execute function public.preparar_pago();

-- Antes de guardar: completa quién pagó y no deja aprobar un pago sin los datos para el libro contable.
-- Un pago ya aprobado no se modifica: se elimina (queda anotada la anulación) y se registra de nuevo.
create or replace function public.revisar_pago()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and old.estado = 'aprobado' and new.estado = 'aprobado' then
    if (new.socio_id, new.periodo, new.monto, new.medio, new.numero_comprobante, new.pagador, new.fecha_pago)
       is distinct from
       (old.socio_id, old.periodo, old.monto, old.medio, old.numero_comprobante, old.pagador, old.fecha_pago) then
      raise exception 'Ese pago ya está en el libro contable: eliminalo y registralo de nuevo';
    end if;
    return new;
  end if;
  new.numero_comprobante := nullif(trim(new.numero_comprobante), '');
  new.pagador := nullif(trim(new.pagador), '');
  if length(new.numero_comprobante) > 40 then
    raise exception 'El número de comprobante es demasiado largo (máximo 40)';
  end if;
  if length(new.pagador) > 120 then
    raise exception 'El nombre de quien pagó es demasiado largo (máximo 120)';
  end if;
  if new.pagador is null then
    select initcap(s.nombre || ' ' || s.apellido) into new.pagador from public.socios s where s.id = new.socio_id;
  end if;
  if new.medio = 'efectivo' then
    new.numero_comprobante := null;
  end if;
  if new.estado = 'aprobado' then
    if new.medio is null then
      raise exception 'Elegí el medio de pago: efectivo o transferencia';
    end if;
    if new.medio = 'transferencia' and new.numero_comprobante is null then
      raise exception 'Falta el número de comprobante de la transferencia';
    end if;
  end if;
  return new;
end
$$;
create trigger revisar_pago
  before insert or update on public.pagos
  for each row execute function public.revisar_pago();

-- ---------- Para la secretaría: registrar un pago hecho en el club ----------
-- En el SQL Editor, cambiando el DNI y el mes (año-mes):
--   select public.registrar_pago('54724831', '2026-12', 'efectivo');
--   select public.registrar_pago('54724831', '2026-12', 'transferencia', 'NÚMERO DE COMPROBANTE', 'Quién pagó');
-- Queda aprobado. Si el socio ya había subido un comprobante para ese mes,
-- ese pago se marca como aprobado.
drop function if exists public.registrar_pago(text, text);
create or replace function public.registrar_pago(dni text, periodo text, medio text, numero_comprobante text default null,
                                                 pagador text default null, fecha_pago date default null)
returns text language plpgsql security definer set search_path = '' as $$
declare
  s public.socios;
  existente public.pagos;
  hoy date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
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
  if registrar_pago.medio is null or registrar_pago.medio not in ('efectivo', 'transferencia') then
    raise exception 'Elegí el medio de pago: efectivo o transferencia';
  end if;
  if registrar_pago.fecha_pago > hoy then
    raise exception 'La fecha del pago no es válida';
  end if;
  select * into existente from public.pagos p
   where p.socio_id = s.id and p.periodo = registrar_pago.periodo and p.estado <> 'rechazado';
  if existente.id is not null then
    if existente.estado = 'aprobado' then
      raise exception 'Ya hay un pago aprobado para ese mes';
    end if;
    update public.pagos p
       set estado = 'aprobado', medio = registrar_pago.medio,
           numero_comprobante = coalesce(nullif(trim(registrar_pago.numero_comprobante), ''), p.numero_comprobante),
           pagador = coalesce(nullif(trim(registrar_pago.pagador), ''), p.pagador),
           fecha_pago = coalesce(registrar_pago.fecha_pago, p.fecha_pago, hoy)
     where p.id = existente.id;
    return format('Aprobado el pago informado por %s %s para %s ($%s)', initcap(s.nombre), initcap(s.apellido), registrar_pago.periodo, existente.monto);
  end if;
  insert into public.pagos (socio_id, periodo, monto, comprobante_path, estado, medio, numero_comprobante, pagador, fecha_pago)
  values (s.id, registrar_pago.periodo, public.cuota_mensual(s.fecha_nacimiento, s.disciplinas), null, 'aprobado',
          registrar_pago.medio, registrar_pago.numero_comprobante, registrar_pago.pagador, coalesce(registrar_pago.fecha_pago, hoy));
  return format('Registrado el pago de %s %s para %s ($%s)', initcap(s.nombre), initcap(s.apellido), registrar_pago.periodo,
                public.cuota_mensual(s.fecha_nacimiento, s.disciplinas));
end
$$;
-- Desde el panel de Supabase o desde la página por un directivo (lo controla la función).
revoke execute on function public.registrar_pago(text, text, text, text, text, date) from public, anon;
grant execute on function public.registrar_pago(text, text, text, text, text, date) to authenticated;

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
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Las funciones de este archivo tienen que poder ver todos los archivos. En Supabase siempre es
-- así; si no lo fuera, se corta acá sin cambiar nada (si no, nadie podría pedir el alta ni pagar).
do $$
begin
  if not (select rolbypassrls or rolsuper from pg_roles where rolname = current_user) then
    raise exception 'Ejecutá este archivo desde el SQL Editor con el rol postgres';
  end if;
end
$$;

-- Límite: cada socio puede subir hasta 10 archivos de cada tipo cada 30 días.
create or replace function public.puede_subir(bucket text)
returns boolean language sql stable security definer set search_path = '' as $$
  select count(*) < 10 from storage.objects o
   where o.bucket_id = bucket
     and (storage.foldername(o.name))[1] = auth.uid()::text
     and o.created_at > now() - interval '30 days'
$$;
revoke execute on function public.puede_subir(text) from public, anon;
grant execute on function public.puede_subir(text) to authenticated;

-- Cada socio sube y ve solo los archivos de su carpeta (su id).
drop policy if exists "socios suben sus archivos" on storage.objects;
create policy "socios suben sus archivos" on storage.objects
  for insert to authenticated
  with check (
    bucket_id in ('fotos-socios', 'comprobantes')
    and (storage.foldername(name))[1] = (select auth.uid()::text)
    and public.puede_subir(bucket_id)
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

-- ---------- Registro de actividad ----------
-- Anota qué hizo cada directivo (o alguien desde el panel de Supabase) y cuándo.
-- Lo escribe la base sola. Desde la página los directivos lo ven, pero nadie lo puede cambiar ni borrar.
create table if not exists public.actividad (
  id bigint generated always as identity primary key,
  creado_at timestamptz not null default now(),
  autor_id uuid,          -- vacío = desde el panel de Supabase
  autor text not null,
  accion text not null,
  socio_id uuid,
  socio text,             -- nombre y DNI: quedan aunque después se elimine al socio
  detalle text
);
create index if not exists actividad_por_fecha on public.actividad (creado_at desc);
alter table public.actividad enable row level security;
revoke all on public.actividad from anon, authenticated;
grant select on public.actividad to authenticated;
drop policy if exists "directivos ven actividad" on public.actividad;
create policy "directivos ven actividad" on public.actividad
  for select to authenticated using ((select public.es_directivo()));

create or replace function public.anotar(accion text, s public.socios, detalle text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  quien text;
begin
  select initcap(a.apellido || ' ' || a.nombre) into quien from public.socios a where a.id = auth.uid();
  insert into public.actividad (autor_id, autor, accion, socio_id, socio, detalle)
  values (auth.uid(), case when auth.uid() is null then 'Panel de Supabase' else coalesce(quien, 'Directivo') end,
          anotar.accion, s.id, initcap(s.apellido || ' ' || s.nombre) || ' (DNI ' || s.dni || ')', anotar.detalle);
end
$$;
revoke execute on function public.anotar(text, public.socios, text) from public, anon, authenticated;

create or replace function public.anotar_socio()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  cambios text;
begin
  -- Lo que hace el propio socio (crear la cuenta, pedir el alta) no se anota.
  if auth.uid() is not null and not public.es_directivo() then
    return null;
  end if;
  if tg_op = 'DELETE' then
    perform public.anotar('Eliminó al socio', old, null);
    return null;
  end if;
  select string_agg(case when n.key = 'foto_path' then 'foto nueva'
                         else format('%s: %s → %s', replace(n.key, '_', ' '),
                                     coalesce(nullif(v.value #>> '{}', ''), 'vacío'), coalesce(nullif(n.value #>> '{}', ''), 'vacío')) end,
                    ' · ' order by n.key)
    into cambios
    from jsonb_each(to_jsonb(new)) n
    join jsonb_each(to_jsonb(old)) v on v.key = n.key
   where n.value is distinct from v.value and n.key not in ('solicitado_at', 'disciplina');
  if cambios is null then
    return null;
  end if;
  perform public.anotar(case
      when new.estado is not distinct from old.estado then 'Editó la ficha'
      when new.estado = 'activo' then 'Aprobó el alta'
      when new.estado = 'rechazado' then 'Rechazó el alta'
      else 'Cambió el estado' end, new, cambios);
  return null;
end
$$;
drop trigger if exists anotar_cambios_socio on public.socios;
create trigger anotar_cambios_socio
  after update or delete on public.socios
  for each row execute function public.anotar_socio();

create or replace function public.anotar_pago()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  s public.socios;
  p public.pagos;
begin
  if auth.uid() is not null and not public.es_directivo() then
    return null;
  end if;
  if tg_op = 'DELETE' then p := old; else p := new; end if;
  select * into s from public.socios where id = p.socio_id;
  if s.id is null then
    return null;   -- se está eliminando al socio: ya queda anotado
  end if;
  if tg_op = 'UPDATE' and new.estado is not distinct from old.estado and new.monto is not distinct from old.monto then
    return null;
  end if;
  perform public.anotar(case
      when tg_op = 'INSERT' then 'Registró un pago'
      when tg_op = 'DELETE' then 'Eliminó un pago'
      when new.estado is not distinct from old.estado then 'Cambió un pago'
      when new.estado = 'aprobado' then 'Aprobó un pago'
      when new.estado = 'rechazado' then 'Rechazó un pago'
      else 'Cambió un pago' end, s,
    format('%s · $%s · %s', p.periodo, p.monto, replace(p.estado, '_', ' ')));
  return null;
end
$$;
drop trigger if exists anotar_cambios_pago on public.pagos;
create trigger anotar_cambios_pago
  after insert or update or delete on public.pagos
  for each row execute function public.anotar_pago();

create or replace function public.anotar_directivo()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  s public.socios;
begin
  if tg_op = 'DELETE' then
    select * into s from public.socios where id = old.id;
  else
    select * into s from public.socios where id = new.id;
  end if;
  if s.id is not null then
    perform public.anotar(case when tg_op = 'DELETE' then 'Quitó a un directivo' else 'Nombró a un directivo' end, s, null);
  end if;
  return null;
end
$$;
drop trigger if exists anotar_cambios_directivo on public.directivos;
create trigger anotar_cambios_directivo
  after insert or delete on public.directivos
  for each row execute function public.anotar_directivo();

-- ---------- Libro contable ----------
-- Un renglón por cada pago aprobado. Lo escribe la base sola y desde la página nadie lo puede
-- cambiar ni borrar: si se elimina o se rechaza un pago aprobado, se agrega un renglón de
-- anulación con el importe en negativo. Guarda una copia de los datos del socio, así el
-- renglón queda aunque después se elimine al socio.
create table if not exists public.libro_contable (
  id bigint generated always as identity primary key,
  fecha date not null default (now() at time zone 'America/Argentina/Buenos_Aires')::date,  -- día en que se anotó
  tipo text not null check (tipo in ('ingreso', 'anulacion')),
  pago_id bigint not null,
  socio_id uuid,
  apellido text not null,
  nombre text not null,
  dni text not null,
  numero_carnet text,
  concepto text not null,
  periodo text not null,
  pagador text,
  medio text,                -- vacío = pago viejo, sin especificar
  numero_comprobante text,
  fecha_pago date,
  monto integer not null,
  registro text not null     -- quién lo aprobó o lo anuló
);
create index if not exists libro_contable_por_fecha on public.libro_contable (fecha, id);
create index if not exists libro_contable_por_pago on public.libro_contable (pago_id);
alter table public.libro_contable enable row level security;
revoke all on public.libro_contable from anon, authenticated;
grant select on public.libro_contable to authenticated;
drop policy if exists "directivos ven libro contable" on public.libro_contable;
create policy "directivos ven libro contable" on public.libro_contable
  for select to authenticated using ((select public.es_directivo()));

create or replace function public.asentar_pago()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  s public.socios;
  ultimo public.libro_contable;
  quien text := 'Panel de Supabase';
  antes boolean := false;
  ahora boolean := false;
begin
  if tg_op <> 'INSERT' then antes := old.estado = 'aprobado'; end if;
  if tg_op <> 'DELETE' then ahora := new.estado = 'aprobado'; end if;
  if antes = ahora then
    return null;
  end if;
  if auth.uid() is not null then
    select initcap(a.apellido || ' ' || a.nombre) into quien from public.socios a where a.id = auth.uid();
    quien := coalesce(quien, 'Directivo');
  end if;
  if ahora then
    select * into s from public.socios where id = new.socio_id;
    insert into public.libro_contable (tipo, pago_id, socio_id, apellido, nombre, dni, numero_carnet, concepto, periodo,
                                       pagador, medio, numero_comprobante, fecha_pago, monto, registro)
    values ('ingreso', new.id, s.id, initcap(s.apellido), initcap(s.nombre), s.dni, s.numero_carnet,
            case when cardinality(s.disciplinas) > 0 then 'Cuota de jugador' else 'Cuota social' end, new.periodo,
            new.pagador, new.medio, new.numero_comprobante, new.fecha_pago, new.monto, quien);
    return null;
  end if;
  -- Si se está eliminando al socio, la plata igual entró: los renglones quedan como están.
  if not exists (select 1 from public.socios where id = old.socio_id) then
    return null;
  end if;
  select * into ultimo from public.libro_contable l where l.pago_id = old.id order by l.id desc limit 1;
  if ultimo.tipo = 'ingreso' then
    insert into public.libro_contable (tipo, pago_id, socio_id, apellido, nombre, dni, numero_carnet, concepto, periodo,
                                       pagador, medio, numero_comprobante, fecha_pago, monto, registro)
    values ('anulacion', ultimo.pago_id, ultimo.socio_id, ultimo.apellido, ultimo.nombre, ultimo.dni, ultimo.numero_carnet,
            ultimo.concepto, ultimo.periodo, ultimo.pagador, ultimo.medio, ultimo.numero_comprobante, ultimo.fecha_pago,
            -ultimo.monto, quien);
  end if;
  return null;
end
$$;
drop trigger if exists asentar_en_libro on public.pagos;
create trigger asentar_en_libro
  after insert or update or delete on public.pagos
  for each row execute function public.asentar_pago();

-- Los pagos que ya estaban aprobados antes de tener el libro se pasan una sola vez.
insert into public.libro_contable (fecha, tipo, pago_id, socio_id, apellido, nombre, dni, numero_carnet, concepto, periodo,
                                   pagador, medio, numero_comprobante, fecha_pago, monto, registro)
select (p.creado_at at time zone 'America/Argentina/Buenos_Aires')::date, 'ingreso', p.id, s.id, initcap(s.apellido), initcap(s.nombre),
       s.dni, s.numero_carnet, case when cardinality(s.disciplinas) > 0 then 'Cuota de jugador' else 'Cuota social' end, p.periodo,
       p.pagador, p.medio, p.numero_comprobante, p.fecha_pago, p.monto, 'Carga inicial'
  from public.pagos p join public.socios s on s.id = p.socio_id
 where p.estado = 'aprobado' and not exists (select 1 from public.libro_contable l where l.pago_id = p.id)
 order by p.creado_at, p.id;

-- ---------- Alquiler de canchas: turnos y reservas ----------
-- Los directivos cargan los horarios. Cualquier persona, sin cuenta, reserva uno desde turnos.html
-- pagando la seña o el total por transferencia. Los directivos revisan el comprobante y confirman.
-- Los valores se cambian desde el panel de directivos (pestaña Turnos).
create table if not exists public.canchas (
  id text primary key,
  nombre text not null,
  precio integer not null,
  sena integer not null,
  orden integer not null default 0,
  constraint canchas_valores_validos check (sena > 0 and sena <= precio)
);
insert into public.canchas (id, nombre, precio, sena, orden) values
  ('sintetico', 'Cancha de 7 · Sintético', 40000, 10000, 1),
  ('cemento', 'Cancha de 5 · Cemento', 25000, 10000, 2),
  ('paddle', 'Cancha de paddle', 30000, 10000, 3)
on conflict (id) do nothing;

create table if not exists public.turnos (
  id bigint generated always as identity primary key,
  cancha text not null references public.canchas,
  fecha date not null,
  desde time not null,
  hasta time not null check (hasta > desde),   -- 24:00 = medianoche
  unique (cancha, fecha, desde)
);
create index if not exists turnos_por_fecha on public.turnos (fecha, desde);

-- estado: iniciada (está subiendo el comprobante; se vence a los 15 minutos) → en_revision
--         → confirmada | rechazada; confirmada → cancelada
create table if not exists public.reservas (
  id uuid primary key default gen_random_uuid(),
  numero bigint generated always as identity unique,
  turno_id bigint references public.turnos on delete set null,
  cancha text not null references public.canchas,   -- copia del turno: queda aunque se quite el horario
  fecha date not null,
  desde time not null,
  hasta time not null,
  nombre text not null,
  apellido text not null,
  dni text,                            -- opcional
  telefono text not null,
  tipo text not null check (tipo in ('sena', 'total')),
  precio integer not null,
  monto integer not null,              -- lo que informó que pagó
  pagado integer not null default 0,   -- lo que el club ya cobró
  medio text not null default 'transferencia' check (medio in ('efectivo', 'transferencia')),
  numero_comprobante text,
  comprobante_path text,
  estado text not null default 'iniciada'
    check (estado in ('iniciada', 'en_revision', 'confirmada', 'rechazada', 'cancelada')),
  creado_at timestamptz not null default now()
);
alter table public.reservas alter column dni drop not null;
create unique index if not exists reservas_una_por_turno
  on public.reservas (turno_id) where estado in ('iniciada', 'en_revision', 'confirmada');

alter table public.canchas enable row level security;
alter table public.turnos enable row level security;
alter table public.reservas enable row level security;
revoke all on public.canchas, public.turnos, public.reservas from anon, authenticated;
grant usage on schema public to anon;
grant select on public.canchas to anon, authenticated;
grant update (precio, sena) on public.canchas to authenticated;
grant select on public.turnos, public.reservas to authenticated;
drop policy if exists "todos ven canchas" on public.canchas;
create policy "todos ven canchas" on public.canchas for select to anon, authenticated using (true);
drop policy if exists "directivos cambian valores" on public.canchas;
create policy "directivos cambian valores" on public.canchas for update to authenticated
  using ((select public.es_directivo())) with check ((select public.es_directivo()));
drop policy if exists "directivos ven turnos" on public.turnos;
create policy "directivos ven turnos" on public.turnos for select to authenticated using ((select public.es_directivo()));
drop policy if exists "directivos ven reservas" on public.reservas;
create policy "directivos ven reservas" on public.reservas for select to authenticated using ((select public.es_directivo()));

-- Lo único que ve el público: qué horarios hay y si están libres. Nunca quién reservó.
create or replace function public.turnos_disponibles()
returns table (id bigint, cancha text, fecha date, desde time, hasta time, libre boolean)
language sql stable security definer set search_path = '' as $$
  select t.id, t.cancha, t.fecha, t.desde, t.hasta,
         not exists (select 1 from public.reservas r where r.turno_id = t.id
                        and (r.estado in ('en_revision', 'confirmada')
                             or (r.estado = 'iniciada' and r.creado_at > now() - interval '15 minutes')))
    from public.turnos t
   where t.fecha + t.desde > now() at time zone 'America/Argentina/Buenos_Aires'
     and t.fecha <= (now() at time zone 'America/Argentina/Buenos_Aires')::date + 30
   order by t.fecha, t.desde, t.cancha
$$;
revoke execute on function public.turnos_disponibles() from public;
grant execute on function public.turnos_disponibles() to anon, authenticated;

-- Revisa los datos y crea la reserva (uso interno: la llaman reservar_turno y anotar_reserva).
create or replace function public.crear_reserva(turno bigint, nombre text, apellido text, dni text, telefono text, tipo text,
                                                medio text, numero_comprobante text)
returns public.reservas language plpgsql security definer set search_path = '' as $$
declare
  t public.turnos;
  c public.canchas;
  r public.reservas;
  doc text := nullif(regexp_replace(trim(crear_reserva.dni), '[\s.-]', '', 'g'), '');   -- vacío = no lo puso
  tel text := regexp_replace(regexp_replace(coalesce(crear_reserva.telefono, ''), '\D', '', 'g'), '^(549|54|0)', '');
begin
  if coalesce(length(trim(crear_reserva.nombre)), 0) not between 1 and 60
     or coalesce(length(trim(crear_reserva.apellido)), 0) not between 1 and 60 then
    raise exception 'Completá nombre y apellido';
  end if;
  if doc !~ '^\d{7,8}$' then
    raise exception 'El DNI es opcional, pero si lo ponés tiene que tener 7 u 8 números';
  end if;
  if tel !~ '^\d{10}$' then
    raise exception 'El teléfono va con característica, sin 0 y sin 15. Por ejemplo: 11 1234-5678';
  end if;
  if crear_reserva.tipo is null or crear_reserva.tipo not in ('sena', 'total') then
    raise exception 'Elegí si pagás la seña o el total';
  end if;
  if crear_reserva.medio is null or crear_reserva.medio not in ('efectivo', 'transferencia') then
    raise exception 'Elegí el medio de pago: efectivo o transferencia';
  end if;
  -- El número de comprobante de la transferencia es opcional (turnos): si lo ponen, se guarda.
  if length(trim(crear_reserva.numero_comprobante)) > 40 then
    raise exception 'El número de comprobante es demasiado largo';
  end if;
  -- Se traba el horario: si dos personas lo piden a la vez, la segunda espera y lo encuentra ocupado.
  select * into t from public.turnos x where x.id = crear_reserva.turno for update;
  if t.id is null then
    raise exception 'Ese horario ya no está disponible';
  end if;
  delete from public.reservas x
   where x.turno_id = t.id and x.estado = 'iniciada' and x.creado_at <= now() - interval '15 minutes';
  if exists (select 1 from public.reservas x where x.turno_id = t.id and x.estado in ('iniciada', 'en_revision', 'confirmada')) then
    raise exception 'Ese horario se acaba de ocupar. Elegí otro';
  end if;
  select * into c from public.canchas x where x.id = t.cancha;
  insert into public.reservas (turno_id, cancha, fecha, desde, hasta, nombre, apellido, dni, telefono, tipo, precio, monto, medio, numero_comprobante)
  values (t.id, t.cancha, t.fecha, t.desde, t.hasta, initcap(trim(crear_reserva.nombre)), initcap(trim(crear_reserva.apellido)), doc, tel,
          crear_reserva.tipo, c.precio, case when crear_reserva.tipo = 'sena' then c.sena else c.precio end,
          crear_reserva.medio, case when crear_reserva.medio = 'transferencia' then nullif(trim(crear_reserva.numero_comprobante), '') end)
  returning * into r;
  return r;
end
$$;
revoke execute on function public.crear_reserva(bigint, text, text, text, text, text, text, text) from public, anon, authenticated;

-- Público, paso 1: aparta el horario. "monto_visto" es lo que la persona vio en pantalla.
-- "fijo": pide la cancha fija todas las semanas (paga la seña, que queda en depósito).
drop function if exists public.reservar_turno(bigint, text, text, text, text, text, text, integer);
create or replace function public.reservar_turno(turno bigint, nombre text, apellido text, dni text, telefono text, tipo text,
                                                 numero_comprobante text, monto_visto integer, fijo boolean default false)
returns table (id uuid, numero bigint) language plpgsql security definer set search_path = '' as $$
declare
  r public.reservas;
begin
  if not exists (select 1 from public.turnos_disponibles() d where d.id = reservar_turno.turno) then
    raise exception 'Ese horario ya no está disponible';
  end if;
  -- Desde la página se reserva con 24 horas de anticipación; para antes, por WhatsApp.
  if exists (select 1 from public.turnos x where x.id = reservar_turno.turno
              and x.fecha + x.desde < (now() at time zone 'America/Argentina/Buenos_Aires') + interval '24 hours') then
    raise exception 'Los turnos se reservan con 24 horas de anticipación. Para reservar antes, escribinos por WhatsApp al 11 7633-4362';
  end if;
  if coalesce(reservar_turno.fijo, false) and reservar_turno.tipo is distinct from 'sena' then
    raise exception 'Para la cancha fija se paga la seña';
  end if;
  r := public.crear_reserva(reservar_turno.turno, reservar_turno.nombre, reservar_turno.apellido, reservar_turno.dni,
                            reservar_turno.telefono, reservar_turno.tipo, 'transferencia', reservar_turno.numero_comprobante);
  if r.monto is distinct from reservar_turno.monto_visto then
    raise exception 'El valor cambió. Recargá la página para ver el actual';
  end if;
  -- Para que nadie ocupe muchos horarios sin confirmar.
  if (select count(*) from public.reservas x
       where x.estado in ('iniciada', 'en_revision') and (x.dni = r.dni or x.telefono = r.telefono)) > 3 then
    raise exception 'Ya tenés 3 reservas esperando confirmación. Esperá la respuesta del club';
  end if;
  if coalesce(reservar_turno.fijo, false) then
    update public.reservas x set pide_fijo = true where x.id = r.id;
  end if;
  return query select r.id, r.numero;
end
$$;
revoke execute on function public.reservar_turno(bigint, text, text, text, text, text, text, integer, boolean) from public;
grant execute on function public.reservar_turno(bigint, text, text, text, text, text, text, integer, boolean) to anon, authenticated;

-- Público, paso 2: sube el comprobante a la carpeta de su reserva (un solo archivo, dentro de los 15 minutos).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('comprobantes-turnos', 'comprobantes-turnos', false, 5242880, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do update
  set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
create or replace function public.puede_subir_comprobante_turno(archivo text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.reservas r
                  where r.id::text = split_part(archivo, '/', 1) and r.estado = 'iniciada'
                    and r.creado_at > now() - interval '15 minutes')
     and not exists (select 1 from storage.objects o
                      where o.bucket_id = 'comprobantes-turnos' and split_part(o.name, '/', 1) = split_part(archivo, '/', 1))
$$;
revoke execute on function public.puede_subir_comprobante_turno(text) from public;
grant execute on function public.puede_subir_comprobante_turno(text) to anon, authenticated;
drop policy if exists "comprobantes de turnos" on storage.objects;
create policy "comprobantes de turnos" on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'comprobantes-turnos' and public.puede_subir_comprobante_turno(name));
drop policy if exists "directivos ven comprobantes de turnos" on storage.objects;
create policy "directivos ven comprobantes de turnos" on storage.objects for select to authenticated
  using (bucket_id = 'comprobantes-turnos' and (select public.es_directivo()));

-- Público, paso 3: avisa que el comprobante está subido. Queda para que la revisen los directivos.
create or replace function public.enviar_reserva(reserva uuid, comprobante text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if split_part(comprobante, '/', 1) is distinct from reserva::text
     or not exists (select 1 from storage.objects o where o.bucket_id = 'comprobantes-turnos' and o.name = comprobante) then
    raise exception 'Falta el comprobante';
  end if;
  update public.reservas x set estado = 'en_revision', comprobante_path = comprobante where x.id = reserva and x.estado = 'iniciada';
  if not found then
    raise exception 'La reserva se venció. Elegí el horario de nuevo';
  end if;
end
$$;
revoke execute on function public.enviar_reserva(uuid, text) from public;
grant execute on function public.enviar_reserva(uuid, text) to anon, authenticated;

-- Si la subida falla, se libera el horario enseguida (el id solo lo conoce quien reservó).
create or replace function public.soltar_reserva(reserva uuid)
returns void language sql security definer set search_path = '' as $$
  delete from public.reservas x where x.id = reserva and x.estado = 'iniciada'
$$;
revoke execute on function public.soltar_reserva(uuid) from public;
grant execute on function public.soltar_reserva(uuid) to anon, authenticated;

-- ----- Turnos: lo que hacen los directivos -----
-- El libro contable también anota los alquileres: con la reserva en lugar del pago de cuota.
alter table public.libro_contable alter column pago_id drop not null;
alter table public.libro_contable alter column dni drop not null;   -- en los alquileres es opcional
alter table public.libro_contable add column if not exists reserva_id uuid;
create index if not exists libro_contable_por_reserva on public.libro_contable (reserva_id);

create or replace function public.exigir_directivo()
returns text language plpgsql stable security definer set search_path = '' as $$
declare
  quien text;
begin
  if not public.es_directivo() then
    raise exception 'Solo los directivos pueden hacer esto';
  end if;
  select initcap(a.apellido || ' ' || a.nombre) into quien from public.socios a where a.id = auth.uid();
  return coalesce(quien, 'Directivo');
end
$$;
revoke execute on function public.exigir_directivo() from public, anon, authenticated;

create or replace function public.texto_turno(cancha text, fecha date, desde time)
returns text language sql stable security definer set search_path = '' as $$
  select c.nombre || ' · ' || to_char(texto_turno.fecha, 'DD/MM/YYYY') || ' ' || to_char(texto_turno.desde, 'HH24:MI')
    from public.canchas c where c.id = texto_turno.cancha
$$;
revoke execute on function public.texto_turno(text, date, time) from public, anon, authenticated;

create or replace function public.anotar_turno(accion text, r public.reservas, detalle text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into public.actividad (autor_id, autor, accion, socio, detalle)
  values (auth.uid(), public.exigir_directivo(), anotar_turno.accion,
          case when r.id is not null then r.apellido || ' ' || r.nombre || coalesce(' (DNI ' || r.dni || ')', '') end,
          concat_ws(' · ', public.texto_turno(r.cancha, r.fecha, r.desde), anotar_turno.detalle));
end
$$;
revoke execute on function public.anotar_turno(text, public.reservas, text) from public, anon, authenticated;

-- Suma un cobro a la reserva y lo anota en el libro contable.
create or replace function public.cobrar_reserva(reserva uuid, importe integer, medio text, numero_comprobante text, dia date, que text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  r public.reservas;
begin
  update public.reservas x set pagado = x.pagado + importe where x.id = reserva returning * into r;
  insert into public.libro_contable (tipo, reserva_id, apellido, nombre, dni, concepto, periodo, pagador, medio,
                                     numero_comprobante, fecha_pago, monto, registro)
  values ('ingreso', r.id, r.apellido, r.nombre, r.dni,
          'Alquiler ' || public.texto_turno(r.cancha, r.fecha, r.desde) || ' (' || que || ')', to_char(r.fecha, 'YYYY-MM'),
          r.nombre || ' ' || r.apellido, cobrar_reserva.medio,
          case when cobrar_reserva.medio = 'transferencia' then cobrar_reserva.numero_comprobante end, dia, importe, public.exigir_directivo());
end
$$;
revoke execute on function public.cobrar_reserva(uuid, integer, text, text, date, text) from public, anon, authenticated;

-- Carga horarios: de una fecha a otra, en los días elegidos (1 = lunes … 7 = domingo), desde y hasta
-- tal hora, cada tantos minutos. Los que se pisan con uno ya cargado se saltean.
create or replace function public.agregar_turnos(cancha text, fecha_desde date, fecha_hasta date, dias integer[],
                                                 hora_desde time, hora_hasta time, minutos integer)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  dia date;
  ini integer := extract(epoch from hora_desde) / 60;
  fin integer := extract(epoch from hora_hasta) / 60;
  m integer;
  cuantos integer := 0;
begin
  perform public.exigir_directivo();
  if fin = 0 then fin := 1440; end if;   -- "hasta las 00:00" es la medianoche
  if not exists (select 1 from public.canchas c where c.id = agregar_turnos.cancha) then
    raise exception 'Elegí la cancha';
  end if;
  if fecha_desde is null or fecha_hasta is null or fecha_hasta < fecha_desde or fecha_hasta > fecha_desde + 92
     or fecha_desde < (now() at time zone 'America/Argentina/Buenos_Aires')::date then
    raise exception 'Revisá las fechas: desde hoy en adelante y hasta 3 meses por vez';
  end if;
  if coalesce(cardinality(dias), 0) = 0 then
    raise exception 'Elegí al menos un día de la semana';
  end if;
  if minutos is null or minutos not between 30 and 240 or ini is null or fin is null or ini + minutos > fin then
    raise exception 'Revisá las horas: no entra ningún turno';
  end if;
  perform pg_advisory_xact_lock(hashtext('agregar_turnos'));   -- de a uno, para que no se pisen
  for dia in select d::date from generate_series(fecha_desde, fecha_hasta, interval '1 day') d
              where extract(isodow from d)::integer = any (dias) loop
    -- Si en ese horario ya hay una cancha fija reservada, ese turno pasa a ser parte del día cargado
    -- (deja de estar oculto en la página y no se borra al dar de baja la cancha fija).
    update public.turnos t set de_fijo = false
     where t.cancha = agregar_turnos.cancha and t.fecha = dia and t.de_fijo
       and extract(epoch from t.desde) / 60 < fin and extract(epoch from t.hasta) / 60 > ini;
    m := ini;
    while m + minutos <= fin loop
      if not exists (select 1 from public.turnos t where t.cancha = agregar_turnos.cancha and t.fecha = dia
                        and extract(epoch from t.desde) / 60 < m + minutos and extract(epoch from t.hasta) / 60 > m) then
        insert into public.turnos (cancha, fecha, desde, hasta)
        values (agregar_turnos.cancha, dia, make_time(m / 60, m % 60, 0),
                case when m + minutos = 1440 then time '24:00' else make_time((m + minutos) / 60, (m + minutos) % 60, 0) end);
        cuantos := cuantos + 1;
      end if;
      m := m + minutos;
    end loop;
  end loop;
  if cuantos > 0 then
    perform public.anotar_turno('Agregó turnos', null, format('%s de %s, del %s al %s', cuantos,
      (select c.nombre from public.canchas c where c.id = agregar_turnos.cancha), to_char(fecha_desde, 'DD/MM/YYYY'), to_char(fecha_hasta, 'DD/MM/YYYY')));
  end if;
  return cuantos;
end
$$;
revoke execute on function public.agregar_turnos(text, date, date, integer[], time, time, integer) from public, anon;
grant execute on function public.agregar_turnos(text, date, date, integer[], time, time, integer) to authenticated;

-- Quita horarios libres. Los que tienen una reserva no se tocan.
create or replace function public.quitar_turnos(ids bigint[])
returns integer language plpgsql security definer set search_path = '' as $$
declare
  cuantos integer;
begin
  perform public.exigir_directivo();
  perform 1 from public.turnos t where t.id = any (ids) order by t.id for update;
  delete from public.reservas r where r.turno_id = any (ids) and r.estado = 'iniciada' and r.creado_at <= now() - interval '15 minutes';
  delete from public.turnos t where t.id = any (ids)
     and not exists (select 1 from public.reservas r where r.turno_id = t.id and r.estado in ('iniciada', 'en_revision', 'confirmada'));
  get diagnostics cuantos = row_count;
  if cuantos > 0 then
    perform public.anotar_turno('Quitó turnos', null, format('%s libres', cuantos));
  end if;
  return cuantos;
end
$$;
revoke execute on function public.quitar_turnos(bigint[]) from public, anon;
grant execute on function public.quitar_turnos(bigint[]) to authenticated;

-- Confirma una reserva pedida desde la página, después de mirar el comprobante.
create or replace function public.confirmar_reserva(reserva uuid, numero_comprobante text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  r public.reservas;
begin
  perform public.exigir_directivo();
  update public.reservas x set estado = 'confirmada',
         numero_comprobante = coalesce(left(nullif(trim(confirmar_reserva.numero_comprobante), ''), 40), x.numero_comprobante)
   where x.id = reserva and x.estado = 'en_revision' returning * into r;
  if r.id is null then
    raise exception 'Esa reserva ya fue revisada';
  end if;
  if r.pide_fijo then
    -- Cancha fija: la seña no se descuenta de esta semana, queda en depósito (ver turnos fijos, más abajo).
    perform public.crear_fijo_desde_reserva(r.id);
    perform public.anotar_turno('Confirmó una cancha fija', r, format('seña $%s', r.monto));
    return;
  end if;
  perform public.cobrar_reserva(r.id, r.monto, r.medio, r.numero_comprobante,
                                (r.creado_at at time zone 'America/Argentina/Buenos_Aires')::date, case r.tipo when 'sena' then 'seña' else 'total' end);
  perform public.anotar_turno('Confirmó una reserva', r, format('$%s', r.monto));
end
$$;
revoke execute on function public.confirmar_reserva(uuid, text) from public, anon;
grant execute on function public.confirmar_reserva(uuid, text) to authenticated;

create or replace function public.rechazar_reserva(reserva uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  r public.reservas;
begin
  perform public.exigir_directivo();
  update public.reservas x set estado = 'rechazada' where x.id = reserva and x.estado = 'en_revision' returning * into r;
  if r.id is null then
    raise exception 'Esa reserva ya fue revisada';
  end if;
  perform public.anotar_turno('Rechazó una reserva', r, null);
end
$$;
revoke execute on function public.rechazar_reserva(uuid) from public, anon;
grant execute on function public.rechazar_reserva(uuid) to authenticated;

-- Reserva hecha en el club o por teléfono: la anota un directivo y queda confirmada.
create or replace function public.anotar_reserva(turno bigint, nombre text, apellido text, dni text, telefono text, tipo text,
                                                 medio text, numero_comprobante text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  r public.reservas;
begin
  perform public.exigir_directivo();
  r := public.crear_reserva(anotar_reserva.turno, anotar_reserva.nombre, anotar_reserva.apellido, anotar_reserva.dni,
                            anotar_reserva.telefono, anotar_reserva.tipo, anotar_reserva.medio, anotar_reserva.numero_comprobante);
  update public.reservas x set estado = 'confirmada' where x.id = r.id;
  perform public.cobrar_reserva(r.id, r.monto, r.medio, r.numero_comprobante,
                                (now() at time zone 'America/Argentina/Buenos_Aires')::date, case r.tipo when 'sena' then 'seña' else 'total' end);
  perform public.anotar_turno('Anotó una reserva', r, format('$%s en %s', r.monto, r.medio));
end
$$;
revoke execute on function public.anotar_reserva(bigint, text, text, text, text, text, text, text) from public, anon;
grant execute on function public.anotar_reserva(bigint, text, text, text, text, text, text, text) to authenticated;

-- Cobra lo que falta (el total menos la seña).
create or replace function public.cobrar_saldo(reserva uuid, medio text, numero_comprobante text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  r public.reservas;
begin
  perform public.exigir_directivo();
  if cobrar_saldo.medio is null or cobrar_saldo.medio not in ('efectivo', 'transferencia') then
    raise exception 'Elegí el medio de pago: efectivo o transferencia';
  end if;
  select * into r from public.reservas x where x.id = reserva and x.estado = 'confirmada' for update;
  if r.id is null or r.pagado >= r.precio then
    raise exception 'Esa reserva no tiene saldo para cobrar';
  end if;
  perform public.cobrar_reserva(r.id, r.precio - r.pagado, cobrar_saldo.medio, left(nullif(trim(cobrar_saldo.numero_comprobante), ''), 40),
                                (now() at time zone 'America/Argentina/Buenos_Aires')::date, 'saldo');
  perform public.anotar_turno('Cobró el saldo de una reserva', r, format('$%s en %s', r.precio - r.pagado, cobrar_saldo.medio));
end
$$;
revoke execute on function public.cobrar_saldo(uuid, text, text) from public, anon;
grant execute on function public.cobrar_saldo(uuid, text, text) to authenticated;

-- Cancela una reserva confirmada y libera el horario. Si se devuelve la plata, el libro anota la anulación.
create or replace function public.cancelar_reserva(reserva uuid, devolver boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  r public.reservas;
  quien text := public.exigir_directivo();
begin
  if devolver is null then
    raise exception 'Elegí si se devuelve el dinero';
  end if;
  update public.reservas x set estado = 'cancelada' where x.id = reserva and x.estado = 'confirmada' returning * into r;
  if r.id is null then
    raise exception 'Esa reserva ya no está confirmada';
  end if;
  if devolver then
    insert into public.libro_contable (tipo, reserva_id, apellido, nombre, dni, concepto, periodo, pagador, medio,
                                       numero_comprobante, fecha_pago, monto, registro)
    select 'anulacion', l.reserva_id, l.apellido, l.nombre, l.dni, l.concepto, l.periodo, l.pagador, l.medio,
           l.numero_comprobante, l.fecha_pago, -l.monto, quien
      from public.libro_contable l where l.reserva_id = r.id and l.tipo = 'ingreso' order by l.id;
    update public.reservas x set pagado = 0 where x.id = r.id;
  end if;
  perform public.anotar_turno('Canceló una reserva', r, case when devolver then format('se devolvieron $%s', r.pagado) else 'sin devolución' end);
end
$$;
revoke execute on function public.cancelar_reserva(uuid, boolean) from public, anon;
grant execute on function public.cancelar_reserva(uuid, boolean) to authenticated;

-- ----- Turnos fijos -----
-- Cancha fija: el mismo día y horario todas las semanas, hasta que la den de baja. La pide la persona desde
-- turnos.html (marca "cancha fija" y paga la seña) o la anota un directivo. La seña se cobra una sola vez y queda
-- en depósito mientras dure. Cada semana, se cobra el total de la cancha desde la agenda
-- ("Cobrar el total"): la seña no se descuenta, pasa a la semana siguiente. Las semanas se reservan solas unas 12 semanas hacia adelante y se renuevan al abrir el panel.
-- Al darla de baja se elige si la seña se devuelve (el libro contable anota la anulación) o queda para el club.
-- Si para una semana hubo que crear el horario, queda marcado (de_fijo): al terminar se quita.
create table if not exists public.turnos_fijos (
  id uuid primary key default gen_random_uuid(),
  cancha text not null references public.canchas,
  nombre text not null,
  apellido text not null,
  dni text,
  telefono text not null,
  sena integer not null,
  sena_medio text not null check (sena_medio in ('efectivo', 'transferencia')),
  activo boolean not null default true,
  sena_devuelta boolean not null default false,
  creado_at timestamptz not null default now()
);
alter table public.turnos_fijos add column if not exists dia_semana integer;   -- 1 = lunes … 7 = domingo
alter table public.turnos_fijos add column if not exists desde time;
alter table public.turnos_fijos add column if not exists hasta time;
alter table public.turnos_fijos add column if not exists hasta_fecha date;     -- última semana ya reservada
alter table public.turnos_fijos enable row level security;
revoke all on public.turnos_fijos from anon, authenticated;
grant select on public.turnos_fijos to authenticated;
drop policy if exists "directivos ven turnos fijos" on public.turnos_fijos;
create policy "directivos ven turnos fijos" on public.turnos_fijos for select to authenticated using ((select public.es_directivo()));
alter table public.reservas add column if not exists fijo uuid;
alter table public.reservas add column if not exists pide_fijo boolean not null default false;
create index if not exists reservas_por_fijo on public.reservas (fijo) where fijo is not null;
alter table public.turnos add column if not exists de_fijo boolean not null default false;

-- Reserva las semanas que faltan de una cancha fija, hasta 12 semanas desde hoy (uso interno).
create or replace function public.extender_fijo(fijo uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  hoy date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
  f public.turnos_fijos;
  c public.canchas;
  t public.turnos;
  dia date;
  limite date;
  hechos integer := 0;
  ocupados text[] := '{}';
begin
  select * into f from public.turnos_fijos x where x.id = extender_fijo.fijo for update;
  if f.id is null or not f.activo or f.dia_semana is null or f.hasta_fecha is null then
    return jsonb_build_object('reservados', 0, 'ocupados', '[]'::jsonb);
  end if;
  select * into c from public.canchas x where x.id = f.cancha;
  perform pg_advisory_xact_lock(hashtext('agregar_turnos'));   -- de a uno, para que no se pise con otras cargas
  dia := f.hasta_fecha + 7;
  while dia < hoy loop dia := dia + 7; end loop;
  limite := greatest(hoy + 84, dia);
  while dia <= limite loop
    select * into t from public.turnos x where x.cancha = f.cancha and x.fecha = dia and x.desde = f.desde and x.hasta = f.hasta for update;
    if t.id is null and exists (select 1 from public.turnos x where x.cancha = f.cancha and x.fecha = dia and x.desde < f.hasta and x.hasta > f.desde) then
      ocupados := ocupados || to_char(dia, 'DD/MM');   -- hay otro horario que se pisa con este
    else
      if t.id is null then
        insert into public.turnos (cancha, fecha, desde, hasta, de_fijo) values (f.cancha, dia, f.desde, f.hasta, true) returning * into t;
      end if;
      delete from public.reservas x
       where x.turno_id = t.id and x.estado = 'iniciada' and x.creado_at <= now() - interval '15 minutes';
      if exists (select 1 from public.reservas x where x.turno_id = t.id and x.estado in ('iniciada', 'en_revision', 'confirmada')) then
        ocupados := ocupados || to_char(dia, 'DD/MM');
      else
        -- Cada semana se cobra el total de la cancha (la seña queda aparte, en depósito).
        insert into public.reservas (turno_id, cancha, fecha, desde, hasta, nombre, apellido, dni, telefono, tipo, precio, monto, medio, estado, fijo)
        values (t.id, f.cancha, dia, f.desde, f.hasta, f.nombre, f.apellido, f.dni, f.telefono, 'total', c.precio, 0, 'efectivo', 'confirmada', f.id);
        hechos := hechos + 1;
      end if;
    end if;
    update public.turnos_fijos x set hasta_fecha = dia where x.id = f.id;
    dia := dia + 7;
  end loop;
  return jsonb_build_object('reservados', hechos, 'ocupados', to_jsonb(ocupados));
end
$$;
revoke execute on function public.extender_fijo(uuid) from public, anon, authenticated;

-- Renueva todas las canchas fijas (la llama el panel de directivos al abrir la pestaña Turnos).
create or replace function public.extender_turnos_fijos()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  f record;
  total integer := 0;
begin
  perform public.exigir_directivo();
  for f in select x.id from public.turnos_fijos x where x.activo loop
    total := total + (public.extender_fijo(f.id) ->> 'reservados')::integer;
  end loop;
  return total;
end
$$;
revoke execute on function public.extender_turnos_fijos() from public, anon;
grant execute on function public.extender_turnos_fijos() to authenticated;

-- Anota la seña en el libro contable (una sola vez; reserva_id = la cancha fija). Uso interno.
create or replace function public.asentar_sena_fijo(fijo uuid, numero_comprobante text, dia date)
returns void language plpgsql security definer set search_path = '' as $$
declare
  f public.turnos_fijos;
begin
  select * into f from public.turnos_fijos x where x.id = asentar_sena_fijo.fijo;
  insert into public.libro_contable (tipo, reserva_id, apellido, nombre, dni, concepto, periodo, pagador, medio,
                                     numero_comprobante, fecha_pago, monto, registro)
  values ('ingreso', f.id, f.apellido, f.nombre, f.dni,
          'Seña cancha fija ' || (select c.nombre from public.canchas c where c.id = f.cancha) || ' · ' ||
            (array['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábados', 'domingos'])[f.dia_semana] || ' ' || to_char(f.desde, 'HH24:MI'),
          to_char(asentar_sena_fijo.dia, 'YYYY-MM'), f.nombre || ' ' || f.apellido, f.sena_medio,
          case when f.sena_medio = 'transferencia' then asentar_sena_fijo.numero_comprobante end,
          asentar_sena_fijo.dia, f.sena, public.exigir_directivo());
end
$$;
revoke execute on function public.asentar_sena_fijo(uuid, text, date) from public, anon, authenticated;

-- Cancha fija anotada por un directivo (en el club o por teléfono): se cobra la seña ahí.
drop function if exists public.anotar_turno_fijo(text, integer, time, time, date, date, text, text, text, text);
drop function if exists public.anotar_turno_fijo(text, integer, time, time, date, date, text, text, text, text, text);
create or replace function public.anotar_turno_fijo(cancha text, dia_semana integer, hora_desde time, hora_hasta time,
                                                    fecha_desde date, nombre text, apellido text, dni text, telefono text, sena_medio text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  hoy date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
  c public.canchas;
  grupo uuid := gen_random_uuid();
  primera date;
  hd time := anotar_turno_fijo.hora_desde;
  hh time := case when anotar_turno_fijo.hora_hasta = time '00:00' then time '24:00' else anotar_turno_fijo.hora_hasta end;
  doc text := nullif(regexp_replace(trim(coalesce(anotar_turno_fijo.dni, '')), '[\s.-]', '', 'g'), '');
  tel text := regexp_replace(regexp_replace(coalesce(anotar_turno_fijo.telefono, ''), '\D', '', 'g'), '^(549|54|0)', '');
  res jsonb;
  r public.reservas;
begin
  perform public.exigir_directivo();
  select * into c from public.canchas x where x.id = anotar_turno_fijo.cancha;
  if c.id is null then
    raise exception 'Elegí la cancha';
  end if;
  if anotar_turno_fijo.dia_semana is null or anotar_turno_fijo.dia_semana not between 1 and 7 then
    raise exception 'Elegí el día de la semana';
  end if;
  if hd is null or hh is null or hh <= hd then
    raise exception 'Revisá las horas: la de fin tiene que ser después de la de inicio';
  end if;
  if anotar_turno_fijo.fecha_desde is null or anotar_turno_fijo.fecha_desde < hoy or anotar_turno_fijo.fecha_desde > hoy + 186 then
    raise exception 'Revisá la fecha: desde hoy en adelante';
  end if;
  if coalesce(length(trim(anotar_turno_fijo.nombre)), 0) not between 1 and 60
     or coalesce(length(trim(anotar_turno_fijo.apellido)), 0) not between 1 and 60 then
    raise exception 'Completá nombre y apellido';
  end if;
  if doc !~ '^\d{7,8}$' then
    raise exception 'El DNI es opcional, pero si lo ponés tiene que tener 7 u 8 números';
  end if;
  if tel !~ '^\d{10}$' then
    raise exception 'El teléfono va con característica, sin 0 y sin 15. Por ejemplo: 11 1234-5678';
  end if;
  if anotar_turno_fijo.sena_medio is null or anotar_turno_fijo.sena_medio not in ('efectivo', 'transferencia') then
    raise exception 'Elegí cómo pagó la seña: efectivo o transferencia';
  end if;
  primera := anotar_turno_fijo.fecha_desde + ((anotar_turno_fijo.dia_semana - extract(isodow from anotar_turno_fijo.fecha_desde)::integer + 7) % 7);
  insert into public.turnos_fijos (id, cancha, nombre, apellido, dni, telefono, sena, sena_medio, dia_semana, desde, hasta, hasta_fecha)
  values (grupo, c.id, initcap(trim(anotar_turno_fijo.nombre)), initcap(trim(anotar_turno_fijo.apellido)), doc, tel,
          c.sena, anotar_turno_fijo.sena_medio, anotar_turno_fijo.dia_semana, hd, hh, primera - 7);
  res := public.extender_fijo(grupo);
  if (res ->> 'reservados')::integer = 0 then
    raise exception 'Ese horario ya está ocupado todas esas semanas: no se anotó nada';
  end if;
  perform public.asentar_sena_fijo(grupo, null, hoy);
  select * into r from public.reservas x where x.fijo = grupo order by x.fecha limit 1;
  perform public.anotar_turno('Anotó una cancha fija', r, format('seña $%s en %s', c.sena, anotar_turno_fijo.sena_medio));
  return res || jsonb_build_object('sena', c.sena);
end
$$;
revoke execute on function public.anotar_turno_fijo(text, integer, time, time, date, text, text, text, text, text) from public, anon;
grant execute on function public.anotar_turno_fijo(text, integer, time, time, date, text, text, text, text, text) to authenticated;

-- Cancha fija pedida desde la página: al confirmar la reserva, la seña que pagó queda en depósito,
-- esa semana pasa a ser la primera de la cancha fija y se reservan las siguientes (uso interno).
create or replace function public.crear_fijo_desde_reserva(reserva uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  r public.reservas;
  grupo uuid := gen_random_uuid();
begin
  select * into r from public.reservas x where x.id = crear_fijo_desde_reserva.reserva;
  insert into public.turnos_fijos (id, cancha, nombre, apellido, dni, telefono, sena, sena_medio, dia_semana, desde, hasta, hasta_fecha)
  values (grupo, r.cancha, r.nombre, r.apellido, r.dni, r.telefono, r.monto, r.medio, extract(isodow from r.fecha)::integer, r.desde, r.hasta, r.fecha);
  update public.reservas x set fijo = grupo where x.id = r.id;   -- esa semana también se cobra entera
  perform public.asentar_sena_fijo(grupo, r.numero_comprobante, (r.creado_at at time zone 'America/Argentina/Buenos_Aires')::date);
  return public.extender_fijo(grupo);
end
$$;
revoke execute on function public.crear_fijo_desde_reserva(uuid) from public, anon, authenticated;

-- Da de baja una cancha fija: cancela las semanas que faltan (de hoy en adelante) que todavía no se pagaron
-- y resuelve la seña: se devuelve (el libro anota la anulación) o queda para el club.
-- Las semanas ya pagadas se dejan: se cancelan una por una desde la agenda, eligiendo si se devuelve el dinero.
drop function if exists public.terminar_turno_fijo(uuid);
create or replace function public.terminar_turno_fijo(fijo uuid, devolver_sena boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  hoy date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
  quien text := public.exigir_directivo();
  f public.turnos_fijos;
  r public.reservas;
  cuantos integer;
  pagadas integer;
  turnos_libres bigint[];
begin
  if terminar_turno_fijo.devolver_sena is null then
    raise exception 'Elegí si se devuelve la seña';
  end if;
  select * into f from public.turnos_fijos x where x.id = terminar_turno_fijo.fijo for update;
  select * into r from public.reservas x where x.fijo = terminar_turno_fijo.fijo order by x.fecha limit 1;
  if f.id is null and r.id is null then
    raise exception 'Esa cancha fija no existe';
  end if;
  update public.turnos_fijos x set activo = false where x.id = terminar_turno_fijo.fijo;   -- que no se renueve más
  with canceladas as (
    update public.reservas x set estado = 'cancelada'
     where x.fijo = terminar_turno_fijo.fijo and x.estado = 'confirmada' and x.fecha >= hoy and x.pagado = 0
    returning x.turno_id
  )
  select count(*), coalesce(array_agg(turno_id), '{}') into cuantos, turnos_libres from canceladas;
  -- Los horarios que se crearon solo para la cancha fija se quitan (ya quedaron libres).
  delete from public.turnos t where t.id = any (turnos_libres) and t.de_fijo
     and not exists (select 1 from public.reservas y where y.turno_id = t.id and y.estado in ('iniciada', 'en_revision', 'confirmada'));
  select count(*) into pagadas from public.reservas x
   where x.fijo = terminar_turno_fijo.fijo and x.estado = 'confirmada' and x.fecha >= hoy;
  if f.id is not null and f.activo then
    update public.turnos_fijos x set sena_devuelta = terminar_turno_fijo.devolver_sena where x.id = f.id;
    if terminar_turno_fijo.devolver_sena then
      insert into public.libro_contable (tipo, reserva_id, apellido, nombre, dni, concepto, periodo, pagador, medio,
                                         numero_comprobante, fecha_pago, monto, registro)
      select 'anulacion', l.reserva_id, l.apellido, l.nombre, l.dni, l.concepto, l.periodo, l.pagador, l.medio,
             l.numero_comprobante, l.fecha_pago, -l.monto, quien
        from public.libro_contable l where l.reserva_id = f.id and l.tipo = 'ingreso' order by l.id;
    end if;
  end if;
  perform public.anotar_turno('Dio de baja una cancha fija', r, concat_ws(' · ',
    format('%s semanas canceladas', cuantos),
    case when f.id is not null and f.activo then
      case when terminar_turno_fijo.devolver_sena then format('se devolvió la seña ($%s)', f.sena) else format('el club se queda con la seña ($%s)', f.sena) end
    end));
  return jsonb_build_object('canceladas', cuantos, 'pagadas', pagadas);
end
$$;
revoke execute on function public.terminar_turno_fijo(uuid, boolean) from public, anon;
grant execute on function public.terminar_turno_fijo(uuid, boolean) to authenticated;

-- La página solo muestra los días (por cancha) que cargó un directivo con «Agregar turnos». Las semanas de
-- una cancha fija se reservan igual, pero si ese día todavía no se cargó, no aparecen: se ven cuando se carga.
create or replace function public.turnos_disponibles()
returns table (id bigint, cancha text, fecha date, desde time, hasta time, libre boolean)
language sql stable security definer set search_path = '' as $$
  select t.id, t.cancha, t.fecha, t.desde, t.hasta,
         not exists (select 1 from public.reservas r where r.turno_id = t.id
                        and (r.estado in ('en_revision', 'confirmada')
                             or (r.estado = 'iniciada' and r.creado_at > now() - interval '15 minutes')))
    from public.turnos t
   where t.fecha + t.desde > now() at time zone 'America/Argentina/Buenos_Aires'
     and t.fecha <= (now() at time zone 'America/Argentina/Buenos_Aires')::date + 30
     and exists (select 1 from public.turnos c where c.cancha = t.cancha and c.fecha = t.fecha and not c.de_fijo)
   order by t.fecha, t.desde, t.cancha
$$;
revoke execute on function public.turnos_disponibles() from public;
grant execute on function public.turnos_disponibles() to anon, authenticated;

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
-- (o en el SQL Editor: select public.registrar_pago('DNI', 'AAAA-MM', 'efectivo');).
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
  p.medio,
  p.numero_comprobante,
  p.pagador,
  p.fecha_pago,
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

-- ---------- Si un directivo pierde o cambia el celular ----------
-- Ejecutá esto cambiando el DNI. Cuando vuelva a entrar, la página le pide activar el código
-- en el celular nuevo. Hacelo solo si estás seguro de que es esa persona quien lo pide:
-- delete from auth.mfa_factors
--  where user_id = (select id from public.socios where dni = '12345678');

-- ---------- Contador de visitas de la portada ----------
-- Solo guarda el total: nada de quién entró. La portada (contador.js) suma una visita por navegador por día.
create table if not exists public.visitas (
  id smallint primary key default 1 check (id = 1),
  total bigint not null default 0
);
insert into public.visitas (id) values (1) on conflict (id) do nothing;
alter table public.visitas enable row level security;
revoke all on public.visitas from anon, authenticated;

create or replace function public.sumar_visita()
returns bigint language sql security definer set search_path = '' as $$
  update public.visitas set total = total + 1 where id = 1 returning total;
$$;
create or replace function public.ver_visitas()
returns bigint language sql stable security definer set search_path = '' as $$
  select total from public.visitas where id = 1;
$$;
revoke execute on function public.sumar_visita(), public.ver_visitas() from public;
grant execute on function public.sumar_visita(), public.ver_visitas() to anon, authenticated;

-- ---------- Al final: que la página vea enseguida los cambios de la base ----------
notify pgrst, 'reload schema';
