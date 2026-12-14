import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';

import '../models/meal.dart';

class MealCard extends StatelessWidget {
  final Meal meal;
  final Color accent;
  const MealCard({super.key, required this.meal, required this.accent});

  String get _typeLabel => meal.mealType.isEmpty
      ? 'Öğün'
      : meal.mealType[0].toUpperCase() + meal.mealType.substring(1);

  IconData get _icon => switch (meal.mealType) {
        'sabah' => Icons.wb_sunny_outlined,
        'öğle' => Icons.lunch_dining_outlined,
        'akşam' => Icons.nights_stay_outlined,
        _ => Icons.cookie_outlined,
      };

  @override
  Widget build(BuildContext context) {
    final t = meal.createdAt;
    final time =
        '${t.hour.toString().padLeft(2, '0')}:${t.minute.toString().padLeft(2, '0')}';
    return Container(
      margin: const EdgeInsets.only(bottom: 12),
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: Colors.grey.shade200),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Container(
            padding: const EdgeInsets.all(10),
            decoration: BoxDecoration(
              color: accent.withValues(alpha: 0.12),
              borderRadius: BorderRadius.circular(14),
            ),
            child: Icon(_icon, color: accent),
          ),
          const SizedBox(width: 14),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Text(_typeLabel,
                        style: GoogleFonts.inter(
                            fontSize: 12,
                            fontWeight: FontWeight.w700,
                            color: accent)),
                    const Spacer(),
                    Text(time,
                        style: TextStyle(
                            fontSize: 12, color: Colors.grey.shade600)),
                  ],
                ),
                const SizedBox(height: 4),
                Text(meal.dishName,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: GoogleFonts.inter(
                        fontSize: 15, fontWeight: FontWeight.w600)),
                const SizedBox(height: 8),
                Wrap(
                  spacing: 12,
                  runSpacing: 4,
                  children: [
                    Text('${meal.calories} kcal',
                        style: GoogleFonts.inter(
                            fontSize: 13, fontWeight: FontWeight.w700)),
                    _m('P', meal.protein),
                    _m('K', meal.carbs),
                    _m('Y', meal.fat),
                  ],
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _m(String l, int g) => Text('$l ${g}g',
      style: TextStyle(fontSize: 13, color: Colors.grey.shade700));
}
