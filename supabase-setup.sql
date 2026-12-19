-- Настройка общей базы для квиза.
-- Запускается один раз: Supabase → SQL Editor → вставить этот текст → Run.
--
-- Что здесь происходит:
-- 1. Создаются две таблицы: игроки и результаты игр.
-- 2. Включается защита (Row Level Security): с сайта можно только
--    читать и добавлять. Менять и удалять записи с сайта нельзя.
-- 3. Ставятся ограничения: длина имени, числа в разумных пределах.

-- Игроки
create table if not exists public.quiz_players (
    id uuid primary key default gen_random_uuid(),
    name text not null
        check (char_length(name) between 1 and 30 and name = btrim(name)),
    created_at timestamptz not null default now()
);

-- Имена не повторяются, даже если отличаются только большими буквами
create unique index if not exists quiz_players_name_unique
    on public.quiz_players (lower(name));

-- Результаты игр
create table if not exists public.quiz_results (
    id uuid primary key default gen_random_uuid(),
    player_id uuid not null references public.quiz_players (id) on delete cascade,
    category text not null check (category ~ '^[a-z_]{1,30}$'),
    correct int not null check (correct between 0 and 100),
    wrong int not null check (wrong between 0 and 100),
    total int not null check (total between 1 and 100 and correct + wrong = total),
    mistakes jsonb not null default '[]'::jsonb
        check (jsonb_typeof(mistakes) = 'array' and length(mistakes::text) <= 20000),
    created_at timestamptz not null default now()
);

create index if not exists quiz_results_player_idx
    on public.quiz_results (player_id);

-- Включаем защиту строк
alter table public.quiz_players enable row level security;
alter table public.quiz_results enable row level security;

-- Сайту разрешаем только читать все столбцы и добавлять нужные.
-- id и дату создания ставит сама база, подделать их с сайта нельзя.
revoke all on public.quiz_players, public.quiz_results from anon, authenticated;

grant select on public.quiz_players, public.quiz_results to anon, authenticated;
grant insert (name) on public.quiz_players to anon, authenticated;
grant insert (player_id, category, correct, wrong, total, mistakes)
    on public.quiz_results to anon, authenticated;

-- Правила: читать могут все, добавлять могут все
drop policy if exists "quiz_players_read" on public.quiz_players;
drop policy if exists "quiz_players_add" on public.quiz_players;
drop policy if exists "quiz_results_read" on public.quiz_results;
drop policy if exists "quiz_results_add" on public.quiz_results;

create policy "quiz_players_read" on public.quiz_players
    for select to anon, authenticated using (true);

create policy "quiz_players_add" on public.quiz_players
    for insert to anon, authenticated with check (true);

create policy "quiz_results_read" on public.quiz_results
    for select to anon, authenticated using (true);

create policy "quiz_results_add" on public.quiz_results
    for insert to anon, authenticated with check (true);
