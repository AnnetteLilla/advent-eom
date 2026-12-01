// Az Adatkezelési Tájékoztató a privát bucket Data mappájából.
//   /api/privacy           -> JSON { name, version } (a hozzájárulás verziójának rögzítéséhez)
//   /api/privacy?open=1    -> átirányítás a fájl friss, ideiglenes linkjére
import { adminClient, privacyFile, fail } from './_lib.js';

export default async function handler(req, res) {
  try {
    const file = await privacyFile(adminClient());
    if (!file) return fail(res, 404, 'Az Adatkezelési Tájékoztató nem található.');

    if (req.query.open) {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Location', file.url);
      return res.status(302).end();
    }
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({
      name: file.name,
      version: `${file.name}@${file.updatedAt || 'ismeretlen'}`,
    });
  } catch (err) {
    console.error('privacy error', err);
    return fail(res, 500, 'Nem sikerült betölteni az Adatkezelési Tájékoztatót.');
  }
}
