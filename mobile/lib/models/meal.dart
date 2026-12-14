class Meal {
  final String id;
  final String mealType;
  final String dishName;
  final int calories;
  final int protein;
  final int carbs;
  final int fat;
  final DateTime createdAt;

  const Meal({
    required this.id,
    required this.mealType,
    required this.dishName,
    required this.calories,
    required this.protein,
    required this.carbs,
    required this.fat,
    required this.createdAt,
  });

  factory Meal.fromMap(Map<String, dynamic> m) {
    final raw = m['ai_analysis_raw'];
    final name = raw is Map ? raw['dish_name']?.toString() : null;
    return Meal(
      id: m['id'] as String,
      mealType: (m['meal_type'] ?? '') as String,
      dishName: (name == null || name.isEmpty) ? 'Öğün' : name,
      calories: (m['total_calories'] ?? 0) as int,
      protein: (m['protein'] ?? 0) as int,
      carbs: (m['carbs'] ?? 0) as int,
      fat: (m['fat'] ?? 0) as int,
      createdAt: DateTime.parse(m['created_at'] as String).toLocal(),
    );
  }
}

class MacroTargets {
  final int calories;
  final int protein;
  final int carbs;
  final int fat;
  const MacroTargets(
      {required this.calories,
      required this.protein,
      required this.carbs,
      required this.fat});

  /// Danışan satırı okunamazsa kullanılan varsayılan hedefler.
  static const fallback =
      MacroTargets(calories: 2100, protein: 140, carbs: 220, fat: 65);

  factory MacroTargets.fromMap(Map<String, dynamic> m) => MacroTargets(
        calories: (m['target_calories'] as int?) ?? fallback.calories,
        protein: (m['target_protein'] as int?) ?? fallback.protein,
        carbs: (m['target_carbs'] as int?) ?? fallback.carbs,
        fat: (m['target_fat'] as int?) ?? fallback.fat,
      );
}
