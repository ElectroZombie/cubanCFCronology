import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import {
  execSqlRaw,
  execSqlAsUser,
  execSqlReturningAsUser,
  queryRows,
  queryRowsAnon,
  queryRowsAsUser,
  runSqlFile,
} from '../../../scripts/db-local';

const ADMIN_USER_ID = '11111111-1111-1111-1111-111111111111';
const AUTHOR_USER_ID = '22222222-2222-2222-2222-222222222222';
const READER_USER_ID = '33333333-3333-3333-3333-333333333333';

beforeAll(() => {
  // Asegurar que el esquema esté aplicado
  runSqlFile('supabase/migrations/20261025000000_init.local.sql');
  runSqlFile('supabase/migrations/20261126000000_author_details.sql');
});

afterAll(() => {
  // Eliminar los datos de prueba (slugs terminados en -rls) para no contaminar
  // la base local: Supabase remoto no los verá, pero `astro dev` sí.
  execSqlRaw(`
    delete from public.author_works
    where author_id in (select id from public.authors where slug like '%-rls')
       or work_id in (select id from public.works where slug like '%-rls');
    delete from public.editorial_work
    where work_id in (select id from public.works where slug like '%-rls');
    delete from public.works where slug like '%-rls';
    delete from public.authors where slug like '%-rls';
  `);
});

describe('Local PostgreSQL — schema', () => {
  it('has all expected tables', () => {
    const tables = queryRows(`
      select tablename from pg_tables
      where schemaname = 'public'
      order by tablename;
    `);
    const tableNames = tables.map((r) => r.tablename);
    for (const t of [
      'roles',
      'users',
      'genres',
      'editorials',
      'authors',
      'works',
      'author_works',
      'editorial_work',
    ]) {
      expect(tableNames).toContain(t);
    }
  });

  it('has seed users (admin, author, reader)', () => {
    const users = queryRows(
      'select id, email from public.users order by email;',
    );
    const emails = users.map((u) => u.email);
    expect(emails).toContain('admin@cubancfcronology.cu');
    expect(emails).toContain('autor@cubancfcronology.cu');
    expect(emails).toContain('lector@cubancfcronology.cu');
  });

  it('has roles admin and author', () => {
    const roles = queryRows('select name from public.roles order by name;');
    const names = roles.map((r) => r.name);
    expect(names).toContain('admin');
    expect(names).toContain('author');
  });
});

describe('Local PostgreSQL — RLS: anonymous reads only published works', () => {
  let publishedWorkId: string;
  let draftWorkId: string;

  beforeAll(() => {
    // Insert test data as admin (using execSqlAsUser so RLS allows admin writes)
    const authorRows = execSqlReturningAsUser(
      ADMIN_USER_ID,
      `
      insert into public.authors (id, owner_user_id, fullname, pseudonyme, biography, slug)
      values (
        gen_random_uuid(),
        '${ADMIN_USER_ID}',
        'Test Author',
        null,
        'Biografía de prueba.',
        'test-author-rls'
      )
      on conflict (slug) do update set fullname = excluded.fullname
      returning id;
    `,
    );
    const adminAuthorId = authorRows[0].id;

    // Insert a published work
    const workRows = execSqlReturningAsUser(
      ADMIN_USER_ID,
      `
      insert into public.works (slug, type, title, genres, year, link, created_by, is_published)
      values (
        'obra-publicada-rls',
        'novel',
        'Obra Publicada',
        array[1],
        2000,
        'https://example.com/obra-publicada',
        '${ADMIN_USER_ID}',
        true
      )
      on conflict (slug) do update set title = excluded.title
      returning id;
    `,
    );
    publishedWorkId = String(workRows[0].id);

    // Link author to work
    execSqlAsUser(
      ADMIN_USER_ID,
      `
      insert into public.author_works (author_id, work_id)
      values ('${adminAuthorId}', '${publishedWorkId}')
      on conflict (author_id, work_id) do nothing;
    `,
    );

    // Insert a draft work
    const draftRows = execSqlReturningAsUser(
      ADMIN_USER_ID,
      `
      insert into public.works (slug, type, title, genres, year, link, created_by, is_published)
      values (
        'obra-borrador-rls',
        'novel',
        'Obra Borrador',
        array[1],
        2001,
        'https://example.com/obra-borrador',
        '${ADMIN_USER_ID}',
        false
      )
      on conflict (slug) do update set title = excluded.title
      returning id;
    `,
    );
    draftWorkId = String(draftRows[0].id);

    execSqlAsUser(
      ADMIN_USER_ID,
      `
      insert into public.author_works (author_id, work_id)
      values ('${adminAuthorId}', '${draftWorkId}')
      on conflict (author_id, work_id) do nothing;
    `,
    );
  });

  it('anon sees only published works (no user set)', () => {
    const works = queryRowsAnon(`
      select id, is_published from public.works order by id;
    `);
    const ids = works.map((w) => w.id);
    expect(ids).toContain(publishedWorkId);
    // Draft should NOT be visible to anon
    expect(ids).not.toContain(draftWorkId);
  });

  it('authenticated reader sees published works only', () => {
    const works = queryRowsAsUser(
      READER_USER_ID,
      `
      select id, is_published from public.works order by id;
    `,
    );
    const ids = works.map((w) => w.id);
    expect(ids).toContain(publishedWorkId);
    expect(ids).not.toContain(draftWorkId);
  });
});

describe('Local PostgreSQL — RLS: author CRUD own works', () => {
  let authorWorkId: string;
  let authorId: string;

  beforeAll(() => {
    // Admin creates an author owned by AUTHOR_USER_ID (idempotent)
    const authorRows = execSqlReturningAsUser(
      ADMIN_USER_ID,
      `
      insert into public.authors (id, owner_user_id, fullname, pseudonyme, biography, slug)
      values (
        gen_random_uuid(),
        '${AUTHOR_USER_ID}',
        'Author User',
        null,
        'Biografía del autor usuario.',
        'author-user-rls'
      )
      on conflict (slug) do update set fullname = excluded.fullname
      returning id;
    `,
    );
    authorId = String(authorRows[0].id);

    // Author inserts a draft work (is_published = false, created_by = self)
    const workRows = execSqlReturningAsUser(
      AUTHOR_USER_ID,
      `
      insert into public.works (slug, type, title, genres, year, link, created_by, is_published)
      values (
        'obra-del-autor-rls',
        'novel',
        'Obra del Autor',
        array[1],
        2005,
        'https://example.com/obra-del-autor',
        '${AUTHOR_USER_ID}',
        false
      )
      on conflict (slug) do update set title = excluded.title
      returning id;
    `,
    );
    authorWorkId = String(workRows[0].id);

    // Link author to work (idempotent)
    execSqlAsUser(
      AUTHOR_USER_ID,
      `
      insert into public.author_works (author_id, work_id)
      values ('${authorId}', '${authorWorkId}')
      on conflict (author_id, work_id) do nothing;
    `,
    );
  });

  it('author can read own work even if draft', () => {
    const works = queryRowsAsUser(
      AUTHOR_USER_ID,
      `
      select id from public.works where id = '${authorWorkId}';
    `,
    );
    expect(works.length).toBe(1);
  });

  it('author can update own work', () => {
    execSqlAsUser(
      AUTHOR_USER_ID,
      `
      update public.works set title = 'Obra del Autor (editada)'
      where id = '${authorWorkId}';
    `,
    );
    const works = queryRowsAsUser(
      AUTHOR_USER_ID,
      `
      select title from public.works where id = '${authorWorkId}';
    `,
    );
    expect(works[0].title).toBe('Obra del Autor (editada)');
  });

  it('author cannot update another author work', () => {
    // First create another author's work as admin
    const otherAuthorRows = execSqlReturningAsUser(
      ADMIN_USER_ID,
      `
      insert into public.authors (id, owner_user_id, fullname, biography, slug)
      values (
        gen_random_uuid(),
        '${ADMIN_USER_ID}',
        'Other Author',
        'Bio.',
        'other-author-rls'
      )
      on conflict (slug) do update set fullname = excluded.fullname
      returning id;
    `,
    );
    const otherAuthorId = otherAuthorRows[0].id;

    const otherWorkRows = execSqlReturningAsUser(
      ADMIN_USER_ID,
      `
      insert into public.works (slug, type, title, genres, year, link, created_by, is_published)
      values (
        'obra-de-otro-rls',
        'novel',
        'Obra de Otro',
        array[1],
        2010,
        'https://example.com/obra-de-otro',
        '${ADMIN_USER_ID}',
        false
      )
      on conflict (slug) do update set title = excluded.title
      returning id;
    `,
    );
    const otherWorkId = otherWorkRows[0].id;

    execSqlAsUser(
      ADMIN_USER_ID,
      `
      insert into public.author_works (author_id, work_id)
      values ('${otherAuthorId}', '${otherWorkId}')
      on conflict (author_id, work_id) do nothing;
    `,
    );

    // Now try to update as AUTHOR_USER_ID — RLS should block (0 rows updated)
    const result = execSqlAsUser(
      AUTHOR_USER_ID,
      `
      update public.works set title = 'Hackeado'
      where id = '${otherWorkId}';
    `,
    );
    expect(result).toContain('UPDATE 0');
  });

  it('admin can update any work', () => {
    execSqlAsUser(
      ADMIN_USER_ID,
      `
      update public.works set title = 'Obra Admin Editada'
      where slug = 'obra-de-otro-rls';
    `,
    );
    const works = queryRowsAsUser(
      ADMIN_USER_ID,
      `
      select title from public.works where slug = 'obra-de-otro-rls';
    `,
    );
    expect(works[0].title).toBe('Obra Admin Editada');
  });
});

describe('Local PostgreSQL — works queries', () => {
  it('getPublishedWorks returns only published', () => {
    const works = queryRows(`
      select id, is_published from public.works where is_published = true order by year, title;
    `);
    expect(works.length).toBeGreaterThan(0);
    for (const w of works) {
      expect(w.is_published).toBe(true);
    }
  });

  it('getAuthors returns all authors', () => {
    const authors = queryRows(`
      select id, slug, fullname from public.authors order by fullname;
    `);
    expect(authors.length).toBeGreaterThan(0);
  });
});

describe('Local PostgreSQL — seed data integrity', () => {
  it('seed authors have valid slugs', () => {
    const authors = queryRows(`
      select id, slug from public.authors where slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$';
    `);
    expect(authors).toHaveLength(0);
  });

  it('seed works have https links', () => {
    const works = queryRows(`
      select id, link from public.works where link is not null and link !~* '^https://';
    `);
    expect(works).toHaveLength(0);
  });

  it('all works have at least one genre', () => {
    const works = queryRows(`
      select id from public.works where array_length(genres, 1) < 1;
    `);
    expect(works).toHaveLength(0);
  });

  it('author_works references exist', () => {
    const orphanLinks = queryRows(`
      select aw.author_id, aw.work_id
      from public.author_works aw
      left join public.authors a on a.id = aw.author_id
      left join public.works w on w.id = aw.work_id
      where a.id is null or w.id is null;
    `);
    expect(orphanLinks).toHaveLength(0);
  });

  it('editorial_work references exist', () => {
    const orphanLinks = queryRows(`
      select ew.work_id, ew.editorial_id
      from public.editorial_work ew
      left join public.works w on w.id = ew.work_id
      left join public.editorials e on e.id = ew.editorial_id
      where w.id is null or e.id is null;
    `);
    expect(orphanLinks).toHaveLength(0);
  });
});
