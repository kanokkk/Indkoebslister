alter table public.grocery_items
  add column if not exists is_checked boolean not null default false;
