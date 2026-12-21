-- Tab names are unique (case and surrounding spaces ignored).
-- Existing duplicates are merged first: their projects move into the oldest tab of that name,
-- then the emptied copies are removed. No project, task or log is lost.

with ranked as (
  select id,
         first_value(id) over (partition by lower(trim(name)) order by created_at, id) as keep_id
  from public.tabs
)
update public.projects p
set tab_id = r.keep_id
from ranked r
where p.tab_id = r.id and r.id <> r.keep_id;

with ranked as (
  select id,
         first_value(id) over (partition by lower(trim(name)) order by created_at, id) as keep_id
  from public.tabs
)
delete from public.tabs t
using ranked r
where t.id = r.id and r.id <> r.keep_id;

create unique index tabs_name_unique on public.tabs (lower(trim(name)));
