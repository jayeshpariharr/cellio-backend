import fs from 'node:fs';
import path from 'node:path';

/**
 * Atomic JSON snapshot persistence for local dev/single-node runtime.
 * Production deployments should switch to PostgreSQL using db/migrations/*.sql.
 */
export function resolveDefaultDbPath() {
  return process.env.CELLIO_DB_FILE || path.resolve(process.cwd(), 'data', 'cellio_dev_db.json');
}

export function loadPersistedStore(filePath) {
  if (!filePath) return null;
  try {
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf8');
    if (!raw.trim()) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !parsed.businesses || !parsed.b2cListings) {
      return null;
    }
    return parsed;
  } catch (err) {
    console.warn(`[persistence] Could not load ${filePath}: ${err.message}`);
    return null;
  }
}

export function savePersistedStore(filePath, store) {
  if (!filePath) return false;
  try {
    const dir = path.dirname(filePath);
    fs.mkdirSync(dir, { recursive: true });
    const tmp = `${filePath}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(store, null, 2), 'utf8');
    fs.renameSync(tmp, filePath);
    return true;
  } catch (err) {
    console.warn(`[persistence] Could not save ${filePath}: ${err.message}`);
    return false;
  }
}

export function removePersistedStore(filePath) {
  if (!filePath) return;
  try {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch {
    // ignore cleanup error
  }
}
