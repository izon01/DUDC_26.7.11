import { sql } from "@vercel/postgres";

let schemaReady = null;
let userStatusReady = null;

// Sign-ups wait for an admin ('pending') before they can log in. Kept apart
// from ensureSchema so login and the per-request account check can afford it;
// accounts that existed before this column default to 'active'.
export function ensureUserStatus() {
  if (!userStatusReady) {
    userStatusReady = sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'active'`.catch(
      (error) => {
        userStatusReady = null;
        throw error;
      }
    );
  }
  return userStatusReady;
}

// Lazily creates the content tables on first use so a fresh deploy doesn't
// need a separate manual migration step. Cheap no-op once the tables exist.
export function ensureSchema() {
  if (!schemaReady) {
    schemaReady = (async () => {
      await Promise.all([
        sql`
          CREATE TABLE IF NOT EXISTS work_manuals (
            id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            spreads JSONB NOT NULL DEFAULT '[]'::jsonb,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now()
          )
        `,
        sql`
          CREATE TABLE IF NOT EXISTS culture_posts (
            id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            body_html TEXT NOT NULL DEFAULT '',
            check_points JSONB NOT NULL DEFAULT '[]'::jsonb,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now()
          )
        `,
        sql`
          CREATE TABLE IF NOT EXISTS community_posts (
            id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            content TEXT NOT NULL,
            category TEXT NOT NULL,
            author_name TEXT NOT NULL,
            author_email TEXT NOT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now()
          )
        `,
        sql`
          CREATE TABLE IF NOT EXISTS community_comments (
            id TEXT PRIMARY KEY,
            post_id TEXT NOT NULL REFERENCES community_posts(id) ON DELETE CASCADE,
            author_name TEXT NOT NULL,
            author_email TEXT NOT NULL,
            content TEXT NOT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now()
          )
        `,
        sql`
          CREATE TABLE IF NOT EXISTS manual_documents (
            id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            category TEXT NOT NULL,
            filename TEXT NOT NULL,
            file_url TEXT NOT NULL,
            file_size INTEGER NOT NULL DEFAULT 0,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now()
          )
        `,
        sql`
          CREATE TABLE IF NOT EXISTS feedbacks (
            id TEXT PRIMARY KEY,
            page_path TEXT NOT NULL,
            type TEXT NOT NULL,
            content TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'received',
            author_name TEXT NOT NULL,
            author_email TEXT NOT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now()
          )
        `,
      ]);

      // Admin-managed sidebar reorder feature: both lists need a persisted
      // sort position. Added as a nullable column (rather than in the
      // CREATE TABLE above) so it backfills cleanly on tables that already
      // existed before this feature shipped.
      await Promise.all([
        sql`ALTER TABLE work_manuals ADD COLUMN IF NOT EXISTS sort_order INTEGER`,
        sql`ALTER TABLE culture_posts ADD COLUMN IF NOT EXISTS sort_order INTEGER`,
      ]);

      // 신설/개정 info shown on the manual board. Nullable (and typed DATE, not
      // TIMESTAMPTZ — it's a calendar day with no time zone) so documents
      // uploaded before this field existed keep working without a backfill.
      await Promise.all([
        sql`ALTER TABLE manual_documents ADD COLUMN IF NOT EXISTS revision_date DATE`,
        sql`ALTER TABLE manual_documents ADD COLUMN IF NOT EXISTS revision_type TEXT`,
      ]);

      // A manual document can carry up to two files: its 'original' (what the
      // download button gives you) and an optional 'preview' PDF (what the
      // preview panel shows). Files live in their own table; the old
      // filename/file_url/file_size columns on manual_documents are legacy —
      // still mirrored with the original so a rollback keeps working, but no
      // longer required. Existing documents are backfilled as 'original' files.
      await sql`
        CREATE TABLE IF NOT EXISTS manual_document_files (
          id TEXT PRIMARY KEY,
          document_id TEXT NOT NULL REFERENCES manual_documents(id) ON DELETE CASCADE,
          role TEXT NOT NULL,
          filename TEXT NOT NULL,
          file_url TEXT NOT NULL,
          file_size INTEGER NOT NULL DEFAULT 0,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          UNIQUE (document_id, role)
        )
      `;
      await sql`ALTER TABLE manual_documents ALTER COLUMN filename DROP NOT NULL`;
      await sql`ALTER TABLE manual_documents ALTER COLUMN file_url DROP NOT NULL`;
      await sql`
        INSERT INTO manual_document_files (id, document_id, role, filename, file_url, file_size)
        SELECT gen_random_uuid()::text, d.id, 'original', d.filename, d.file_url, d.file_size
        FROM manual_documents d
        WHERE d.file_url IS NOT NULL
          AND NOT EXISTS (
            SELECT 1 FROM manual_document_files f WHERE f.document_id = d.id AND f.role = 'original'
          )
      `;

      // Section-label rows (type='label') are plain group headers mixed into
      // the same sidebar list/sort order as real content rows (type='page');
      // existing rows default to 'page' so they keep behaving as before.
      // culture_posts still uses this for its free-form label feature.
      await sql`ALTER TABLE culture_posts ADD COLUMN IF NOT EXISTS type TEXT NOT NULL DEFAULT 'page'`;

      // Work manuals now belong to one of 8 fixed chapters (see CHAPTERS in
      // WorkManual.jsx) instead of the free-form label rows above — category
      // is a plain 1-8 integer so sidebar grouping is a cheap filter, not a
      // position-inference walk over sort_order. `type` is dropped below
      // since nothing reads or writes it anymore on this table.
      await sql`ALTER TABLE work_manuals ADD COLUMN IF NOT EXISTS category INTEGER NOT NULL DEFAULT 1`;
      await sql`ALTER TABLE work_manuals DROP COLUMN IF EXISTS type`;

      // One-time backfill for any row inserted before sort_order existed —
      // WHERE ... IS NULL makes this a no-op once every row has a value.
      await Promise.all([
        sql`
          UPDATE work_manuals AS w
          SET sort_order = ranked.rn
          FROM (SELECT id, ROW_NUMBER() OVER (ORDER BY created_at ASC) - 1 AS rn FROM work_manuals) AS ranked
          WHERE w.id = ranked.id AND w.sort_order IS NULL
        `,
        sql`
          UPDATE culture_posts AS c
          SET sort_order = ranked.rn
          FROM (SELECT id, ROW_NUMBER() OVER (ORDER BY created_at ASC) - 1 AS rn FROM culture_posts) AS ranked
          WHERE c.id = ranked.id AND c.sort_order IS NULL
        `,
      ]);

      // Every list query filters/sorts by these columns; Postgres doesn't
      // auto-index a foreign key's referencing column (only the referenced
      // side), so community_comments.post_id needs one explicitly for the
      // per-post comment lookup and the list page's COUNT(...) JOIN.
      await Promise.all([
        sql`CREATE INDEX IF NOT EXISTS idx_work_manuals_sort_order ON work_manuals (sort_order ASC NULLS LAST, created_at ASC)`,
        sql`CREATE INDEX IF NOT EXISTS idx_culture_posts_sort_order ON culture_posts (sort_order ASC NULLS LAST, created_at ASC)`,
        sql`CREATE INDEX IF NOT EXISTS idx_community_posts_created_at ON community_posts (created_at DESC)`,
        sql`CREATE INDEX IF NOT EXISTS idx_community_comments_post_id ON community_comments (post_id)`,
        sql`CREATE INDEX IF NOT EXISTS idx_manual_documents_created_at ON manual_documents (created_at DESC)`,
        sql`CREATE INDEX IF NOT EXISTS idx_feedbacks_created_at ON feedbacks (created_at DESC)`,
      ]);

      // The `users` table predates this file and is managed outside of it,
      // but the admin dashboard needs a signup date to show/sort by — add it
      // defensively in case it isn't already there.
      await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now()`;
    })().catch((error) => {
      schemaReady = null;
      throw error;
    });
  }
  return schemaReady;
}

// Persists a full reorder in a single round trip instead of one UPDATE per
// row. `table` is always a fixed internal string (never client input); `ids`
// are parameterized, so this stays injection-safe despite building raw SQL.
export async function batchUpdateSortOrder(table, ids) {
  const valuesSql = ids.map((_, i) => `($${i * 2 + 1}::text, $${i * 2 + 2}::int)`).join(", ");
  const params = ids.flatMap((id, index) => [id, index]);
  await sql.query(
    `UPDATE ${table} AS t SET sort_order = v.ord FROM (VALUES ${valuesSql}) AS v(id, ord) WHERE t.id = v.id`,
    params
  );
}

// Work-manual reorder also carries a (possibly changed) category per item —
// dragging a page across a chapter boundary in the sidebar reassigns it, so
// sort_order and category need to land in the same round trip.
export async function batchUpdateWorkManualOrder(items) {
  const valuesSql = items.map((_, i) => `($${i * 3 + 1}::text, $${i * 3 + 2}::int, $${i * 3 + 3}::int)`).join(", ");
  const params = items.flatMap((item, index) => [item.id, index, item.category]);
  await sql.query(
    `UPDATE work_manuals AS t SET sort_order = v.ord, category = v.cat FROM (VALUES ${valuesSql}) AS v(id, ord, cat) WHERE t.id = v.id`,
    params
  );
}
