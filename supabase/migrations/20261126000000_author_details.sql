-- Author detail fields shown on /autores/[slug]:
--   birthplace — place of birth (city/country, free text)
--   deathdate  — date of death, NULL while the author is alive
--
-- Applied to the remote project with `supabase db push` and to the local
-- PostgreSQL cluster by scripts/db-reset.mjs.

alter table public.authors
  add column if not exists birthplace text,
  add column if not exists deathdate date;

comment on column public.authors.birthplace is
  'Lugar de nacimiento (ciudad, país). NULL si la fuente no lo recoge.';
comment on column public.authors.deathdate is
  'Fecha de fallecimiento. NULL si el autor vive o la fuente no lo recoge.';
