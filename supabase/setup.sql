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

-- ---------- Al final: que la página vea enseguida los cambios de la base ----------
notify pgrst, 'reload schema';
