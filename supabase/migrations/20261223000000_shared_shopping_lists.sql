create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  created_at timestamptz not null default now()
);

create table if not exists public.shopping_lists (
  id uuid primary key default gen_random_uuid(),
  name text not null default 'Indkøbsliste',
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.list_members (
  list_id uuid not null,
  user_id uuid not null,
  role text not null check (role in ('admin', 'member')),
  added_at timestamptz not null default now(),
  primary key (list_id, user_id),
  constraint list_members_list_id_fkey foreign key (list_id) references public.shopping_lists(id) on delete cascade,
  constraint list_members_user_id_fkey foreign key (user_id) references public.profiles(id) on delete cascade
);

create table if not exists public.grocery_items (
  id uuid primary key default gen_random_uuid(),
  list_id uuid not null references public.shopping_lists(id) on delete cascade,
  name text not null,
  qty text not null default '',
  store text not null default '',
  category text not null default 'Øvrige varer',
  created_at timestamptz not null default now()
);

create index if not exists list_members_user_id_idx on public.list_members(user_id);
create index if not exists grocery_items_list_id_idx on public.grocery_items(list_id);
create unique index if not exists profiles_email_lower_idx
  on public.profiles (lower(email))
  where email is not null;

create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_list_id uuid;
begin
  insert into public.profiles (id, email)
  values (new.id, lower(new.email))
  on conflict (id) do update set email = excluded.email;

  insert into public.shopping_lists (name, created_by)
  values ('Indkøbsliste', new.id)
  returning id into new_list_id;

  insert into public.list_members (list_id, user_id, role)
  values (new_list_id, new.id, 'admin');

  return new;
end;
$$;

drop trigger if exists on_auth_user_created_shopping_list on auth.users;
create trigger on_auth_user_created_shopping_list
after insert on auth.users
for each row execute function public.handle_new_auth_user();

insert into public.profiles (id, email)
select id, lower(email)
from auth.users
on conflict (id) do update set email = excluded.email;

with new_lists as (
  insert into public.shopping_lists (name, created_by)
  select 'Indkøbsliste', users.id
  from auth.users as users
  where not exists (
    select 1 from public.shopping_lists as lists where lists.created_by = users.id
  )
  returning id, created_by
)
insert into public.list_members (list_id, user_id, role)
select id, created_by, 'admin'
from new_lists
on conflict (list_id, user_id) do nothing;

create or replace function public.is_list_member(target_list_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.list_members
    where list_id = target_list_id and user_id = auth.uid()
  );
$$;

create or replace function public.is_list_admin(target_list_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.list_members
    where list_id = target_list_id and user_id = auth.uid() and role = 'admin'
  );
$$;

create or replace function public.can_view_profile(target_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select target_user_id = auth.uid() or exists (
    select 1
    from public.list_members mine
    join public.list_members theirs on theirs.list_id = mine.list_id
    where mine.user_id = auth.uid() and theirs.user_id = target_user_id
  );
$$;

revoke all on function public.is_list_member(uuid) from public;
revoke all on function public.is_list_admin(uuid) from public;
revoke all on function public.can_view_profile(uuid) from public;
grant execute on function public.is_list_member(uuid) to authenticated;
grant execute on function public.is_list_admin(uuid) to authenticated;
grant execute on function public.can_view_profile(uuid) to authenticated;

alter table public.profiles enable row level security;
alter table public.shopping_lists enable row level security;
alter table public.list_members enable row level security;
alter table public.grocery_items enable row level security;

grant select on public.profiles, public.shopping_lists, public.list_members to authenticated;
grant update, delete on public.shopping_lists to authenticated;
grant select, insert, update, delete on public.grocery_items to authenticated;

drop policy if exists "Profiles are visible to listmates" on public.profiles;
create policy "Profiles are visible to listmates"
on public.profiles for select to authenticated
using (public.can_view_profile(id));

drop policy if exists "Members can view their lists" on public.shopping_lists;
create policy "Members can view their lists"
on public.shopping_lists for select to authenticated
using (public.is_list_member(id));

drop policy if exists "Admins can update their lists" on public.shopping_lists;
create policy "Admins can update their lists"
on public.shopping_lists for update to authenticated
using (public.is_list_admin(id))
with check (public.is_list_admin(id));

drop policy if exists "Admins can delete their lists" on public.shopping_lists;
create policy "Admins can delete their lists"
on public.shopping_lists for delete to authenticated
using (public.is_list_admin(id));

drop policy if exists "Members can view list membership" on public.list_members;
create policy "Members can view list membership"
on public.list_members for select to authenticated
using (public.is_list_member(list_id));

drop policy if exists "Members can view list items" on public.grocery_items;
create policy "Members can view list items"
on public.grocery_items for select to authenticated
using (public.is_list_member(list_id));

drop policy if exists "Members can add list items" on public.grocery_items;
create policy "Members can add list items"
on public.grocery_items for insert to authenticated
with check (public.is_list_member(list_id));

drop policy if exists "Members can update list items" on public.grocery_items;
create policy "Members can update list items"
on public.grocery_items for update to authenticated
using (public.is_list_member(list_id))
with check (public.is_list_member(list_id));

drop policy if exists "Members can remove list items" on public.grocery_items;
create policy "Members can remove list items"
on public.grocery_items for delete to authenticated
using (public.is_list_member(list_id));

-- Realtime is used to keep shared lists in sync between signed-in members.
do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'grocery_items'
  ) then
    alter publication supabase_realtime add table public.grocery_items;
  end if;
end;
$$;
