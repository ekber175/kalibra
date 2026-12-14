import 'dart:convert';
import 'dart:typed_data';

import 'package:http/http.dart' as http;

import '../core/api_config.dart';

/// Next.js `/api/analyze-meal` proxy yanıtından üretilen HITL analiz sonucu.
/// Değerler yapay zeka TAHMİNİDİR; diyetisyen onayı ile kesinleşir.
class MealAnalysisResult {
  final String dishName;
  final String portionEstimate;
  final int calories;
  final int protein;
  final int carbs;
  final int fat;
  final String notes;
  final int? aiKcalMin;
  final int? aiKcalMax;
  final double? aiConfidenceScore;
  final String? aiUncertaintyReason;
  final Map<String, num>? estimatedMicronutrients;

  /// `meals.ai_analysis_raw` kolonuna yazılacak PII'sız özet.
  final Map<String, dynamic> raw;

  const MealAnalysisResult({
    required this.dishName,
    required this.portionEstimate,
    required this.calories,
    required this.protein,
    required this.carbs,
    required this.fat,
    required this.notes,
    required this.raw,
    this.aiKcalMin,
    this.aiKcalMax,
    this.aiConfidenceScore,
    this.aiUncertaintyReason,
    this.estimatedMicronutrients,
  });

  bool get hasRange => aiKcalMin != null && aiKcalMax != null;

  static num? _toNum(dynamic v) {
    if (v is num) return v.isFinite ? v : null;
    if (v is String) return num.tryParse(v.trim());
    return null;
  }

  static int _toInt(dynamic v) => _toNum(v)?.round() ?? 0;

  static String _toStr(dynamic v, String fallback) {
    final s = v?.toString().trim() ?? '';
    return s.isEmpty ? fallback : s;
  }

  /// Proxy yanıtı: `{ analysis: {...}, total_calories: n, ... }`
  factory MealAnalysisResult.fromProxyJson(Map<String, dynamic> json) {
    final analysisRaw = json['analysis'];
    final a = analysisRaw is Map
        ? Map<String, dynamic>.from(analysisRaw)
        : <String, dynamic>{};

    final min = _toNum(a['ai_kcal_min'])?.round();
    final max = _toNum(a['ai_kcal_max'])?.round();
    final total = _toNum(json['total_calories'])?.round() ??
        ((min != null && max != null) ? ((min + max) / 2).round() : 0);

    Map<String, num>? micros;
    final microRaw = a['estimated_micronutrients'];
    if (microRaw is Map) {
      micros = {
        for (final key in const [
          'magnesium_mg',
          'iron_mg',
          'potassium_mg',
          'fiber_g'
        ])
          key: _toNum(microRaw[key]) ?? 0,
      };
    }

    final dishName = _toStr(a['dish_name'], 'Öğün');
    final portion = _toStr(a['portion_label'], '');
    final notes = _toStr(a['clinical_notes'], '');

    return MealAnalysisResult(
      dishName: dishName,
      portionEstimate: portion,
      calories: total,
      protein: _toInt(a['protein']),
      carbs: _toInt(a['carbs']),
      fat: _toInt(a['fat']),
      notes: notes,
      aiKcalMin: min,
      aiKcalMax: max,
      aiConfidenceScore: _toNum(a['ai_confidence_score'])?.toDouble(),
      aiUncertaintyReason:
          (a['ai_uncertainty_reason']?.toString().trim().isEmpty ?? true)
              ? null
              : a['ai_uncertainty_reason'].toString().trim(),
      estimatedMicronutrients: micros,
      raw: {
        'dish_name': dishName,
        'portion_estimate': portion,
        'portion_label': portion,
        'notes': notes,
        'clinical_notes': notes,
        'few_shot_examples_used': _toInt(json['few_shot_examples_used']),
      },
    );
  }
}

class NutritionAiException implements Exception {
  final String message;
  NutritionAiException(this.message);
  @override
  String toString() => message;
}

/// Öğün görselini yalnızca Next.js sunucu proxy'sine (`POST /api/analyze-meal`)
/// gönderir. Gemini anahtarı yalnızca sunucuda tutulur.
class NutritionAiService {
  final http.Client _client;
  NutritionAiService({http.Client? client}) : _client = client ?? http.Client();

  Future<MealAnalysisResult> analyze(
    Uint8List imageBytes, {
    required String clinicId,
    String mimeType = 'image/jpeg',
    String mealType = 'öğle',
    String? accessToken,
  }) async {
    if (clinicId.trim().isEmpty) {
      throw NutritionAiException(
          'Klinik bilgisi bulunamadı. Lütfen klinik kodunuzla yeniden giriş yapın.');
    }

    final http.Response res;
    try {
      res = await _client
          .post(
            ApiConfig.analyzeMealUri,
            headers: {
              'Content-Type': 'application/json',
              if (accessToken != null && accessToken.isNotEmpty)
                'Authorization': 'Bearer $accessToken',
            },
            body: jsonEncode({
              'imageBase64': base64Encode(imageBytes),
              'mimeType': mimeType,
              'mealType': mealType,
              'clinicId': clinicId,
              'saveToDb': false,
            }),
          )
          .timeout(const Duration(seconds: 60));
    } catch (_) {
      throw NutritionAiException('Bağlantı hatası. İnternetinizi kontrol edin.');
    }

    if (res.statusCode != 200) {
      throw NutritionAiException('Analiz başarısız (HTTP ${res.statusCode}).');
    }

    try {
      final decoded = jsonDecode(utf8.decode(res.bodyBytes));
      if (decoded is! Map) throw const FormatException('Geçersiz yanıt');
      return MealAnalysisResult.fromProxyJson(
          Map<String, dynamic>.from(decoded));
    } catch (_) {
      throw NutritionAiException('Yapay zeka yanıtı okunamadı. Tekrar deneyin.');
    }
  }
}
