import 'package:flutter_test/flutter_test.dart';
import 'package:dietitian_mobile/providers/clinic_theme_provider.dart';

void main() {
  test('setClinic hex rengini temaya uygular', () {
    final p = ClinicThemeProvider();
    p.setClinic({
      'id': 'x',
      'name': 'Aslan Beslenme Kliniği',
      'primary_color': '#10B981',
      'secondary_color': '#059669',
    });
    expect(p.primaryColor.toARGB32(), 0xFF10B981);
    expect(p.theme.colorScheme.primary.toARGB32(), 0xFF10B981);
  });
}
