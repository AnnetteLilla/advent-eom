// Nyilvános beállítások a böngészőnek: Supabase URL, anon kulcs és hogy hányadik ablakig lehet nyitni.
import { openUpTo, todayDay, fail } from './_lib.js';

export default function handler(req, res) {
  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseAnonKey = process.env.SUPABASE_ANON_KEY;
  if (!supabaseUrl || !supabaseAnonKey) {
    return fail(res, 500, 'A szerver nincs beállítva (SUPABASE_URL / SUPABASE_ANON_KEY).');
  }
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({
    supabaseUrl,
    supabaseAnonKey,
    openUpTo: openUpTo(),
    todayDay: todayDay(),
  });
}
