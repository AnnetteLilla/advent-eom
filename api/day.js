// Egy nap tartalma. Csak bejelentkezett felhasználónak, és csak az adott naptól kezdve.
import { adminClient, openUpTo, listFolder, dayFolder, fail, TOTAL_DAYS } from './_lib.js';

export default async function handler(req, res) {
  const day = Number(req.query.day);
  if (!Number.isInteger(day) || day < 1 || day > TOTAL_DAYS) {
    return fail(res, 400, 'Érvénytelen nap.');
  }

  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!token) return fail(res, 401, 'Előbb lépj be.');

  try {
    const sb = adminClient();
    const { data, error } = await sb.auth.getUser(token);
    if (error || !data?.user) return fail(res, 401, 'A belépésed lejárt, lépj be újra.');

    if (day > openUpTo()) return fail(res, 403, 'Ez az ablak még zárva van.');

    const files = await listFolder(sb, dayFolder(day));
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({ day, files });
  } catch (err) {
    console.error('day error', err);
    return fail(res, 500, 'Nem sikerült betölteni a mai tartalmat. Próbáld újra később.');
  }
}
