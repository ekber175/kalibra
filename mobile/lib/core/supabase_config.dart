/// Supabase bağlantı ayarları.
/// Alternatif: --dart-define=SUPABASE_URL=... --dart-define=SUPABASE_ANON_KEY=...
class SupabaseConfig {
  static const String supabaseUrl = String.fromEnvironment(
    'SUPABASE_URL',
    defaultValue: 'https://amyohcmdejbtkgutfbyd.supabase.co',
  );

  static const String supabaseAnonKey = String.fromEnvironment(
    'SUPABASE_ANON_KEY',
    defaultValue: 'sb_publishable_k7KdNvAgtipdqoz-0GLvgw_G2uGlaAo',
  );
}
