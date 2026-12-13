import { AsyncLocalStorage } from 'node:async_hooks';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import type { DatabaseSync as DatabaseSyncType } from 'node:sqlite';
import { GridFSBucket, MongoClient, type ClientSession, type Db, type Document } from 'mongodb';

export type DocRecord = Record<string, unknown>;

declare global {
  var _deccanMongoClientPromise: Promise<MongoClient> | undefined;
  var _deccanMongoIndexesReady: boolean | undefined;
  var _deccanFallbackDb: DatabaseSyncType | undefined;
}

const mongoSessionStorage = new AsyncLocalStorage<ClientSession>();
function getActiveSession(): ClientSession | undefined {
  return mongoSessionStorage.getStore();
}

export function isMongoMode(): boolean {
  return Boolean(process.env['MONGODB_URI']?.trim());
}

export function nowIso(): string {
  return new Date().toISOString().replace('T', ' ').slice(0, 19);
}

export function todayDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export function escapeRegex(input: string): RegExp {
  const escaped = input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(escaped, 'i');
}

// --- MongoDB Atlas Connection ---
async function getMongoClient(): Promise<MongoClient> {
  const uri = process.env['MONGODB_URI']?.trim();
  if (!uri) {
    throw new Error('MONGODB_URI environment variable is not set');
  }
  if (!global._deccanMongoClientPromise) {
    const client = new MongoClient(uri, {
      maxPoolSize: 10,
      serverSelectionTimeoutMS: 8000,
    });
    global._deccanMongoClientPromise = client.connect().catch((err) => {
      global._deccanMongoClientPromise = undefined;
      throw err;
    });
  }
  return global._deccanMongoClientPromise;
}

export async function getMongoDb(): Promise<Db> {
  const client = await getMongoClient();
  const dbName = process.env['MONGODB_DB_NAME']?.trim() || 'deccan_enterprises';
  return client.db(dbName);
}

// --- Local SQLite Document Fallback (only used when MONGODB_URI is unset) ---
function resolveWritableDir(localFolder: string, tmpFolder: string): string {
  const isServerless = Boolean(process.env['VERCEL'] || process.env['VERCEL_ENV'] || process.env['AWS_LAMBDA_FUNCTION_NAME']);
  if (!isServerless) {
    const localPath = path.resolve(process.cwd(), localFolder);
    try {
      if (!fs.existsSync(localPath)) fs.mkdirSync(localPath, { recursive: true });
      fs.accessSync(localPath, fs.constants.W_OK);
      return localPath;
    } catch {
      // Fallback to tmp
    }
  }
  const tmpPath = path.join(os.tmpdir(), tmpFolder);
  if (!fs.existsSync(tmpPath)) fs.mkdirSync(tmpPath, { recursive: true });
  return tmpPath;
}

export const UPLOADS_DIR = resolveWritableDir('uploads', 'deccan-enterprises-uploads');

function getFallbackDb(): DatabaseSyncType {
  if (!global._deccanFallbackDb) {
    const req = createRequire(import.meta.url);
    const { DatabaseSync } = req('node:sqlite') as typeof import('node:sqlite');
    const dataDir = resolveWritableDir('data', 'deccan-enterprises-data');
    const instance = new DatabaseSync(path.join(dataDir, 'deccan-docs.db'));
    try {
      instance.exec('PRAGMA journal_mode = WAL;');
    } catch {
      // ignore
    }
    instance.exec(`
      CREATE TABLE IF NOT EXISTS doc_store (
        col TEXT NOT NULL,
        doc_key TEXT NOT NULL,
        doc_json TEXT NOT NULL,
        PRIMARY KEY (col, doc_key)
      );
      CREATE TABLE IF NOT EXISTS doc_counters (
        name TEXT PRIMARY KEY,
        seq INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS uploaded_files (
        filename TEXT PRIMARY KEY,
        mime_type TEXT NOT NULL,
        data_base64 TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_doc_store_col ON doc_store(col);
    `);
    global._deccanFallbackDb = instance;
  }
  return global._deccanFallbackDb;
}

function matchesCondition(value: unknown, cond: unknown): boolean {
  if (cond instanceof RegExp) {
    return cond.test(String(value ?? ''));
  }
  if (cond !== null && typeof cond === 'object' && !Array.isArray(cond)) {
    const ops = cond as Record<string, unknown>;
    if ('$regex' in ops) {
      const rx = ops['$regex'] instanceof RegExp ? ops['$regex'] : new RegExp(String(ops['$regex']), String(ops['$options'] ?? 'i'));
      if (!rx.test(String(value ?? ''))) return false;
    }
    if ('$in' in ops && Array.isArray(ops['$in'])) {
      if (!ops['$in'].includes(value)) return false;
    }
    if ('$nin' in ops && Array.isArray(ops['$nin'])) {
      if (ops['$nin'].includes(value)) return false;
    }
    if ('$ne' in ops) {
      if (value === ops['$ne']) return false;
    }
    if ('$gt' in ops) {
      if (typeof value === 'number' && typeof ops['$gt'] === 'number') {
        if (!(value > ops['$gt'])) return false;
      } else if (!(String(value ?? '') > String(ops['$gt']))) {
        return false;
      }
    }
    if ('$gte' in ops) {
      if (typeof value === 'number' && typeof ops['$gte'] === 'number') {
        if (!(value >= ops['$gte'])) return false;
      } else if (!(String(value ?? '') >= String(ops['$gte']))) {
        return false;
      }
    }
    if ('$lt' in ops) {
      if (typeof value === 'number' && typeof ops['$lt'] === 'number') {
        if (!(value < ops['$lt'])) return false;
      } else if (!(String(value ?? '') < String(ops['$lt']))) {
        return false;
      }
    }
    if ('$lte' in ops) {
      if (typeof value === 'number' && typeof ops['$lte'] === 'number') {
        if (!(value <= ops['$lte'])) return false;
      } else if (!(String(value ?? '') <= String(ops['$lte']))) {
        return false;
      }
    }
    return true;
  }
  return value === cond;
}

function matchesFilter(doc: DocRecord, filter: Record<string, unknown>): boolean {
  for (const [k, v] of Object.entries(filter)) {
    if (k === '$or' && Array.isArray(v)) {
      if (!v.some((sub) => matchesFilter(doc, sub as Record<string, unknown>))) return false;
      continue;
    }
    if (k === '$and' && Array.isArray(v)) {
      if (!v.every((sub) => matchesFilter(doc, sub as Record<string, unknown>))) return false;
      continue;
    }
    if (!matchesCondition(doc[k], v)) return false;
  }
  return true;
}

function sortDocs(docs: DocRecord[], sortSpec?: Record<string, 1 | -1>): DocRecord[] {
  if (!sortSpec || Object.keys(sortSpec).length === 0) return docs;
  const entries = Object.entries(sortSpec);
  return [...docs].sort((a, b) => {
    for (const [field, dir] of entries) {
      const av = a[field];
      const bv = b[field];
      if (av === bv) continue;
      if (av === null || av === undefined) return 1 * dir;
      if (bv === null || bv === undefined) return -1 * dir;
      if (typeof av === 'number' && typeof bv === 'number') {
        return (av - bv) * dir;
      }
      return String(av).localeCompare(String(bv)) * dir;
    }
    return 0;
  });
}

export async function ensureStoreReady(): Promise<void> {
  if (!isMongoMode()) {
    getFallbackDb();
    return;
  }
  if (global._deccanMongoIndexesReady) return;
  const mongoDb = await getMongoDb();
  await Promise.all([
    mongoDb.collection('roles').createIndex({ key: 1 }, { unique: true }),
    mongoDb.collection('permissions').createIndex({ key: 1 }, { unique: true }),
    mongoDb.collection('role_permissions').createIndex({ role_key: 1, permission_key: 1 }, { unique: true }),
    mongoDb.collection('users').createIndex({ email: 1 }, { unique: true }),
    mongoDb.collection('users').createIndex({ uid: 1 }, { unique: true }),
    mongoDb.collection('users').createIndex({ id: 1 }, { unique: true }),
    mongoDb
      .collection('users')
      .createIndex({ role_key: 1 }, { unique: true, partialFilterExpression: { role_key: 'owner', is_active: 1 } }),
    mongoDb.collection('sessions').createIndex({ token_hash: 1 }, { unique: true }),
    mongoDb.collection('customers').createIndex({ id: 1 }, { unique: true }),
    mongoDb.collection('customers').createIndex({ customer_code: 1 }, { unique: true }),
    mongoDb.collection('leads').createIndex({ id: 1 }, { unique: true }),
    mongoDb.collection('leads').createIndex({ lead_code: 1 }, { unique: true }),
    mongoDb.collection('product_categories').createIndex({ id: 1 }, { unique: true }),
    mongoDb.collection('product_categories').createIndex({ slug: 1 }, { unique: true }),
    mongoDb.collection('products').createIndex({ id: 1 }, { unique: true }),
    mongoDb.collection('products').createIndex({ product_code: 1 }, { unique: true }),
    mongoDb.collection('products').createIndex({ sku: 1 }, { unique: true }),
    mongoDb.collection('suppliers').createIndex({ id: 1 }, { unique: true }),
    mongoDb.collection('suppliers').createIndex({ supplier_code: 1 }, { unique: true }),
    mongoDb.collection('purchase_orders').createIndex({ id: 1 }, { unique: true }),
    mongoDb.collection('purchase_orders').createIndex({ po_number: 1 }, { unique: true }),
    mongoDb.collection('quotations').createIndex({ id: 1 }, { unique: true }),
    mongoDb.collection('quotations').createIndex({ quotation_number: 1 }, { unique: true }),
    mongoDb.collection('sales_orders').createIndex({ id: 1 }, { unique: true }),
    mongoDb.collection('sales_orders').createIndex({ order_number: 1 }, { unique: true }),
    mongoDb.collection('invoices').createIndex({ id: 1 }, { unique: true }),
    mongoDb.collection('invoices').createIndex({ invoice_number: 1 }, { unique: true }),
    mongoDb.collection('payments').createIndex({ id: 1 }, { unique: true }),
    mongoDb.collection('payments').createIndex({ payment_number: 1 }, { unique: true }),
    mongoDb.collection('business_settings').createIndex({ key: 1 }, { unique: true }),
    mongoDb.collection('website_settings').createIndex({ key: 1 }, { unique: true }),
  ]);
  global._deccanMongoIndexesReady = true;
}

export async function nextSeq(seqName: string): Promise<number> {
  if (isMongoMode()) {
    const mongoDb = await getMongoDb();
    const res = await mongoDb.collection<{ _id: string; seq: number }>('counters').findOneAndUpdate(
      { _id: seqName },
      { $inc: { seq: 1 } },
      { upsert: true, returnDocument: 'after', session: getActiveSession() },
    );
    return res?.seq ?? 1;
  }
  const fdb = getFallbackDb();
  const row = fdb.prepare(`SELECT seq FROM doc_counters WHERE name = ?`).get(seqName) as { seq: number } | undefined;
  const next = (row?.seq ?? 0) + 1;
  fdb.prepare(`INSERT INTO doc_counters (name, seq) VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET seq = excluded.seq`).run(
    seqName,
    next,
  );
  return next;
}

export async function nextSequentialCode(prefix: string, colName: string): Promise<string> {
  const num = await nextSeq(`code:${colName}`);
  return `${prefix}${String(num).padStart(4, '0')}`;
}

function stripMongoId(doc: DocRecord | null): DocRecord | null {
  if (!doc) return null;
  const { _id: _ignored, ...rest } = doc;
  return rest;
}

export async function findDocs(
  colName: string,
  filter: Record<string, unknown> = {},
  options: { sort?: Record<string, 1 | -1>; limit?: number; skip?: number } = {},
): Promise<DocRecord[]> {
  if (isMongoMode()) {
    const mongoDb = await getMongoDb();
    let cursor = mongoDb.collection(colName).find(filter as Document, { session: getActiveSession() });
    if (options.sort) cursor = cursor.sort(options.sort);
    if (options.skip) cursor = cursor.skip(options.skip);
    if (options.limit) cursor = cursor.limit(options.limit);
    const docs = await cursor.toArray();
    return docs.map((d) => stripMongoId(d as DocRecord)!);
  }

  const fdb = getFallbackDb();
  const rows = fdb.prepare(`SELECT doc_json FROM doc_store WHERE col = ?`).all(colName) as Array<{ doc_json: string }>;
  let docs = rows.map((r) => JSON.parse(r.doc_json) as DocRecord).filter((d) => matchesFilter(d, filter));
  docs = sortDocs(docs, options.sort);
  if (options.skip) docs = docs.slice(options.skip);
  if (options.limit) docs = docs.slice(0, options.limit);
  return docs;
}

export async function findOneDoc(colName: string, filter: Record<string, unknown>): Promise<DocRecord | null> {
  if (isMongoMode()) {
    const mongoDb = await getMongoDb();
    const doc = await mongoDb.collection(colName).findOne(filter as Document, { session: getActiveSession() });
    return stripMongoId(doc as DocRecord | null);
  }
  const all = await findDocs(colName, filter, { limit: 1 });
  return all[0] ?? null;
}

export async function countDocs(colName: string, filter: Record<string, unknown> = {}): Promise<number> {
  if (isMongoMode()) {
    const mongoDb = await getMongoDb();
    return mongoDb.collection(colName).countDocuments(filter as Document, { session: getActiveSession() });
  }
  const all = await findDocs(colName, filter);
  return all.length;
}

export async function insertDoc(
  colName: string,
  data: Record<string, unknown>,
  assignId = true,
): Promise<DocRecord> {
  const doc: DocRecord = { ...data };
  if (assignId && doc['id'] === undefined) {
    doc['id'] = await nextSeq(`id:${colName}`);
  }
  if (doc['created_at'] === undefined) {
    doc['created_at'] = nowIso();
  }
  if (isMongoMode()) {
    const mongoDb = await getMongoDb();
    await mongoDb.collection(colName).insertOne({ ...doc }, { session: getActiveSession() });
    return doc;
  }
  const fdb = getFallbackDb();
  const docKey = String(doc['id'] ?? doc['key'] ?? doc['token_hash'] ?? crypto.randomUUID());
  fdb.prepare(`INSERT OR REPLACE INTO doc_store (col, doc_key, doc_json) VALUES (?, ?, ?)`).run(
    colName,
    docKey,
    JSON.stringify(doc),
  );
  return doc;
}

export async function updateOneDoc(
  colName: string,
  filter: Record<string, unknown>,
  updateFields: Record<string, unknown>,
): Promise<number> {
  if (isMongoMode()) {
    const mongoDb = await getMongoDb();
    const res = await mongoDb
      .collection(colName)
      .updateOne(filter as Document, { $set: updateFields }, { session: getActiveSession() });
    return res.modifiedCount;
  }
  const fdb = getFallbackDb();
  const rows = fdb.prepare(`SELECT doc_key, doc_json FROM doc_store WHERE col = ?`).all(colName) as Array<{
    doc_key: string;
    doc_json: string;
  }>;
  for (const r of rows) {
    const doc = JSON.parse(r.doc_json) as DocRecord;
    if (matchesFilter(doc, filter)) {
      const updated = { ...doc, ...updateFields };
      fdb.prepare(`UPDATE doc_store SET doc_json = ? WHERE col = ? AND doc_key = ?`).run(
        JSON.stringify(updated),
        colName,
        r.doc_key,
      );
      return 1;
    }
  }
  return 0;
}

export async function updateManyDocs(
  colName: string,
  filter: Record<string, unknown>,
  updateFields: Record<string, unknown>,
): Promise<number> {
  if (isMongoMode()) {
    const mongoDb = await getMongoDb();
    const res = await mongoDb
      .collection(colName)
      .updateMany(filter as Document, { $set: updateFields }, { session: getActiveSession() });
    return res.modifiedCount;
  }
  const fdb = getFallbackDb();
  const rows = fdb.prepare(`SELECT doc_key, doc_json FROM doc_store WHERE col = ?`).all(colName) as Array<{
    doc_key: string;
    doc_json: string;
  }>;
  let count = 0;
  for (const r of rows) {
    const doc = JSON.parse(r.doc_json) as DocRecord;
    if (matchesFilter(doc, filter)) {
      const updated = { ...doc, ...updateFields };
      fdb.prepare(`UPDATE doc_store SET doc_json = ? WHERE col = ? AND doc_key = ?`).run(
        JSON.stringify(updated),
        colName,
        r.doc_key,
      );
      count++;
    }
  }
  return count;
}

export async function findOneAndUpdateDoc(
  colName: string,
  filter: Record<string, unknown>,
  updateFields: Record<string, unknown>,
): Promise<DocRecord | null> {
  if (isMongoMode()) {
    const mongoDb = await getMongoDb();
    const res = await mongoDb
      .collection(colName)
      .findOneAndUpdate(
        filter as Document,
        { $set: updateFields },
        { returnDocument: 'after', session: getActiveSession() },
      );
    return stripMongoId(res as DocRecord | null);
  }
  const fdb = getFallbackDb();
  const rows = fdb.prepare(`SELECT doc_key, doc_json FROM doc_store WHERE col = ?`).all(colName) as Array<{
    doc_key: string;
    doc_json: string;
  }>;
  for (const r of rows) {
    const doc = JSON.parse(r.doc_json) as DocRecord;
    if (matchesFilter(doc, filter)) {
      const updated = { ...doc, ...updateFields };
      fdb.prepare(`UPDATE doc_store SET doc_json = ? WHERE col = ? AND doc_key = ?`).run(
        JSON.stringify(updated),
        colName,
        r.doc_key,
      );
      return updated;
    }
  }
  return null;
}

export async function upsertDoc(
  colName: string,
  filter: Record<string, unknown>,
  fields: Record<string, unknown>,
): Promise<void> {
  if (isMongoMode()) {
    const mongoDb = await getMongoDb();
    await mongoDb
      .collection(colName)
      .updateOne(filter as Document, { $set: fields }, { upsert: true, session: getActiveSession() });
    return;
  }
  const existing = await findOneDoc(colName, filter);
  if (existing) {
    await updateOneDoc(colName, filter, fields);
  } else {
    await insertDoc(colName, { ...filter, ...fields }, false);
  }
}

export async function deleteOneDoc(colName: string, filter: Record<string, unknown>): Promise<number> {
  if (isMongoMode()) {
    const mongoDb = await getMongoDb();
    const res = await mongoDb.collection(colName).deleteOne(filter as Document, { session: getActiveSession() });
    return res.deletedCount;
  }
  const fdb = getFallbackDb();
  const rows = fdb.prepare(`SELECT doc_key, doc_json FROM doc_store WHERE col = ?`).all(colName) as Array<{
    doc_key: string;
    doc_json: string;
  }>;
  for (const r of rows) {
    const doc = JSON.parse(r.doc_json) as DocRecord;
    if (matchesFilter(doc, filter)) {
      fdb.prepare(`DELETE FROM doc_store WHERE col = ? AND doc_key = ?`).run(colName, r.doc_key);
      return 1;
    }
  }
  return 0;
}

export async function deleteManyDocs(colName: string, filter: Record<string, unknown>): Promise<number> {
  if (isMongoMode()) {
    const mongoDb = await getMongoDb();
    const res = await mongoDb.collection(colName).deleteMany(filter as Document, { session: getActiveSession() });
    return res.deletedCount;
  }
  const fdb = getFallbackDb();
  const rows = fdb.prepare(`SELECT doc_key, doc_json FROM doc_store WHERE col = ?`).all(colName) as Array<{
    doc_key: string;
    doc_json: string;
  }>;
  let count = 0;
  for (const r of rows) {
    const doc = JSON.parse(r.doc_json) as DocRecord;
    if (matchesFilter(doc, filter)) {
      fdb.prepare(`DELETE FROM doc_store WHERE col = ? AND doc_key = ?`).run(colName, r.doc_key);
      count++;
    }
  }
  return count;
}

export async function withStoreTransaction<T>(fn: () => Promise<T>): Promise<T> {
  if (!isMongoMode() || getActiveSession()) {
    return fn();
  }
  const client = await getMongoClient();
  const session = client.startSession();
  try {
    let result!: T;
    await session.withTransaction(async () => {
      result = await mongoSessionStorage.run(session, fn);
    });
    return result;
  } catch (err) {
    if (
      err instanceof Error &&
      (err.message.includes('Transaction numbers are only allowed on a replica set member') ||
        err.message.includes('does not support retryable writes'))
    ) {
      return fn();
    }
    throw err;
  } finally {
    await session.endSession();
  }
}

// --- MongoDB Atlas GridFS File Storage (with local disk + SQLite fallback when MONGODB_URI is unset) ---
export async function saveUploadedFile(filename: string, mimeType: string, buffer: Buffer): Promise<void> {
  if (isMongoMode()) {
    const mongoDb = await getMongoDb();
    const bucket = new GridFSBucket(mongoDb, { bucketName: 'uploads' });
    await new Promise<void>((resolve, reject) => {
      const stream = bucket.openUploadStream(filename, {
        metadata: { mime_type: mimeType, size: buffer.length },
      });
      stream.on('finish', () => resolve());
      stream.on('error', (err) => reject(err));
      stream.end(buffer);
    });
    return;
  }

  const resolved = path.resolve(UPLOADS_DIR, filename);
  if (!resolved.startsWith(UPLOADS_DIR + path.sep)) {
    throw new Error('Invalid upload destination');
  }
  fs.writeFileSync(resolved, buffer);
  const fdb = getFallbackDb();
  fdb.prepare(`INSERT OR REPLACE INTO uploaded_files (filename, mime_type, data_base64) VALUES (?, ?, ?)`).run(
    filename,
    mimeType,
    buffer.toString('base64'),
  );
}

export async function readUploadedFile(filename: string): Promise<{ mimeType: string; buffer: Buffer } | null> {
  if (isMongoMode()) {
    const mongoDb = await getMongoDb();
    const fileDoc = await mongoDb.collection('uploads.files').findOne({ filename });
    if (!fileDoc) return null;
    const bucket = new GridFSBucket(mongoDb, { bucketName: 'uploads' });
    const chunks: Buffer[] = [];
    for await (const chunk of bucket.openDownloadStreamByName(filename)) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    const meta = (fileDoc['metadata'] ?? {}) as Record<string, unknown>;
    return {
      mimeType: String(meta['mime_type'] ?? 'application/octet-stream'),
      buffer: Buffer.concat(chunks),
    };
  }

  const resolved = path.resolve(UPLOADS_DIR, filename);
  if (resolved.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(resolved)) {
    const ext = path.extname(filename).toLowerCase();
    const mimeType = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
    return { mimeType, buffer: fs.readFileSync(resolved) };
  }

  const fdb = getFallbackDb();
  const row = fdb
    .prepare(`SELECT mime_type, data_base64 FROM uploaded_files WHERE filename = ?`)
    .get(filename) as { mime_type: string; data_base64: string } | undefined;
  if (!row) return null;
  return { mimeType: row.mime_type, buffer: Buffer.from(row.data_base64, 'base64') };
}

export async function createNotification(
  type: string,
  title: string,
  message: string,
  linkModule = '',
  linkId: number | null = null,
): Promise<void> {
  await insertDoc('notifications', {
    type,
    title,
    message,
    link_module: linkModule,
    link_id: linkId,
    is_read: 0,
    created_at: nowIso(),
  });
}

export async function logAudit(
  userId: number | null,
  userEmail: string,
  action: string,
  entityType: string,
  entityId: string | number = '',
  details = '',
): Promise<void> {
  await insertDoc('audit_logs', {
    user_id: userId,
    user_email: userEmail,
    action,
    entity_type: entityType,
    entity_id: String(entityId),
    details,
    created_at: nowIso(),
  });
}
