import fs from 'node:fs';
import path from 'node:path';

/**
 * PostgreSQL Persistence Adapter for Cellio Backend.
 *
 * Uses dynamic import of `pg` so the modular monolith remains zero-dependency
 * during local dev/test runs, and switches directly to real PostgreSQL whenever
 * `DATABASE_URL` is configured and `pg` is installed.
 */
export async function createPostgresAdapter({ databaseUrl = process.env.DATABASE_URL } = {}) {
  if (!databaseUrl) {
    return { enabled: false, reason: 'DATABASE_URL not configured' };
  }

  let pg;
  try {
    pg = await import('pg');
  } catch {
    return { enabled: false, reason: 'pg package not installed (run npm install pg in online env)' };
  }

  const Pool = pg.default?.Pool || pg.Pool;
  const pool = new Pool({ connectionString: databaseUrl, max: 15, idleTimeoutMillis: 30000 });

  async function healthCheck() {
    const res = await pool.query('SELECT NOW() AS now, current_database() AS db');
    return res.rows[0];
  }

  async function runMigrations(migrationsDir = path.resolve(process.cwd(), 'db', 'migrations')) {
    const files = fs.readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort();
    const client = await pool.connect();
    try {
      await client.query(`
        CREATE TABLE IF NOT EXISTS schema_migrations (
          filename TEXT PRIMARY KEY,
          applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `);
      const applied = [];
      for (const file of files) {
        const exists = await client.query('SELECT 1 FROM schema_migrations WHERE filename = $1', [file]);
        if (exists.rowCount > 0) continue;
        const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
        await client.query('BEGIN');
        try {
          await client.query(sql);
          await client.query('INSERT INTO schema_migrations (filename) VALUES ($1)', [file]);
          await client.query('COMMIT');
          applied.push(file);
        } catch (err) {
          await client.query('ROLLBACK');
          throw err;
        }
      }
      return applied;
    } finally {
      client.release();
    }
  }

  async function withTransaction(fn) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  /**
   * Concurrent-safe reservation lock using SELECT ... FOR UPDATE.
   */
  async function reserveListingAtomic({ listingId, qty, consumerUserId, idempotencyKey }) {
    return withTransaction(async (client) => {
      if (idempotencyKey) {
        const existing = await client.query('SELECT * FROM reservations WHERE idempotency_key = $1', [idempotencyKey]);
        if (existing.rowCount > 0) return { reservation: existing.rows[0], replayed: true };
      }
      const lstRes = await client.query(
        'SELECT * FROM b2c_listings WHERE id = $1 FOR UPDATE',
        [listingId],
      );
      if (lstRes.rowCount === 0) throw new Error('Listing not found');
      const lst = lstRes.rows[0];
      if (lst.moderation_status !== 'approved' || lst.available_qty < qty) {
        throw new Error('Insufficient stock');
      }
      const nextQty = lst.available_qty - qty;
      const nextMod = nextQty === 0 ? 'unavailable' : 'approved';
      await client.query(
        'UPDATE b2c_listings SET available_qty = $1, moderation_status = $2 WHERE id = $3',
        [nextQty, nextMod, listingId],
      );
      const id = `res-${Date.now()}`;
      const code = `VM-${Math.floor(1000 + Math.random() * 9000)}`;
      const ins = await client.query(
        `INSERT INTO reservations (id, code, idempotency_key, listing_id, consumer_user_id, business_id, qty, locked_price_paise, status, expires_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'pending', NOW() + interval '24 hours') RETURNING *`,
        [id, code, idempotencyKey || null, listingId, consumerUserId, lst.business_id, qty, lst.public_price_paise],
      );
      return { reservation: ins.rows[0], replayed: false };
    });
  }

  return {
    enabled: true,
    pool,
    healthCheck,
    runMigrations,
    withTransaction,
    reserveListingAtomic,
    close: () => pool.end(),
  };
}
