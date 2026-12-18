alter table public.pay_apps add column if not exists paid_amount numeric not null default 0, add column if not exists paid_date text not null default '';
