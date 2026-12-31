-- ============================================================
-- 一本手账 · Supabase 数据库设置（和一卷磁带用同一个 Supabase 项目）
-- 用法：Supabase 后台 → SQL Editor → New query → 粘贴全部内容 → Run
-- 可以重复运行，不会删掉已有数据。不会碰一卷磁带的 records 表。
-- 以后不想要手账了：最下面有整个删掉的写法。
-- ============================================================

-- 1. 数据表：写法和 records 一样，每条一行，内容是 JSON ----------
-- store 是种类：sessions 计时。以后的目标、习惯也放这里，不用再改表
create table if not exists public.plan_records (
  user_id    uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  store      text        not null,
  id         text        not null,
  data       jsonb       not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, store, id)
);
-- 同一时间最多只有一个正在进行的计时（手机和电脑同时点也不会出现两个）
create unique index if not exists plan_one_running on public.plan_records (user_id)
  where store = 'sessions' and data->>'end' is null;

alter table public.plan_records enable row level security;
drop policy if exists "plan_own" on public.plan_records;
create policy "plan_own" on public.plan_records for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke all on public.plan_records from anon;
grant select, insert, update, delete on public.plan_records to authenticated;
grant select on public.plan_records to service_role;   -- 给自动备份用，只读

-- 2. 快捷指令的口令 -------------------------------------------
-- 只存加密后的样子（哈希），原文只在生成时显示一次。谁都不能直接读这张表
create table if not exists public.plan_tokens (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  hash       text not null unique,
  created_at timestamptz not null default now()
);
alter table public.plan_tokens enable row level security;
revoke all on public.plan_tokens from anon, authenticated;

-- 生成新口令（要登录）。旧口令马上失效
create or replace function public.plan_new_token() returns text
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  t  text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  if me is null then raise exception '请先登录'; end if;
  insert into public.plan_tokens (user_id, hash) values (me, encode(sha256(convert_to(t, 'UTF8')), 'hex'))
  on conflict (user_id) do update set hash = excluded.hash, created_at = now();
  return t;
end $$;
revoke all on function public.plan_new_token() from public, anon;
grant execute on function public.plan_new_token() to authenticated;

-- 3. 快捷指令调用的开关 ---------------------------------------
-- 拿着口令只能做这四件事，读不到日记，也读不到以前的计时：
--   status 现在有没有在计时 / start 开始 / stop 停止 / skip 忍住了，没刷
create or replace function public.plan_timer(p_token text, p_action text, p_task text default '') returns json
language plpgsql security definer set search_path = '' as $$
declare
  me   uuid;
  cur  public.plan_records;
  ts   text := to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
  rid  text := replace(gen_random_uuid()::text, '-', '');
  task text := left(btrim(coalesce(p_task, '')), 200);
  mins int;
  msg  text;
begin
  select user_id into me from public.plan_tokens
    where hash = encode(sha256(convert_to(btrim(coalesce(p_token, '')), 'UTF8')), 'hex');
  if me is null then return json_build_object('state', 'error', 'message', '口令不对，请在网页上重新生成'); end if;

  select * into cur from public.plan_records
    where user_id = me and store = 'sessions' and data->>'end' is null for update;

  if p_action = 'status' then
    return json_build_object('state', case when cur.id is null then 'idle' else 'running' end, 'message', '');

  elsif p_action = 'stop' then
    if cur.id is null then return json_build_object('state', 'idle', 'message', '现在没有在计时'); end if;
    update public.plan_records set data = data || jsonb_build_object('end', ts, 'updatedAt', ts), updated_at = now()
      where user_id = me and store = 'sessions' and id = cur.id;
    mins := greatest(0, round(extract(epoch from now() - (cur.data->>'start')::timestamptz) / 60))::int;
    msg := '刷了 ' || case when mins < 1 then '不到 1 分钟' when mins < 60 then mins || ' 分钟'
      else (mins / 60) || ' 小时 ' || (mins % 60) || ' 分钟' end;
    if coalesce(cur.data->>'task', '') <> '' then msg := msg || '。去做：' || (cur.data->>'task'); end if;
    return json_build_object('state', 'idle', 'message', msg);

  elsif p_action = 'start' then
    if cur.id is null then
      insert into public.plan_records (user_id, store, id, data) values (me, 'sessions', rid, jsonb_build_object(
        'id', rid, 'kind', 'scroll', 'task', task, 'start', ts, 'end', null, 'createdAt', ts, 'updatedAt', ts))
      on conflict do nothing;
    end if;
    return json_build_object('state', 'running', 'message', '开始计时了，放下手机时再点一下');

  elsif p_action = 'skip' then
    insert into public.plan_records (user_id, store, id, data) values (me, 'sessions', rid, jsonb_build_object(
      'id', rid, 'kind', 'skip', 'task', task, 'start', ts, 'end', ts, 'createdAt', ts, 'updatedAt', ts));
    return json_build_object('state', case when cur.id is null then 'idle' else 'running' end,
      'message', '忍住了一次' || case when task <> '' then '！去做：' || task else '！' end);
  end if;
  return json_build_object('state', 'error', 'message', '不认识的动作：' || coalesce(p_action, ''));
end $$;
revoke all on function public.plan_timer(text, text, text) from public;
grant execute on function public.plan_timer(text, text, text) to anon, authenticated;

-- 让接口马上认识新的表和函数
notify pgrst, 'reload schema';

-- ------------------------------------------------------------
-- 整个删掉手账（数据也会一起删掉，日记不受影响）：去掉每行开头的 -- 再运行
-- drop function if exists public.plan_timer(text, text, text), public.plan_new_token();
-- drop table if exists public.plan_records, public.plan_tokens;
