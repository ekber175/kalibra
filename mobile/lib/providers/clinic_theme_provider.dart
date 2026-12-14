import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';

class ClinicThemeProvider extends ChangeNotifier {
  static const Color _defaultPrimary = Color(0xFF1F2937);
  static const Color _defaultSecondary = Color(0xFF6B7280);

  String? clinicId;
  String? clinicName;
  String? logoUrl;
  Color primaryColor = _defaultPrimary;
  Color secondaryColor = _defaultSecondary;

  bool get isClinicLoaded => clinicId != null;

  ThemeData _theme = _buildTheme(_defaultPrimary, _defaultSecondary);
  ThemeData get theme => _theme;

  /// "#10B981" / "10B981" -> Color. Geçersizse [fallback] döner.
  static Color hexToColor(String? hex, Color fallback) {
    if (hex == null) return fallback;
    var h = hex.trim().replaceAll('#', '');
    if (h.length == 6) h = 'FF$h';
    if (h.length != 8) return fallback;
    final v = int.tryParse(h, radix: 16);
    return v == null ? fallback : Color(v);
  }

  /// `get_clinic_by_code` RPC satırını alır ve temayı günceller.
  void setClinic(Map<String, dynamic> data) {
    clinicId = data['id'] as String?;
    clinicName = data['name'] as String?;
    logoUrl = data['logo_url'] as String?;
    primaryColor = hexToColor(data['primary_color'] as String?, _defaultPrimary);
    secondaryColor =
        hexToColor(data['secondary_color'] as String?, _defaultSecondary);
    _theme = _buildTheme(primaryColor, secondaryColor);
    notifyListeners();
  }

  void reset() {
    clinicId = null;
    clinicName = null;
    logoUrl = null;
    primaryColor = _defaultPrimary;
    secondaryColor = _defaultSecondary;
    _theme = _buildTheme(_defaultPrimary, _defaultSecondary);
    notifyListeners();
  }

  static ThemeData _buildTheme(Color primary, Color secondary) {
    final scheme = ColorScheme.fromSeed(
      seedColor: primary,
      primary: primary,
      secondary: secondary,
      brightness: Brightness.light,
    );
    final base = ThemeData(useMaterial3: true, colorScheme: scheme);
    return base.copyWith(
      scaffoldBackgroundColor: const Color(0xFFF9FAFB),
      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          backgroundColor: primary,
          foregroundColor: ThemeData.estimateBrightnessForColor(primary) ==
                  Brightness.dark
              ? Colors.white
              : Colors.black,
          minimumSize: const Size.fromHeight(56),
          shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(16)),
          textStyle:
              GoogleFonts.inter(fontSize: 16, fontWeight: FontWeight.w600),
        ),
      ),
    );
  }
}
