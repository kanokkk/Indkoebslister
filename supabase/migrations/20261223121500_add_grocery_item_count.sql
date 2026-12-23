alter table public.grocery_items
  add column if not exists item_count integer not null default 1;

alter table public.grocery_items
  drop constraint if exists grocery_items_item_count_check;

alter table public.grocery_items
  add constraint grocery_items_item_count_check check (item_count >= 1);
