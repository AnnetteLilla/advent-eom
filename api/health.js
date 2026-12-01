// Beállítás-ellenőrzés. Titkot nem ad vissza: csak a kulcs típusát, a bucket létezését
// és a mappák nevét / fájlok számát.
import { adminClient, supabaseUrl, adventBucket, dataBucket, dataFolder, dayFolder, privacyFile, openUpTo } from './_lib.js';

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
  const out = {
    supabaseUrl: supabaseUrl() || 'hiányzik',
    serviceKey: keyType((process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim()),
    anonKeySet: !!(process.env.SUPABASE_ANON_KEY || '').trim(),
    adventBucket: adventBucket(),
    dataBucket: dataBucket(),
    adventYear: process.env.ADVENT_YEAR || '(nincs megadva)',
    testDate: process.env.ADVENT_TEST_DATE || null,
    openUpTo: openUpTo(),
  };
  const names = (list) => list.map((f) => (f.id ? f.name : `${f.name}/`));
  try {
    const sb = adminClient();
    const { data: buckets, error: bErr } = await sb.storage.listBuckets();
    out.bucketsVisible = bErr ? `hiba: ${bErr.message}` : buckets.map((b) => `${b.name}${b.public ? ' (public)' : ' (private)'}`);

    const days = {};
    for (let d = 1; d <= 24; d++) {
      const { data, error } = await sb.storage.from(adventBucket()).list(dayFolder(d), { limit: 100 });
      days[`December${d}`] = error ? `hiba: ${error.message}` : names(data).filter((n) => !n.startsWith('.')).length;
    }
    out.filesPerDay = days;

    const { data: dataFiles, error: dErr } = await sb.storage.from(dataBucket()).list(dataFolder(), { limit: 100 });
    out.dataBucketFiles = dErr ? `hiba: ${dErr.message}` : names(dataFiles);
    out.privacyFile = (await privacyFile(sb))?.name || null;
  } catch (err) {
    out.error = err.message;
  }
  res.status(200).json(out);
}
