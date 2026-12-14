-- Принцип «виконано або ні»: результат «Частково» більше не ставиться. Для недоробленого — «Не виконано» з поясненням або «Перенесено».
-- Старі записи з 'part' (якщо є) не чіпаємо й не ламаємо: заборонено лише НОВЕ встановлення.
create or replace function public.dv_no_partial() returns trigger language plpgsql set search_path = public as $$
begin
  if new.result = 'part' and (tg_op = 'INSERT' or old.result is distinct from 'part') then
    raise exception 'Результат «Частково» більше не використовується: оберіть «Не виконано» (з поясненням) або «Перенесено»';
  end if;
  return new;
end $$;
revoke execute on function public.dv_no_partial() from public, anon, authenticated;
drop trigger if exists dv_report_tasks_no_partial on public.dv_report_tasks;
create trigger dv_report_tasks_no_partial before insert or update on public.dv_report_tasks for each row execute function public.dv_no_partial();
