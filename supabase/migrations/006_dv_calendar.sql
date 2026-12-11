-- Етап 5: зв'язок задач «Доповідей» зі спільним календарем ERP (подію створює міст DovidayCalendar в Apps Script).
alter table public.dv_tasks add column if not exists calendar_event_id text;
create index if not exists dv_tasks_cal_idx on public.dv_tasks(calendar_event_id) where calendar_event_id is not null;
-- Налаштування підрозділу (dv_settings): calendar_sync '1'|'0' (типово 1), calendar_time 'HH:MM' або порожньо (на весь день), calendar_minutes (типово 30).
