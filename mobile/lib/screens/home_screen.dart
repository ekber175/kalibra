import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:provider/provider.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import '../models/meal.dart';
import '../providers/clinic_theme_provider.dart';
import '../widgets/daily_summary_card.dart';
import '../widgets/meal_card.dart';
import 'access_code_screen.dart';
import 'add_meal_screen.dart';

class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key});

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  MacroTargets _targets = MacroTargets.fallback;
  List<Meal> _meals = [];
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final db = Supabase.instance.client;
      final clientId = db.auth.currentUser?.id ?? kDemoClientId;

      final now = DateTime.now();
      final startOfDay = DateTime(now.year, now.month, now.day);

      final results = await Future.wait([
        db
            .from('meals')
            .select()
            .eq('client_id', clientId)
            .gte('created_at', startOfDay.toUtc().toIso8601String())
            .lt('created_at',
                startOfDay.add(const Duration(days: 1)).toUtc().toIso8601String())
            .order('created_at', ascending: false),
        db.from('clients').select().eq('id', clientId).maybeSingle(),
      ]);

      final meals = (results[0] as List)
          .map((m) => Meal.fromMap(Map<String, dynamic>.from(m as Map)))
          .toList();
      final clientRow = results[1] as Map<String, dynamic>?;

      if (!mounted) return;
      setState(() {
        _meals = meals;
        if (clientRow != null) _targets = MacroTargets.fromMap(clientRow);
      });
    } catch (_) {
      if (mounted) {
        setState(() => _error = 'Öğünler yüklenemedi. Bağlantınızı kontrol edin.');
      }
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _openAddMeal() async {
    final saved = await Navigator.of(context).push<bool>(
      MaterialPageRoute(builder: (_) => const AddMealScreen()),
    );
    if (saved == true) _load();
  }

  int _sum(int Function(Meal) f) => _meals.fold(0, (a, m) => a + f(m));

  @override
  Widget build(BuildContext context) {
    final clinic = context.watch<ClinicThemeProvider>();
    final onPrimary =
        ThemeData.estimateBrightnessForColor(clinic.primaryColor) ==
                Brightness.dark
            ? Colors.white
            : Colors.black;

    return Scaffold(
      floatingActionButton: FloatingActionButton.extended(
        backgroundColor: clinic.primaryColor,
        foregroundColor: onPrimary,
        icon: const Icon(Icons.add),
        label: const Text('Öğün Ekle'),
        onPressed: _openAddMeal,
      ),
      body: RefreshIndicator(
        onRefresh: _load,
        child: CustomScrollView(
          physics: const AlwaysScrollableScrollPhysics(),
          slivers: [
            SliverToBoxAdapter(child: _header(clinic, onPrimary)),
            SliverPadding(
              padding: const EdgeInsets.fromLTRB(20, 20, 20, 0),
              sliver: SliverToBoxAdapter(
                child: DailySummaryCard(
                  targets: _targets,
                  calories: _sum((m) => m.calories),
                  protein: _sum((m) => m.protein),
                  carbs: _sum((m) => m.carbs),
                  fat: _sum((m) => m.fat),
                  primary: clinic.primaryColor,
                  secondary: clinic.secondaryColor,
                ),
              ),
            ),
            SliverPadding(
              padding: const EdgeInsets.fromLTRB(20, 28, 20, 8),
              sliver: SliverToBoxAdapter(
                child: Text('Bugünün Öğünleri',
                    style: GoogleFonts.inter(
                        fontSize: 18, fontWeight: FontWeight.w700)),
              ),
            ),
            ..._mealSlivers(clinic),
            const SliverToBoxAdapter(child: SizedBox(height: 100)),
          ],
        ),
      ),
    );
  }

  List<Widget> _mealSlivers(ClinicThemeProvider clinic) {
    if (_loading && _meals.isEmpty) {
      return const [
        SliverToBoxAdapter(
          child: Padding(
            padding: EdgeInsets.all(40),
            child: Center(child: CircularProgressIndicator()),
          ),
        ),
      ];
    }
    if (_error != null) {
      return [
        SliverToBoxAdapter(
          child: _message(
            icon: Icons.cloud_off_outlined,
            text: _error!,
            action: TextButton(
                onPressed: _load, child: const Text('Tekrar Dene')),
          ),
        ),
      ];
    }
    if (_meals.isEmpty) {
      return [
        SliverToBoxAdapter(
          child: _message(
            icon: Icons.restaurant_menu_rounded,
            color: clinic.primaryColor,
            text:
                'Bugün henüz öğün kaydetmediniz.\nİlk öğününüzü eklemek için + butonuna dokunun.',
          ),
        ),
      ];
    }
    return [
      SliverPadding(
        padding: const EdgeInsets.symmetric(horizontal: 20),
        sliver: SliverList.builder(
          itemCount: _meals.length,
          itemBuilder: (_, i) =>
              MealCard(meal: _meals[i], accent: clinic.primaryColor),
        ),
      ),
    ];
  }

  Widget _message(
      {required IconData icon,
      required String text,
      Color? color,
      Widget? action}) {
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 32, vertical: 32),
      child: Column(
        children: [
          Container(
            padding: const EdgeInsets.all(20),
            decoration: BoxDecoration(
              color: (color ?? Colors.grey).withValues(alpha: 0.1),
              shape: BoxShape.circle,
            ),
            child: Icon(icon, size: 36, color: color ?? Colors.grey.shade600),
          ),
          const SizedBox(height: 16),
          Text(text,
              textAlign: TextAlign.center,
              style: TextStyle(
                  fontSize: 15, height: 1.5, color: Colors.grey.shade700)),
          ?action,
        ],
      ),
    );
  }

  Widget _header(ClinicThemeProvider clinic, Color onPrimary) {
    return Container(
      width: double.infinity,
      padding: EdgeInsets.fromLTRB(
          28, MediaQuery.of(context).padding.top + 20, 20, 32),
      decoration: BoxDecoration(
        gradient: LinearGradient(
          colors: [clinic.primaryColor, clinic.secondaryColor],
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
        ),
        borderRadius:
            const BorderRadius.vertical(bottom: Radius.circular(32)),
      ),
      child: Row(
        children: [
          if (clinic.logoUrl != null && clinic.logoUrl!.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(right: 14),
              child: CircleAvatar(
                  radius: 24,
                  backgroundImage: NetworkImage(clinic.logoUrl!)),
            ),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('Hoş geldiniz',
                    style: GoogleFonts.inter(
                        color: onPrimary.withValues(alpha: 0.8),
                        fontSize: 14)),
                const SizedBox(height: 2),
                Text(clinic.clinicName ?? '',
                    style: GoogleFonts.inter(
                        color: onPrimary,
                        fontSize: 24,
                        fontWeight: FontWeight.w700)),
              ],
            ),
          ),
          IconButton(
            tooltip: 'Çıkış Yap',
            icon: Icon(Icons.logout_rounded, color: onPrimary),
            onPressed: () {
              clinic.reset();
              Navigator.of(context).pushReplacement(MaterialPageRoute(
                  builder: (_) => const AccessCodeScreen()));
            },
          ),
        ],
      ),
    );
  }
}
