# CubanCFCronology

Cronología de la ciencia ficción cubana contemporánea (1999-2025): registro de
obras, perfiles de autores, editoriales, una línea de tiempo interactiva y un
canal de noticias.

Sitio construido con **Astro** y todo el contenido almacenado en **Supabase**
(PostgreSQL), sin ORM: `@supabase/supabase-js` + tipos generados + migraciones
SQL planas.

## Características

- **Catálogo público** prerenderizado en build: `/obras`, `/autores`,
  `/cronologia`, con buscador en vivo de autores.
- **Línea de tiempo interactiva** (Chart.js v4 vía CDN) en el inicio y en
  `/cronologia`: obras por año, tooltip con distribución por tipo.
- **Tema claro por defecto + modo oscuro** con botón de alternancia en la
  cabecera y persistencia en `localStorage`.
- **API pública JSON** de solo lectura (`/api/works.json`,
  `/api/authors.json`, `/api/timeline.json`) y feed RSS (`/rss/works.xml`).
- **Entorno de pruebas local sin Docker**: cluster PostgreSQL propio, mock
  PostgREST y 16 tests de integración de esquema/RLS.

## Estructura del repo

```
supabase/migrations/                  # esquema fuente de verdad (RLS, funciones, triggers)
supabase/seed/korad-chronology.json   # 143 obras extraídas de Revista Korad
supabase/seed/extra-20.json           # 20 autores + 20 obras demo (no sobreescribe Korad)
src/                                  # frontend Astro
src/components/TimelineChart.astro    # gráfico interactivo (Chart.js v4 vía CDN)
src/pages/api/                        # endpoints JSON generados en build
scripts/                              # ciclo de vida DB local, mock REST, seeds, keep-alive
docs/                                 # documentación (AGENTS, ARCHITECTURE, TODO, STYLES, API…)
```

## Stack

- Astro 7.4.2, TypeScript strict, Tailwind 4 (`@tailwindcss/vite`)
- `@astrojs/cloudflare` 14.x (SSR + prerender), `@astrojs/sitemap`
- Chart.js 4 (CDN, sin instalación) para la cronología interactiva
- npm (package-lock / yarn.lock rechazados)
- Hosting: Cloudflare Pages (free tier)

## Desarrollo

```bash
npm install
npm run dev          # http://localhost:4321 (Astro escucha solo en IPv6)
npm run check
npm run lint
npm run format:check
npm run build
npm test             # 50 unit + 16 integración (requiere DB local)
```

### Pruebas con base de datos local (sin Docker)

```bash
npm run db:start:local     # cluster PostgreSQL en /tmp/opencode, puerto 5433
npm run db:reset:local     # crea cubancf_test y aplica migraciones
node scripts/supabase-mock.mjs   # mock PostgREST en http://localhost:54321
npm run db:seed:local      # carga korad-chronology.json + extra-20.json
npm run db:stop:local      # apaga el cluster
```

Con el mock levantado, `PUBLIC_SUPABASE_URL=http://localhost:54321` en `.env`
hace que `npm run dev` lea datos reales del cluster local.

Para cargar el conjunto inicial en una instancia Supabase local o enlazada,
configura `PUBLIC_SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY` en `.env` y
ejecuta `npm run db:seed`. La clave de servicio solo se usa en ese script local
y nunca en la aplicación web.

## Documentación

| Documento | Contenido |
| --- | --- |
| `docs/AGENTS.md` | Guía para agentes IA: reglas, stack, convenciones |
| `docs/ARCHITECTURE.md` | Modelo de datos, RLS y ADRs |
| `docs/TODO.md` | Roadmap por fases con estado |
| `docs/STYLES.md` | Paleta, tipografía, temas y accesibilidad |
| `docs/API.md` | Endpoints públicos JSON |
| `docs/DB_LOCAL_TESTING.md` | Cluster PostgreSQL local y mock REST |
| `docs/CONTRIBUTING.md` | Flujo de contribución y Conventional Commits |

## Licencia

Contenido CC BY-SA 4.0; código MIT — proyecto personal de ElectroZombie.