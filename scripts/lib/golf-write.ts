/** Puts the prepared courses into golf_courses (migration 018). */
import type { ClientBase } from "pg";

/** The columns the import fills. Everything else belongs to admin. */
export type CourseRow = {
  name: string; former_names: string[]; city: string; region: string; country: string;
  lat: number; lng: number; location_source: "osm" | "my_maps" | "manual";
  osm_type: string | null; osm_id: number | null; bbox: number[] | null;
  played_year: number; played_month: number | null; played_day: number | null;
  closed: boolean; us_open_years: number[]; pga_tour_site: boolean; college_home: string | null; private_note: string | null;
};
export type ImportResult = { added: number; updated: string[]; kept: string[]; deleted: string[]; unchanged: number };

const COLUMNS = [
  "name", "former_names", "city", "region", "country", "lat", "lng", "location_source", "osm_type", "osm_id", "bbox",
  "played_year", "played_month", "played_day", "closed", "us_open_years", "pga_tour_site", "college_home", "private_note",
] as const satisfies readonly (keyof CourseRow)[];
/** Edited together in admin, so they are updated or kept together. */
const GROUPS: (keyof CourseRow)[][] = [
  ["lat", "lng", "location_source", "osm_type", "osm_id", "bbox"], ["played_year", "played_month", "played_day"], ["name", "former_names"], ["city", "region", "country"],
  ["closed"], ["us_open_years"], ["pga_tour_site"], ["college_home"], ["private_note"],
];

export const slugify = (s: string) =>
  s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/&/g, " and ").replace(/['’.]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * A new row is added. A row imported before is changed only where the course
 * still has the value the last import wrote, so an edit in admin always wins.
 * A course deleted in admin is not brought back. All of it, or none.
 */
export async function importCourses(db: ClientBase, rows: Map<string, CourseRow>): Promise<ImportResult> {
  const out: ImportResult = { added: 0, updated: [], kept: [], deleted: [], unchanged: 0 };
  await db.query("begin");
  try {
    await db.query("lock table golf_imports in exclusive mode");
    const past = new Map((await db.query("select import_key, course_id, data from golf_imports")).rows.map((r) => [r.import_key as string, r]));
    const slugs = new Set((await db.query("select slug from golf_courses")).rows.map((r) => r.slug as string));

    for (const [key, row] of rows) {
      const before = past.get(key);
      if (!before) {
        const wanted = [slugify(row.name), slugify(`${row.name} ${row.city}`), slugify(`${row.name} ${row.city} ${row.region}`)];
        const slug = wanted.find((s) => !slugs.has(s));
        if (!slug) throw new Error(`No free slug for "${row.name}"`);
        slugs.add(slug);
        const { rows: [made] } = await db.query(
          `insert into golf_courses (slug, ${COLUMNS.join(", ")}) values ($1, ${COLUMNS.map((_, i) => `$${i + 2}`).join(", ")}) returning id`,
          [slug, ...COLUMNS.map((c) => row[c])],
        );
        await db.query("insert into golf_imports (import_key, course_id, data) values ($1, $2, $3)", [key, made.id, JSON.stringify(row)]);
        out.added++;
        continue;
      }
      if (before.course_id === null) { out.deleted.push(key); continue; }

      const { rows: [now] } = await db.query("select *, osm_id::float8 as osm_id from golf_courses where id = $1 for update", [before.course_id]);
      const change: (keyof CourseRow)[] = [];
      for (const group of GROUPS) {
        if (group.every((c) => same(row[c], before.data[c]))) continue; // the files say what they said last time
        if (group.every((c) => same(now[c], before.data[c]))) change.push(...group);
        else if (!group.every((c) => same(now[c], row[c]))) out.kept.push(`${row.name}: ${group[0]}`);
      }
      if (!change.length) { out.unchanged++; continue; }
      await db.query(
        `update golf_courses set ${change.map((c, i) => `${c} = $${i + 2}`).join(", ")}, updated_at = now() where id = $1`,
        [before.course_id, ...change.map((c) => row[c])],
      );
      await db.query("update golf_imports set data = $2 where import_key = $1", [key, JSON.stringify({ ...before.data, ...Object.fromEntries(change.map((c) => [c, row[c]])) })]);
      out.updated.push(`${row.name}: ${change.join(", ")}`);
    }
    await db.query("commit");
    return out;
  } catch (e) {
    await db.query("rollback");
    throw e;
  }
}
