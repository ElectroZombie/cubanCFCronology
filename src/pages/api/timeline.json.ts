import type { APIRoute } from 'astro';
import { createPublicSupabaseClient } from '../../lib/supabase';
import { getPublishedWorks } from '../../lib/content';

/**
 * Timeline data for the interactive chronology visualization.
 * Returns works grouped by year with type and editorial distribution.
 *
 * The site is built with `output: 'static'`, so endpoints are prerendered.
 * Freshness comes from the Cloudflare deploy hook: a content change in Supabase
 * triggers a rebuild, which regenerates this file.
 */
export const GET: APIRoute = async () => {
  try {
    const client = createPublicSupabaseClient();
    const works = await getPublishedWorks(client);

    // Group by year
    const yearMap = new Map<
      number,
      {
        year: number;
        count: number;
        types: Map<string, number>;
        editorials: Map<string, number>;
        works: Array<{
          id: string;
          title: string;
          type: string;
          year: number;
          slug: string;
        }>;
      }
    >();

    for (const work of works) {
      if (!yearMap.has(work.year)) {
        yearMap.set(work.year, {
          year: work.year,
          count: 0,
          types: new Map(),
          editorials: new Map(),
          works: [],
        });
      }
      const entry = yearMap.get(work.year)!;
      entry.count += 1;
      entry.types.set(work.type, (entry.types.get(work.type) ?? 0) + 1);

      // We'll get editorial data separately if needed
      entry.works.push({
        id: work.id,
        title: work.title,
        type: work.type,
        year: work.year,
        slug: work.slug,
      });
    }

    // Get editorial distribution per year
    // This requires joining works with editorial_work and editorials
    const { data: editorialWorks, error: ewError } = await client
      .from('editorial_work')
      .select('work_id, editorial_id')
      .in(
        'work_id',
        works.map((w) => w.id),
      );

    if (ewError) throw new Error(ewError.message);

    if (editorialWorks && editorialWorks.length > 0) {
      const editorialIds = [
        ...new Set(editorialWorks.map((ew) => ew.editorial_id)),
      ];
      const { data: editorialsData, error: edError } = await client
        .from('editorials')
        .select('id, name')
        .in('id', editorialIds);

      if (edError) throw new Error(edError.message);

      const editorialById = new Map(
        editorialsData?.map((e) => [e.id, e.name]) ?? [],
      );

      for (const ew of editorialWorks) {
        const editorialName = editorialById.get(ew.editorial_id);
        if (editorialName) {
          // Find which year this work belongs to
          const work = works.find((w) => w.id === ew.work_id);
          if (work && yearMap.has(work.year)) {
            const entry = yearMap.get(work.year)!;
            entry.editorials.set(
              editorialName,
              (entry.editorials.get(editorialName) ?? 0) + 1,
            );
          }
        }
      }
    }

    // Convert to array and sort by year
    const timeline = Array.from(yearMap.values())
      .sort((a, b) => a.year - b.year)
      .map((entry) => ({
        year: entry.year,
        count: entry.count,
        types: Object.fromEntries(entry.types),
        editorials: Object.fromEntries(entry.editorials),
        works: entry.works,
      }));

    // Summary stats
    const totalWorks = works.length;
    const yearRange =
      timeline.length > 0
        ? { min: timeline[0].year, max: timeline[timeline.length - 1].year }
        : { min: null, max: null };

    const typeDistribution = new Map<string, number>();
    for (const work of works) {
      typeDistribution.set(
        work.type,
        (typeDistribution.get(work.type) ?? 0) + 1,
      );
    }

    const editorialDistribution = new Map<string, number>();
    if (editorialWorks && editorialWorks.length > 0) {
      const { data: editorialsData } = await client
        .from('editorials')
        .select('id, name')
        .in('id', [...new Set(editorialWorks.map((ew) => ew.editorial_id))]);

      const editorialById = new Map(
        editorialsData?.map((e) => [e.id, e.name]) ?? [],
      );
      for (const ew of editorialWorks) {
        const editorialName = editorialById.get(ew.editorial_id);
        if (editorialName) {
          editorialDistribution.set(
            editorialName,
            (editorialDistribution.get(editorialName) ?? 0) + 1,
          );
        }
      }
    }

    return new Response(
      JSON.stringify(
        {
          data: {
            timeline,
            summary: {
              totalWorks,
              yearRange,
              typeDistribution: Object.fromEntries(typeDistribution),
              editorialDistribution: Object.fromEntries(editorialDistribution),
            },
          },
        },
        null,
        2,
      ),
      {
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'public, max-age=3600',
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type',
        },
      },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error('[api/timeline.json] query failed:', message);

    return new Response(
      JSON.stringify({
        data: {
          timeline: [],
          summary: {
            totalWorks: 0,
            yearRange: { min: null, max: null },
            typeDistribution: {},
            editorialDistribution: {},
          },
        },
        error: { message: 'Timeline unavailable at build time.' },
      }),
      { headers: { 'Content-Type': 'application/json; charset=utf-8' } },
    );
  }
};
