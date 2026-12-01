// Nyilvános beállítások a böngészőnek: Supabase URL, anon kulcs és hogy hányadik ablakig lehet nyitni.
import { openUpTo, todayDay, fail, supabaseUrl as getSupabaseUrl } from './_lib.js';

export default function handler(req, res) {
  const supabaseUrl = getSupabaseUrl();
  const supabaseAnonKey = (process.env.SUPABASE_ANON_KEY || '').trim();
  if (!supabaseUrl || !supabaseAnonKey) {
    return fail(res, 500, 'A szerver nincs beállítva (SUPABASE_URL / SUPABASE_ANON_KEY).');
  }
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({
    supabaseUrl,
    supabaseAnonKey,
    // Cloudflare Turnstile nyilvános kulcsa; ha nincs megadva, a CAPTCHA ki van kapcsolva
    turnstileSiteKey: (process.env.TURNSTILE_SITE_KEY || '').trim() || null,
    openUpTo: openUpTo(),
    todayDay: todayDay(),
  });
}
