// IDEIGLENES ellenőrző végpont: /api/check?day=3
// Egy napi mappa fájljainak adatai (név, típus, méret) és mp4 esetén a kódolás.
// Tartalmat és linket nem ad vissza. Ellenőrzés után törlendő.
import { adminClient, adventBucket, dayFolder, listDay, TOTAL_DAYS } from './_lib.js';

function mp4Info(buf) {
  const s = buf.toString('latin1');
  const video = ['avc1', 'avc3', 'hvc1', 'hev1', 'av01', 'vp09'].filter((c) => s.includes(c));
  const audio = ['mp4a', 'ac-3', 'ec-3', 'Opus'].filter((c) => s.includes(c));
  const moov = s.indexOf('moov');
  const mdat = s.indexOf('mdat');
  const h264 = video.some((c) => c.startsWith('avc'));
  const hevc = video.some((c) => c === 'hvc1' || c === 'hev1');
  return {
    videoCodec: video.join(', ') || 'ismeretlen',
    audioCodec: audio.join(', ') || 'nincs / ismeretlen',
    browserSupport: h264
      ? 'jó: H.264, minden böngészőben lejátszható'
      : hevc
      ? 'KOCKÁZATOS: HEVC/H.265, Windows Chrome/Firefox alatt sokszor nem játszható le'
      : 'ellenőrizendő',
    fastStart: moov >= 0 && mdat >= 0 ? (moov < mdat ? 'igen (gyorsan indul)' : 'nem (a lejátszás csak a teljes letöltés után indulhat)') : 'ismeretlen',
  };
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const day = Number(req.query.day || 3);
  if (!Number.isInteger(day) || day < 1 || day > TOTAL_DAYS) return res.status(400).json({ error: 'Érvénytelen nap.' });

  try {
    const sb = adminClient();
    const folder = dayFolder(day);
    const { data: raw, error } = await sb.storage.from(adventBucket()).list(folder, { limit: 100 });
    if (error) throw error;

    const files = await listDay(sb, day); // ugyanaz a lista, amit a felhasználó is kap
    const out = [];
    for (const f of files) {
      const meta = raw.find((r) => r.name === f.name)?.metadata || {};
      const item = {
        name: f.name,
        detectedAs: f.kind,
        mimetype: meta.mimetype || null,
        sizeMB: meta.size ? +(meta.size / 1024 / 1024).toFixed(1) : null,
      };
      if (f.kind === 'video') {
        const r = await fetch(f.url);
        item.downloadStatus = r.status;
        if (r.ok) Object.assign(item, mp4Info(Buffer.from(await r.arrayBuffer())));
      }
      out.push(item);
    }
    const skipped = raw.filter((r) => !files.some((f) => f.name === r.name)).map((r) => (r.id ? r.name : `${r.name}/ (almappa – nem jelenik meg)`));
    res.status(200).json({ bucket: adventBucket(), folder, files: out, notShown: skipped });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}
