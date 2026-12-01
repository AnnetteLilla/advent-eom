// Beállítás-ellenőrzés. Titkot nem ad vissza: csak a kulcs típusát, a bucket létezését
// és a mappák nevét / fájlok számát.
import { adminClient, supabaseUrl, dataFolder } from './_lib.js';

function keyType(key) {
  if (!key) return 'hiányzik';
  if (key.startsWith('sb_secret_')) return 'secret (jó)';
  if (key.startsWith('sb_publishable_')) return 'publishable (ROSSZ: ez a nyilvános kulcs)';
  if (key.startsWith('eyJ')) {
    try {
      const payload = JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString());
      return payload.role === 'service_role' ? 'service_role (jó)' : `JWT, szerep: ${payload.role} (ROSSZ)`;
    } catch {
      return 'JWT, nem olvasható (hibás vagy csonka kulcs?)';
    }
  }
  return 'ismeretlen formátum';
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const bucketName = (process.env.SUPABASE_BUCKET || '').trim();
  const out = {
    supabaseUrl: supabaseUrl() || 'hiányzik',
    serviceKey: keyType((process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim()),
    anonKeySet: !!(process.env.SUPABASE_ANON_KEY || '').trim(),
    bucket: bucketName || 'hiányzik',
    adventYear: process.env.ADVENT_YEAR || '(nincs megadva)',
    testDate: process.env.ADVENT_TEST_DATE || null,
  };
  try {
    const sb = adminClient();
    const { data: buckets, error: bErr } = await sb.storage.listBuckets();
    out.bucketsVisible = bErr ? `hiba: ${bErr.message}` : buckets.map((b) => `${b.name}${b.public ? ' (public)' : ' (private)'}`);
    out.bucketExists = Array.isArray(buckets) ? buckets.some((b) => b.name === bucketName) : null;

    const { data: top, error: tErr } = await sb.storage.from(bucketName).list('', { limit: 100 });
    out.topLevel = tErr ? `hiba: ${tErr.message}` : top.map((f) => (f.id ? f.name : `${f.name}/`));

    const { data: dataFiles, error: dErr } = await sb.storage.from(bucketName).list(dataFolder(), { limit: 100 });
    out.dataFolder = dErr ? `hiba: ${dErr.message}` : dataFiles.map((f) => (f.id ? f.name : `${f.name}/`));
  } catch (err) {
    out.error = err.message;
  }
  res.status(200).json(out);
}
