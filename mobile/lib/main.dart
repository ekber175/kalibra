import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import 'core/supabase_config.dart';
import 'providers/clinic_theme_provider.dart';
import 'screens/access_code_screen.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await Supabase.initialize(
    url: SupabaseConfig.supabaseUrl,
    publishableKey: SupabaseConfig.supabaseAnonKey,
  );
  runApp(
    ChangeNotifierProvider(
      create: (_) => ClinicThemeProvider(),
      child: const DietitianApp(),
    ),
  );
}

class DietitianApp extends StatelessWidget {
  const DietitianApp({super.key});

  @override
  Widget build(BuildContext context) {
    final theme = context.watch<ClinicThemeProvider>().theme;
    return MaterialApp(
      title: 'Diyet Takip',
      debugShowCheckedModeBanner: false,
      theme: theme,
      home: const AccessCodeScreen(),
    );
  }
}
