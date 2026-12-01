// Közös szerveroldali segédfüggvények. Az aláhúzással kezdődő fájlból
// a Vercel nem csinál végpontot.
import { createClient } from '@supabase/supabase-js';

export const TOTAL_DAYS = 24;
// Két külön privát bucket:
//   Advent bucket: December1/ … December24/ (a gyökérben)
//   Data bucket:   Adatkezeles.pdf (a gyökérben)
// Az *_FOLDER változókkal a bucketen belüli almappa is megadható (alapból nincs).
const clean = (s) => (s || '').trim().replace(/^\/+|\/+$/g, '');
const ADVENT_FOLDER = () => clean(process.env.ADVENT_FOLDER);
const DATA_FOLDER = () => clean(process.env.DATA_FOLDER);
export const adventBucket = () => clean(process.env.SUPABASE_BUCKET) || 'Advent';
export const dataBucket = () => clean(process.env.DATA_BUCKET) || 'Data';
const join = (folder, name) => (folder ? `${folder}/${name}` : name);
const SIGNED_URL_SECONDS = 60 * 60; // 1 óra

/** https://xxx.supabase.co – levágja a véletlenül bemásolt /rest/v1/ stb. részt és a szóközöket. */
export function supabaseUrl() {
  const raw = (process.env.SUPABASE_URL || '').trim();
  if (!raw) return '';
  try {
    return new URL(raw).origin;
  } catch {
    return raw.replace(/\/+$/, '');
  }
}

export function adminClient() {
  const url = supabaseUrl();
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!url || !key) {
    throw new Error('Hiányzik a SUPABASE_URL vagy a SUPABASE_SERVICE_ROLE_KEY környezeti változó.');
  }
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** A mai nap budapesti idő szerint: { y, m, d }. ADVENT_TEST_DATE=2026-12-05 felülírja (teszteléshez). */
export function budapestToday(now = new Date()) {
  const override = process.env.ADVENT_TEST_DATE;
  if (override && /^\d{4}-\d{2}-\d{2}$/.test(override)) {
    const [y, m, d] = override.split('-').map(Number);
    return { y, m, d };
  }
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Budapest',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const get = (t) => Number(parts.find((p) => p.type === t).value);
  return { y: get('year'), m: get('month'), d: get('day') };
}

/**
 * Hányadik ablakig lehet kinyitni (0–24).
 * Az ADVENT_YEAR évében december N-én nyílik az N. ablak; az utána következő
 * években (pl. 2027 januárjában) minden ablak nyitva marad.
 */
export function openUpTo(today = budapestToday()) {
  const year = Number(process.env.ADVENT_YEAR) || today.y;
  if (today.y > year) return TOTAL_DAYS;
  if (today.y < year || today.m < 12) return 0;
  return Math.min(today.d, TOTAL_DAYS);
}

/** A mai nap sorszáma, ha épp december 1–24. között vagyunk, különben null. */
export function todayDay(today = budapestToday()) {
  const year = Number(process.env.ADVENT_YEAR) || today.y;
  return today.y === year && today.m === 12 && today.d <= TOTAL_DAYS ? today.d : null;
}

const EXT_KIND = {
  jpg: 'image', jpeg: 'image', png: 'image', gif: 'image', webp: 'image', svg: 'image', avif: 'image',
  mp4: 'video', webm: 'video', mov: 'video', m4v: 'video',
  mp3: 'audio', m4a: 'audio', wav: 'audio', ogg: 'audio', aac: 'audio',
  pdf: 'pdf',
  txt: 'text', md: 'markdown',
  html: 'html', htm: 'html',
};

function kindOf(name, mimetype = '') {
  const ext = name.split('.').pop().toLowerCase();
  if (EXT_KIND[ext]) return EXT_KIND[ext];
  if (mimetype.startsWith('image/')) return 'image';
  if (mimetype.startsWith('video/')) return 'video';
  if (mimetype.startsWith('audio/')) return 'audio';
  if (mimetype === 'application/pdf') return 'pdf';
  if (mimetype.startsWith('text/')) return 'text';
  return 'file';
}

/** Egy Storage-mappa fájljai aláírt (ideiglenes) linkkel, név szerint rendezve. */
export async function listFolder(sb, bucketName, folder) {
  const { data, error } = await sb.storage
    .from(bucketName)
    .list(folder, { limit: 100, sortBy: { column: 'name', order: 'asc' } });
  if (error) throw error;

  const files = (data || []).filter(
    (f) => f.id && !f.name.startsWith('.') // almappák és .emptyFolderPlaceholder kihagyása
  );
  if (files.length === 0) return [];

  const paths = files.map((f) => join(folder, f.name));
  const { data: signed, error: signErr } = await sb.storage
    .from(bucketName)
    .createSignedUrls(paths, SIGNED_URL_SECONDS);
  if (signErr) throw signErr;

  return files.map((f, i) => ({
    name: f.name,
    kind: kindOf(f.name, f.metadata?.mimetype),
    url: signed[i]?.signedUrl,
    updatedAt: f.updated_at || f.created_at || null,
  }));
}

export const dayFolder = (day) => join(ADVENT_FOLDER(), `December${day}`);
export const dataFolder = () => DATA_FOLDER();

/** Egy nap fájljai az Advent bucketből. */
export const listDay = (sb, day) => listFolder(sb, adventBucket(), dayFolder(day));

/** Az Adatkezelési Tájékoztató fájlja a Data bucketből. */
export async function privacyFile(sb) {
  const files = await listFolder(sb, dataBucket(), dataFolder());
  const wanted = (process.env.PRIVACY_FILE || '').trim();
  return (
    (wanted && files.find((f) => f.name === wanted)) ||
    files.find((f) => /adatkezel|privacy|tajekoztato|tájékoztató/i.test(f.name)) ||
    files.find((f) => f.kind === 'pdf') ||
    files[0] ||
    null
  );
}

export function fail(res, status, message) {
  res.setHeader('Cache-Control', 'no-store');
  return res.status(status).json({ error: message });
}
