import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:image_picker/image_picker.dart';
import 'package:provider/provider.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import '../providers/clinic_theme_provider.dart';
import '../services/nutrition_ai_service.dart';

/// Zorunlu CDSS uyarısı (web panel ile aynı içerik).
const String kCdssDisclaimer =
    'Bu değerler yapay zeka destekli tahmini besin alımıdır ve tıbbi tanı '
    'koymaz. Kesin değerlendirme ve takviye kararları yalnızca biyokimya '
    '(kan tahlili) sonuçları ve uzman diyetisyen/hekim görüşü ile verilir.';

/// Auth henüz yokken kullanılan, schema.sql'deki test danışanı.
/// Aşama 4'te gerçek kimlikle (auth.uid()) değiştirilecek.
const String kDemoClientId = 'b2c3d4e5-f6a7-8b9c-0d1e-2f3a4b5c6d7e';

class AddMealScreen extends StatefulWidget {
  const AddMealScreen({super.key});

  @override
  State<AddMealScreen> createState() => _AddMealScreenState();
}

class _AddMealScreenState extends State<AddMealScreen> {
  final _picker = ImagePicker();
  final _service = NutritionAiService();

  Uint8List? _imageBytes;
  String _mimeType = 'image/jpeg';
  MealAnalysisResult? _result;
  String _mealType = 'öğle';
  bool _analyzing = false;
  bool _saving = false;
  String? _error;

  static const _mealTypes = ['sabah', 'öğle', 'akşam', 'ara'];

  @override
  void initState() {
    super.initState();
    final h = DateTime.now().hour;
    _mealType = h < 11 ? 'sabah' : (h < 16 ? 'öğle' : (h < 21 ? 'akşam' : 'ara'));
  }

  Future<void> _pick(ImageSource source) async {
    try {
      final file = await _picker.pickImage(
          source: source, maxWidth: 1280, imageQuality: 80);
      if (file == null) return;
      final bytes = await file.readAsBytes();
      setState(() {
        _imageBytes = bytes;
        _mimeType = file.mimeType ?? 'image/jpeg';
        _result = null;
        _error = null;
      });
    } catch (_) {
      setState(() => _error = 'Fotoğraf alınamadı. İzinleri kontrol edin.');
    }
  }

  Future<void> _analyze() async {
    if (_imageBytes == null) return;
    setState(() {
      _analyzing = true;
      _error = null;
    });
    try {
      final clinicId = context.read<ClinicThemeProvider>().clinicId ?? '';
      final accessToken =
          Supabase.instance.client.auth.currentSession?.accessToken;
      final r = await _service.analyze(
        _imageBytes!,
        clinicId: clinicId,
        mimeType: _mimeType,
        mealType: _mealType,
        accessToken: accessToken,
      );
      if (mounted) setState(() => _result = r);
    } on NutritionAiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _analyzing = false);
    }
  }

  Future<void> _save() async {
    final r = _result;
    if (r == null) return;
    setState(() {
      _saving = true;
      _error = null;
    });
    try {
      final client = Supabase.instance.client;
      final clientId = client.auth.currentUser?.id ?? kDemoClientId;
      await client.from('meals').insert({
        'client_id': clientId,
        'ai_analysis_raw': r.raw,
        'total_calories': r.calories,
        'protein': r.protein,
        'carbs': r.carbs,
        'fat': r.fat,
        'meal_type': _mealType,
        'ai_kcal_min': r.aiKcalMin,
        'ai_kcal_max': r.aiKcalMax,
        'ai_confidence_score': r.aiConfidenceScore,
        'ai_uncertainty_reason': r.aiUncertaintyReason,
        'estimated_micronutrients': r.estimatedMicronutrients,
        'review_status': 'pending_review',
      });
      if (!mounted) return;
      ScaffoldMessenger.of(context)
          .showSnackBar(const SnackBar(content: Text('Öğün kaydedildi')));
      Navigator.of(context).pop(true);
    } on PostgrestException catch (e) {
      setState(() => _error = 'Kaydedilemedi: ${e.message}');
    } catch (_) {
      setState(() => _error = 'Kaydedilemedi. Bağlantınızı kontrol edin.');
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return Scaffold(
      appBar: AppBar(
        title: Text('Öğün Ekle',
            style: GoogleFonts.inter(fontWeight: FontWeight.w700)),
        backgroundColor: Colors.transparent,
        elevation: 0,
      ),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(20),
          children: [
            _preview(scheme),
            const SizedBox(height: 16),
            Row(children: [
              Expanded(
                child: OutlinedButton.icon(
                  onPressed: _analyzing ? null : () => _pick(ImageSource.camera),
                  icon: const Icon(Icons.photo_camera_outlined),
                  label: const Text('Kamera'),
                  style: _outlined(),
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: OutlinedButton.icon(
                  onPressed:
                      _analyzing ? null : () => _pick(ImageSource.gallery),
                  icon: const Icon(Icons.photo_library_outlined),
                  label: const Text('Galeri'),
                  style: _outlined(),
                ),
              ),
            ]),
            const SizedBox(height: 16),
            Wrap(
              spacing: 8,
              children: [
                for (final t in _mealTypes)
                  ChoiceChip(
                    label: Text(t[0].toUpperCase() + t.substring(1)),
                    selected: _mealType == t,
                    onSelected: (_) => setState(() => _mealType = t),
                  ),
              ],
            ),
            const SizedBox(height: 20),
            FilledButton.icon(
              onPressed:
                  (_imageBytes == null || _analyzing || _saving) ? null : _analyze,
              icon: const Icon(Icons.auto_awesome),
              label: const Text('Yapay Zeka ile Analiz Et'),
            ),
            if (_error != null) ...[
              const SizedBox(height: 16),
              Container(
                padding: const EdgeInsets.all(14),
                decoration: BoxDecoration(
                  color: const Color(0xFFFEF2F2),
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(color: const Color(0xFFFECACA)),
                ),
                child: Text(_error!,
                    style: const TextStyle(color: Color(0xFFB91C1C))),
              ),
            ],
            AnimatedSwitcher(
              duration: const Duration(milliseconds: 300),
              child: _result == null ? const SizedBox.shrink() : _resultView(scheme),
            ),
          ],
        ),
      ),
    );
  }

  ButtonStyle _outlined() => OutlinedButton.styleFrom(
        minimumSize: const Size.fromHeight(52),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
      );

  Widget _preview(ColorScheme scheme) {
    return AspectRatio(
      aspectRatio: 4 / 3,
      child: ClipRRect(
        borderRadius: BorderRadius.circular(24),
        child: Stack(
          fit: StackFit.expand,
          children: [
            if (_imageBytes != null)
              Image.memory(_imageBytes!, fit: BoxFit.cover)
            else
              Container(
                color: scheme.primary.withValues(alpha: 0.08),
                child: Column(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    Icon(Icons.restaurant_rounded,
                        size: 48, color: scheme.primary),
                    const SizedBox(height: 8),
                    Text('Tabağınızın fotoğrafını ekleyin',
                        style: TextStyle(color: Colors.grey.shade600)),
                  ],
                ),
              ),
            if (_analyzing)
              Container(
                color: Colors.black54,
                child: Column(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    const SizedBox(
                        width: 44,
                        height: 44,
                        child: CircularProgressIndicator(
                            color: Colors.white, strokeWidth: 3)),
                    const SizedBox(height: 16),
                    Text('Tabağınız analiz ediliyor...',
                        style: GoogleFonts.inter(
                            color: Colors.white, fontWeight: FontWeight.w600)),
                  ],
                ),
              ),
          ],
        ),
      ),
    );
  }

  Widget _resultView(ColorScheme scheme) {
    final r = _result!;
    return Column(
      key: const ValueKey('result'),
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const SizedBox(height: 24),
        Text(r.dishName,
            style: GoogleFonts.inter(fontSize: 20, fontWeight: FontWeight.w700)),
        const SizedBox(height: 4),
        Text(r.portionEstimate, style: TextStyle(color: Colors.grey.shade600)),
        const SizedBox(height: 16),
        Container(
          padding: const EdgeInsets.all(20),
          decoration: BoxDecoration(
            gradient: LinearGradient(
                colors: [scheme.primary, scheme.secondary]),
            borderRadius: BorderRadius.circular(20),
          ),
          child: Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text(r.hasRange ? 'Tahmini Kalori Aralığı' : 'Tahmini Kalori',
                  style: GoogleFonts.inter(
                      color: scheme.onPrimary, fontWeight: FontWeight.w500)),
              Text(
                  r.hasRange
                      ? '${r.aiKcalMin}–${r.aiKcalMax} kcal'
                      : '${r.calories} kcal',
                  style: GoogleFonts.inter(
                      color: scheme.onPrimary,
                      fontSize: 26,
                      fontWeight: FontWeight.w800)),
            ],
          ),
        ),
        const SizedBox(height: 12),
        Row(children: [
          _macro('Protein', r.protein, const Color(0xFF3B82F6)),
          const SizedBox(width: 10),
          _macro('Karbonhidrat', r.carbs, const Color(0xFFF59E0B)),
          const SizedBox(width: 10),
          _macro('Yağ', r.fat, const Color(0xFFEF4444)),
        ]),
        if (r.notes.isNotEmpty) ...[
          const SizedBox(height: 12),
          Container(
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(
              color: Colors.white,
              borderRadius: BorderRadius.circular(14),
              border: Border.all(color: Colors.grey.shade200),
            ),
            child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Icon(Icons.lightbulb_outline, color: scheme.primary, size: 20),
              const SizedBox(width: 10),
              Expanded(child: Text(r.notes)),
            ]),
          ),
        ],
        if (r.aiUncertaintyReason != null) ...[
          const SizedBox(height: 12),
          Text('Belirsizlik: ${r.aiUncertaintyReason}',
              style: TextStyle(fontSize: 12, color: Colors.amber.shade900)),
        ],
        const SizedBox(height: 12),
        Container(
          padding: const EdgeInsets.all(12),
          decoration: BoxDecoration(
            color: const Color(0xFFF1F5F9),
            borderRadius: BorderRadius.circular(12),
            border: Border.all(color: const Color(0xFFCBD5E1)),
          ),
          child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            const Icon(Icons.info_outline, size: 18, color: Color(0xFF475569)),
            const SizedBox(width: 8),
            const Expanded(
              child: Text(
                'AI Tahmini · Diyetisyen Onayı Bekliyor. $kCdssDisclaimer',
                style: TextStyle(fontSize: 12, color: Color(0xFF334155)),
              ),
            ),
          ]),
        ),
        const SizedBox(height: 20),
        FilledButton(
          onPressed: _saving ? null : _save,
          child: _saving
              ? const SizedBox(
                  height: 22,
                  width: 22,
                  child: CircularProgressIndicator(
                      strokeWidth: 2.5, color: Colors.white))
              : const Text('Öğünü Kaydet'),
        ),
        const SizedBox(height: 24),
      ],
    );
  }

  Widget _macro(String label, int grams, Color color) {
    return Expanded(
      child: Container(
        padding: const EdgeInsets.symmetric(vertical: 16),
        decoration: BoxDecoration(
          color: color.withValues(alpha: 0.1),
          borderRadius: BorderRadius.circular(16),
        ),
        child: Column(children: [
          Text('${grams}g',
              style: GoogleFonts.inter(
                  fontSize: 20, fontWeight: FontWeight.w800, color: color)),
          const SizedBox(height: 2),
          Text(label, style: TextStyle(fontSize: 12, color: Colors.grey.shade700)),
        ]),
      ),
    );
  }
}
