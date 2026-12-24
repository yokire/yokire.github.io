-- КВИЗ: ТУРНИР ПО СЕТИ
-- Что тут: ники игроков, комнаты турниров, вопросы, игроки и их ответы.
-- Таблицы лежат в отдельной схеме quiz_t, сайт их напрямую не видит.
-- Сайт работает только через функции quiz_* ниже, и только после входа
-- в аккаунт. Правильные ответы знает база, а не браузер игрока: она сама
-- считает очки и следит за временем.
-- Время одного турнира: 4 секунды отсчёт, потом на каждый вопрос
-- secs секунд (обычно 15) и 5 секунд показа правильного ответа.

create schema if not exists quiz_t;
revoke all on schema quiz_t from public, anon, authenticated;

create table if not exists quiz_t.nicks (
    user_id uuid primary key references auth.users (id) on delete cascade,
    nick text not null check (char_length(nick) between 2 and 20),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);
create unique index if not exists nicks_lower on quiz_t.nicks (lower(nick));

create table if not exists quiz_t.rooms (
    id uuid primary key default gen_random_uuid(),
    code text not null unique,
    host uuid not null references auth.users (id) on delete cascade,
    topic text not null,
    title text not null,
    n int not null,
    secs int not null default 15 check (secs between 5 and 60),
    status text not null default 'lobby' check (status in ('lobby', 'playing', 'finished', 'closed')),
    started_at timestamptz,
    created_at timestamptz not null default now()
);

create table if not exists quiz_t.questions (
    room_id uuid not null references quiz_t.rooms (id) on delete cascade,
    idx int not null,
    q text not null,
    options jsonb not null,
    right_idx int not null,
    primary key (room_id, idx)
);

create table if not exists quiz_t.players (
    room_id uuid not null references quiz_t.rooms (id) on delete cascade,
    user_id uuid not null references auth.users (id) on delete cascade,
    joined_at timestamptz not null default now(),
    score int not null default 0,
    correct int not null default 0,
    primary key (room_id, user_id)
);

create table if not exists quiz_t.answers (
    room_id uuid not null references quiz_t.rooms (id) on delete cascade,
    user_id uuid not null references auth.users (id) on delete cascade,
    idx int not null,
    choice int not null,
    is_right boolean not null,
    points int not null,
    at timestamptz not null default now(),
    primary key (room_id, user_id, idx)
);

alter table quiz_t.nicks enable row level security;
alter table quiz_t.rooms enable row level security;
alter table quiz_t.questions enable row level security;
alter table quiz_t.players enable row level security;
alter table quiz_t.answers enable row level security;

-- Где сейчас турнир: отсчёт, вопрос, показ ответа или конец
create or replace function quiz_t.phase(r quiz_t.rooms)
returns table (phase text, idx int, left_ms int)
language plpgsql stable set search_path = ''
as $$
declare
    gap constant numeric := 5;
    countdown constant numeric := 4;
    e numeric;
    k int;
    w numeric;
begin
    if r.status = 'lobby' or r.status = 'closed' then
        return query select r.status, 0, 0;
        return;
    end if;
    e := extract(epoch from (now() - r.started_at)) - countdown;
    if e < 0 then
        return query select 'countdown'::text, 0, (ceil(-e * 1000))::int;
        return;
    end if;
    k := floor(e / (r.secs + gap));
    if k >= r.n then
        return query select 'finished'::text, r.n, 0;
        return;
    end if;
    w := e - k * (r.secs + gap);
    if w < r.secs then
        return query select 'question'::text, k, (ceil((r.secs - w) * 1000))::int;
    else
        return query select 'reveal'::text, k, (ceil((r.secs + gap - w) * 1000))::int;
    end if;
end;
$$;

-- Мой ник
create or replace function public.quiz_me()
returns jsonb
language sql stable security definer set search_path = ''
as $$
    select jsonb_build_object('nick', (select nick from quiz_t.nicks where user_id = auth.uid()));
$$;

-- Придумать или поменять ник
create or replace function public.quiz_set_nick(p_nick text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
    uid uuid := auth.uid();
    v text := regexp_replace(btrim(coalesce(p_nick, '')), '\s+', ' ', 'g');
begin
    if uid is null then
        return jsonb_build_object('error', 'login');
    end if;
    if char_length(v) < 2 or char_length(v) > 20 then
        return jsonb_build_object('error', 'length');
    end if;
    if v !~ '^[A-Za-zА-Яа-яЁёӘәҒғҚқҢңӨөҰұҮүҺһІі0-9_ .-]+$' then
        return jsonb_build_object('error', 'chars');
    end if;
    if exists (select 1 from quiz_t.nicks where lower(nick) = lower(v) and user_id <> uid) then
        return jsonb_build_object('error', 'taken');
    end if;
    insert into quiz_t.nicks (user_id, nick) values (uid, v)
    on conflict (user_id) do update set nick = excluded.nick, updated_at = now();
    return jsonb_build_object('nick', v);
end;
$$;

-- Создать турнир. Вопросы присылает сайт из своих тестов:
-- [{ "q": "...", "options": ["..", ".."], "right": 0 }, ...]
create or replace function public.quiz_create(p_topic text, p_title text, p_secs int, p_questions jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
    uid uuid := auth.uid();
    rid uuid;
    c text;
    item jsonb;
    i int := 0;
    letters constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
begin
    if uid is null then
        return jsonb_build_object('error', 'login');
    end if;
    if not exists (select 1 from quiz_t.nicks where user_id = uid) then
        return jsonb_build_object('error', 'nick');
    end if;
    if (select count(*) from quiz_t.rooms where host = uid and created_at > now() - interval '1 day') >= 30 then
        return jsonb_build_object('error', 'limit');
    end if;
    if jsonb_typeof(p_questions) is distinct from 'array' or jsonb_array_length(p_questions) < 3 or jsonb_array_length(p_questions) > 30 then
        return jsonb_build_object('error', 'questions');
    end if;
    if p_secs is null or p_secs not between 5 and 60 then
        p_secs := 15;
    end if;
    for item in select value from jsonb_array_elements(p_questions) loop
        if jsonb_typeof(item -> 'q') is distinct from 'string' or char_length(item ->> 'q') not between 1 and 600
            or jsonb_typeof(item -> 'options') is distinct from 'array'
            or jsonb_array_length(item -> 'options') not between 2 and 8
            or exists (select 1 from jsonb_array_elements(item -> 'options') o
                       where jsonb_typeof(o) <> 'string' or char_length(o #>> '{}') not between 1 and 300)
            or jsonb_typeof(item -> 'right') is distinct from 'number'
            or (item ->> 'right')::numeric <> floor((item ->> 'right')::numeric)
            or (item ->> 'right')::numeric not between 0 and jsonb_array_length(item -> 'options') - 1 then
            return jsonb_build_object('error', 'questions');
        end if;
    end loop;

    -- Старые комнаты этого игрока, которые так и не начались, закрываются
    update quiz_t.rooms set status = 'closed' where host = uid and status = 'lobby';

    loop
        c := '';
        for i in 1..5 loop
            c := c || substr(letters, 1 + floor(random() * length(letters))::int, 1);
        end loop;
        exit when not exists (select 1 from quiz_t.rooms where code = c);
    end loop;

    insert into quiz_t.rooms (code, host, topic, title, n, secs)
    values (c, uid, left(coalesce(p_topic, ''), 40), left(coalesce(nullif(btrim(p_title), ''), 'Турнир'), 60),
            jsonb_array_length(p_questions), p_secs)
    returning id into rid;

    i := 0;
    for item in select value from jsonb_array_elements(p_questions) loop
        insert into quiz_t.questions (room_id, idx, q, options, right_idx)
        values (rid, i, item ->> 'q', item -> 'options', (item ->> 'right')::int);
        i := i + 1;
    end loop;

    insert into quiz_t.players (room_id, user_id) values (rid, uid);
    return jsonb_build_object('code', c);
end;
$$;

-- Войти в турнир по коду
create or replace function public.quiz_join(p_code text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
    uid uuid := auth.uid();
    r quiz_t.rooms;
begin
    if uid is null then
        return jsonb_build_object('error', 'login');
    end if;
    if not exists (select 1 from quiz_t.nicks where user_id = uid) then
        return jsonb_build_object('error', 'nick');
    end if;
    select * into r from quiz_t.rooms where code = upper(btrim(coalesce(p_code, '')));
    if not found or r.status = 'closed' then
        return jsonb_build_object('error', 'notfound');
    end if;
    if exists (select 1 from quiz_t.players where room_id = r.id and user_id = uid) then
        return jsonb_build_object('code', r.code);
    end if;
    if r.status <> 'lobby' then
        return jsonb_build_object('error', 'started');
    end if;
    if (select count(*) from quiz_t.players where room_id = r.id) >= 16 then
        return jsonb_build_object('error', 'full');
    end if;
    insert into quiz_t.players (room_id, user_id) values (r.id, uid);
    return jsonb_build_object('code', r.code);
end;
$$;

-- Выйти из турнира, пока он не начался. Если выходит хозяин, турнир закрывается
create or replace function public.quiz_leave(p_code text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
    uid uuid := auth.uid();
    r quiz_t.rooms;
begin
    select * into r from quiz_t.rooms where code = upper(btrim(coalesce(p_code, '')));
    if not found or uid is null then
        return jsonb_build_object('ok', true);
    end if;
    if r.status = 'lobby' then
        if r.host = uid then
            update quiz_t.rooms set status = 'closed' where id = r.id;
        else
            delete from quiz_t.players where room_id = r.id and user_id = uid;
        end if;
    end if;
    return jsonb_build_object('ok', true);
end;
$$;

-- Хозяин начинает турнир
create or replace function public.quiz_start(p_code text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
    uid uuid := auth.uid();
    r quiz_t.rooms;
begin
    select * into r from quiz_t.rooms where code = upper(btrim(coalesce(p_code, '')));
    if not found or r.status = 'closed' then
        return jsonb_build_object('error', 'notfound');
    end if;
    if r.host is distinct from uid then
        return jsonb_build_object('error', 'host');
    end if;
    if r.status <> 'lobby' then
        return jsonb_build_object('ok', true);
    end if;
    update quiz_t.rooms set status = 'playing', started_at = now() where id = r.id;
    return jsonb_build_object('ok', true);
end;
$$;

-- Ответ на вопрос. Очки: 500 за верный ответ и до 500 за скорость
create or replace function public.quiz_answer(p_code text, p_idx int, p_choice int)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
    uid uuid := auth.uid();
    r quiz_t.rooms;
    ph record;
    qq quiz_t.questions;
    pts int := 0;
    ok boolean;
begin
    select * into r from quiz_t.rooms where code = upper(btrim(coalesce(p_code, '')));
    if not found or uid is null then
        return jsonb_build_object('error', 'notfound');
    end if;
    if not exists (select 1 from quiz_t.players where room_id = r.id and user_id = uid) then
        return jsonb_build_object('error', 'notplayer');
    end if;
    select * into ph from quiz_t.phase(r);
    if ph.phase <> 'question' or ph.idx is distinct from p_idx then
        return jsonb_build_object('error', 'late');
    end if;
    select * into qq from quiz_t.questions where room_id = r.id and idx = p_idx;
    if p_choice is null or p_choice < 0 or p_choice >= jsonb_array_length(qq.options) then
        return jsonb_build_object('error', 'choice');
    end if;
    ok := p_choice = qq.right_idx;
    if ok then
        pts := 500 + round(500.0 * ph.left_ms / (r.secs * 1000));
    end if;
    begin
        insert into quiz_t.answers (room_id, user_id, idx, choice, is_right, points)
        values (r.id, uid, p_idx, p_choice, ok, pts);
    exception when unique_violation then
        return jsonb_build_object('error', 'again');
    end;
    update quiz_t.players set score = score + pts, correct = correct + (case when ok then 1 else 0 end)
    where room_id = r.id and user_id = uid;
    -- Правильный ответ браузер узнаёт только после конца вопроса
    return jsonb_build_object('ok', true);
end;
$$;

-- Всё, что видит игрок: кто в турнире, какой вопрос, очки
create or replace function public.quiz_state(p_code text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
    uid uuid := auth.uid();
    r quiz_t.rooms;
    ph record;
    qq quiz_t.questions;
    mine quiz_t.answers;
    res jsonb;
begin
    if uid is null then
        return jsonb_build_object('error', 'login');
    end if;
    select * into r from quiz_t.rooms where code = upper(btrim(coalesce(p_code, '')));
    if not found then
        return jsonb_build_object('error', 'notfound');
    end if;
    if not exists (select 1 from quiz_t.players where room_id = r.id and user_id = uid) then
        return jsonb_build_object('error', 'notplayer', 'status', r.status);
    end if;
    select * into ph from quiz_t.phase(r);
    if ph.phase = 'finished' and r.status = 'playing' then
        update quiz_t.rooms set status = 'finished' where id = r.id;
        r.status := 'finished';
    end if;

    res := jsonb_build_object(
        'now', (extract(epoch from now()) * 1000)::bigint,
        'code', r.code,
        'title', r.title,
        'topic', r.topic,
        'n', r.n,
        'secs', r.secs,
        'host', r.host = uid,
        'status', r.status,
        'phase', ph.phase,
        'idx', ph.idx,
        'left', ph.left_ms,
        'players', coalesce((
            select jsonb_agg(jsonb_build_object(
                'nick', coalesce(nk.nick, 'Игрок'),
                'me', p.user_id = uid,
                'host', p.user_id = r.host,
                'score', p.score,
                'correct', p.correct,
                'answered', exists (select 1 from quiz_t.answers a
                                    where a.room_id = r.id and a.user_id = p.user_id and a.idx = ph.idx),
                'last', (select jsonb_build_object('right', a.is_right, 'points', a.points)
                         from quiz_t.answers a
                         where ph.phase = 'reveal' and a.room_id = r.id and a.user_id = p.user_id and a.idx = ph.idx)
            ) order by p.score desc, p.joined_at)
            from quiz_t.players p left join quiz_t.nicks nk on nk.user_id = p.user_id
            where p.room_id = r.id
        ), '[]'::jsonb)
    );

    if ph.phase in ('question', 'reveal') then
        select * into qq from quiz_t.questions where room_id = r.id and idx = ph.idx;
        select * into mine from quiz_t.answers where room_id = r.id and user_id = uid and idx = ph.idx;
        res := res || jsonb_build_object(
            'question', jsonb_build_object('q', qq.q, 'options', qq.options),
            'my', case when mine.room_id is null then null
                       else jsonb_build_object('choice', mine.choice, 'right', case when ph.phase = 'reveal' then mine.is_right end,
                                               'points', case when ph.phase = 'reveal' then mine.points end) end,
            'right', case when ph.phase = 'reveal' then qq.right_idx end
        );
    end if;
    return res;
end;
$$;

-- Лучшие игроки: победы в турнирах, где было хотя бы двое
create or replace function public.quiz_leaders()
returns jsonb
language sql stable security definer set search_path = ''
as $$
    with done as (
        select r.id from quiz_t.rooms r
        where r.status in ('finished', 'playing')
          and r.started_at + make_interval(secs => 4 + r.n * (r.secs + 5)) < now()
          and (select count(*) from quiz_t.players p where p.room_id = r.id) >= 2
    ),
    best as (
        select p.room_id, max(p.score) top from quiz_t.players p join done d on d.id = p.room_id group by p.room_id
    ),
    per as (
        select p.user_id,
               count(*) games,
               count(*) filter (where p.score = b.top and b.top > 0) wins,
               sum(p.score) points
        from quiz_t.players p join best b on b.room_id = p.room_id
        group by p.user_id
    )
    select coalesce(jsonb_agg(jsonb_build_object('nick', n.nick, 'games', per.games, 'wins', per.wins, 'points', per.points, 'me', per.user_id = auth.uid())
                     order by per.wins desc, per.points desc), '[]'::jsonb)
    from (select * from per order by wins desc, points desc limit 10) per
    join quiz_t.nicks n on n.user_id = per.user_id;
$$;

-- Мои турниры, которые ещё не закончились: можно вернуться
create or replace function public.quiz_my_rooms()
returns jsonb
language sql stable security definer set search_path = ''
as $$
    select coalesce(jsonb_agg(jsonb_build_object('code', r.code, 'title', r.title, 'status', r.status,
                                                 'players', (select count(*) from quiz_t.players x where x.room_id = r.id))
                              order by r.created_at desc), '[]'::jsonb)
    from quiz_t.rooms r join quiz_t.players p on p.room_id = r.id and p.user_id = auth.uid()
    where (r.status = 'lobby' and r.created_at > now() - interval '1 day')
       or (r.status = 'playing' and r.started_at + make_interval(secs => 4 + r.n * (r.secs + 5)) > now());
$$;

revoke all on function quiz_t.phase(quiz_t.rooms) from public, anon, authenticated;
revoke all on function public.quiz_me() from public, anon;
revoke all on function public.quiz_set_nick(text) from public, anon;
revoke all on function public.quiz_create(text, text, int, jsonb) from public, anon;
revoke all on function public.quiz_join(text) from public, anon;
revoke all on function public.quiz_leave(text) from public, anon;
revoke all on function public.quiz_start(text) from public, anon;
revoke all on function public.quiz_answer(text, int, int) from public, anon;
revoke all on function public.quiz_state(text) from public, anon;
revoke all on function public.quiz_leaders() from public, anon;
revoke all on function public.quiz_my_rooms() from public, anon;
grant execute on function public.quiz_me() to authenticated;
grant execute on function public.quiz_set_nick(text) to authenticated;
grant execute on function public.quiz_create(text, text, int, jsonb) to authenticated;
grant execute on function public.quiz_join(text) to authenticated;
grant execute on function public.quiz_leave(text) to authenticated;
grant execute on function public.quiz_start(text) to authenticated;
grant execute on function public.quiz_answer(text, int, int) to authenticated;
grant execute on function public.quiz_state(text) to authenticated;
grant execute on function public.quiz_leaders() to authenticated;
grant execute on function public.quiz_my_rooms() to authenticated;
