/// Next.js sunucu proxy ayarları.
///
/// GÜVENLİK: Mobil uygulama ASLA doğrudan yapay zeka servislerine bağlanmaz ve
/// istemci tarafında gizli servis anahtarı bulundurmaz. Tüm AI analizleri
/// `/web/app/api/analyze-meal/route.ts` sunucu rotası üzerinden yapılır.
///
/// Çalıştırma örneği:
///   flutter run --dart-define=ANALYZE_API_BASE_URL=http://192.168.1.20:3000
/// (Android emülatörde yerel Next.js için: http://10.0.2.2:3000)
class ApiConfig {
  static const String baseUrl = String.fromEnvironment(
    'ANALYZE_API_BASE_URL',
    defaultValue: 'http://localhost:3000',
  );

  static Uri get analyzeMealUri {
    final normalized =
        baseUrl.endsWith('/') ? baseUrl.substring(0, baseUrl.length - 1) : baseUrl;
    return Uri.parse('$normalized/api/analyze-meal');
  }
}
