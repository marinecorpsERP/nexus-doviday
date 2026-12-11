-- Закріплення безпеки: службові функції тригерів не викликаються напряму, фіксований search_path.
alter function public.dv_touch() set search_path = public;
alter function public.dv_guard_head() set search_path = public;
alter function public.dv_today() set search_path = public;
revoke execute on function public.dv_task_check(), public.dv_touch(), public.dv_guard_head() from public, anon, authenticated;
