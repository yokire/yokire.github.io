-- Код профиля для квиза.
-- Запускается один раз, после supabase-setup.sql:
-- Supabase → SQL Editor → вставить этот текст → Run.
-- Если запустить ещё раз, ничего не сломается.
--
-- Что меняется:
-- 1. У каждого профиля есть код. В базе хранится не сам код,
--    а его зашифрованный отпечаток (bcrypt), узнать код по нему нельзя.
-- 2. Создать профиль, войти в него («Это мой профиль») и сохранить
--    результат теперь можно только через функции ниже. Они проверяют код
--    и выдают браузеру ключ. Без ключа записать результат в профиль нельзя.
-- 3. Коды и ключи лежат в отдельной схеме quiz_private,
--    которую с сайта нельзя ни прочитать, ни изменить.
-- 4. Защита от подбора: после 5 неверных кодов подряд
--    вход в этот профиль закрывается на 15 минут.
-- 5. У старых профилей (созданных до этого обновления) кода нет.
--    Первый, кто введёт код для такого профиля, задаёт ему этот код.
-- 6. Читать имена и результаты по-прежнему могут все.

create extension if not exists pgcrypto with schema extensions;

-- ---------- Закрытая часть ----------

create schema if not exists quiz_private;
revoke all on schema quiz_private from public, anon, authenticated;

-- Коды профилей (только отпечатки) и счётчик неверных попыток
create table if not exists quiz_private.player_codes (
    player_id uuid primary key references public.quiz_players (id) on delete cascade,
    code_hash text not null,
    failed_attempts int not null default 0,
    locked_until timestamptz
);

-- Ключи браузеров. Тоже только отпечатки (sha256)
create table if not exists quiz_private.player_tokens (
    token_hash text primary key,
    player_id uuid not null references public.quiz_players (id) on delete cascade,
    created_at timestamptz not null default now()
);

revoke all on all tables in schema quiz_private from public, anon, authenticated;

-- Выдать новый ключ браузеру (внутренняя функция)
create or replace function quiz_private.new_token(p_player_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_token text := encode(extensions.gen_random_bytes(32), 'hex');
begin
    insert into quiz_private.player_tokens (token_hash, player_id)
    values (encode(extensions.digest(v_token, 'sha256'), 'hex'), p_player_id);

    return v_token;
end;
$$;

revoke all on function quiz_private.new_token(uuid) from public, anon, authenticated;

-- ---------- Функции для сайта ----------

-- Создать профиль с кодом. Возвращает id профиля и ключ браузера.
create or replace function public.quiz_create_player(p_name text, p_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_id uuid;
begin
    if p_code is null or char_length(p_code) < 6 or char_length(p_code) > 64 then
        return jsonb_build_object('ok', false, 'error', 'bad_code');
    end if;

    -- Проверки имени (длина, повтор) делает сама таблица
    insert into public.quiz_players (name)
    values (p_name)
    returning id into v_id;

    insert into quiz_private.player_codes (player_id, code_hash)
    values (v_id, extensions.crypt(p_code, extensions.gen_salt('bf', 8)));

    return jsonb_build_object(
        'ok', true,
        'player_id', v_id,
        'token', quiz_private.new_token(v_id)
    );
end;
$$;

-- Войти в свой профиль по коду («Это мой профиль»). Возвращает ключ браузера.
-- Если у профиля ещё нет кода (старый профиль), введённый код становится его кодом.
create or replace function public.quiz_claim_player(p_player_id uuid, p_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_row quiz_private.player_codes%rowtype;
begin
    if p_code is null or char_length(p_code) < 6 or char_length(p_code) > 64 then
        return jsonb_build_object('ok', false, 'error', 'bad_code');
    end if;

    if not exists (select 1 from public.quiz_players where id = p_player_id) then
        return jsonb_build_object('ok', false, 'error', 'no_player');
    end if;

    -- Старый профиль без кода: этот код становится его кодом.
    -- on conflict do nothing: если двое одновременно, код задаст только первый
    insert into quiz_private.player_codes (player_id, code_hash)
    values (p_player_id, extensions.crypt(p_code, extensions.gen_salt('bf', 8)))
    on conflict (player_id) do nothing;

    if found then
        return jsonb_build_object(
            'ok', true,
            'new_code', true,
            'token', quiz_private.new_token(p_player_id)
        );
    end if;

    -- for update: проверки одного профиля идут по очереди
    select * into v_row
    from quiz_private.player_codes
    where player_id = p_player_id
    for update;

    if v_row.locked_until is not null and v_row.locked_until > now() then
        return jsonb_build_object('ok', false, 'error', 'locked',
            'minutes', ceil(extract(epoch from v_row.locked_until - now()) / 60));
    end if;

    if extensions.crypt(p_code, v_row.code_hash) = v_row.code_hash then
        update quiz_private.player_codes
        set failed_attempts = 0, locked_until = null
        where player_id = p_player_id;

        return jsonb_build_object(
            'ok', true,
            'new_code', false,
            'token', quiz_private.new_token(p_player_id)
        );
    end if;

    -- Неверный код: считаем ошибки. 5 подряд — пауза 15 минут
    if v_row.failed_attempts + 1 >= 5 then
        update quiz_private.player_codes
        set failed_attempts = 0, locked_until = now() + interval '15 minutes'
        where player_id = p_player_id;

        return jsonb_build_object('ok', false, 'error', 'locked', 'minutes', 15);
    end if;

    update quiz_private.player_codes
    set failed_attempts = v_row.failed_attempts + 1
    where player_id = p_player_id;

    return jsonb_build_object('ok', false, 'error', 'wrong_code',
        'left', 5 - (v_row.failed_attempts + 1));
end;
$$;

-- Сохранить результат игры. Записывается только в профиль, которому выдан этот ключ.
create or replace function public.quiz_add_result(
    p_token text,
    p_category text,
    p_correct int,
    p_wrong int,
    p_total int,
    p_mistakes jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_player_id uuid;
begin
    select player_id into v_player_id
    from quiz_private.player_tokens
    where token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex');

    if v_player_id is null then
        return jsonb_build_object('ok', false, 'error', 'bad_token');
    end if;

    -- Проверки чисел и категории делает сама таблица
    insert into public.quiz_results (player_id, category, correct, wrong, total, mistakes)
    values (v_player_id, p_category, p_correct, p_wrong, p_total, coalesce(p_mistakes, '[]'::jsonb));

    return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.quiz_create_player(text, text) from public;
revoke all on function public.quiz_claim_player(uuid, text) from public;
revoke all on function public.quiz_add_result(text, text, int, int, int, jsonb) from public;

grant execute on function public.quiz_create_player(text, text) to anon, authenticated;
grant execute on function public.quiz_claim_player(uuid, text) to anon, authenticated;
grant execute on function public.quiz_add_result(text, text, int, int, int, jsonb) to anon, authenticated;

-- ---------- Прямую запись с сайта закрываем ----------
-- Теперь добавлять профили и результаты можно только через функции выше.

revoke insert, update, delete on public.quiz_players, public.quiz_results from anon, authenticated;

drop policy if exists "quiz_players_add" on public.quiz_players;
drop policy if exists "quiz_results_add" on public.quiz_results;
