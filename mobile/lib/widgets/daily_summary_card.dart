import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';

import '../models/meal.dart';

class DailySummaryCard extends StatelessWidget {
  final MacroTargets targets;
  final int calories;
  final int protein;
  final int carbs;
  final int fat;
  final Color primary;
  final Color secondary;

  const DailySummaryCard({
    super.key,
    required this.targets,
    required this.calories,
    required this.protein,
    required this.carbs,
    required this.fat,
    required this.primary,
    required this.secondary,
  });

  @override
  Widget build(BuildContext context) {
    final remaining = targets.calories - calories;
    final over = remaining < 0;
    final progress = targets.calories == 0
        ? 0.0
        : (calories / targets.calories).clamp(0.0, 1.0);

    return Container(
      padding: const EdgeInsets.all(20),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(24),
        boxShadow: [
          BoxShadow(
              color: Colors.black.withValues(alpha: 0.06),
              blurRadius: 24,
              offset: const Offset(0, 8)),
        ],
      ),
      child: Column(
        children: [
          Row(
            children: [
              SizedBox(
                width: 120,
                height: 120,
                child: Stack(
                  alignment: Alignment.center,
                  children: [
                    SizedBox.expand(
                      child: CircularProgressIndicator(
                        value: progress,
                        strokeWidth: 11,
                        strokeCap: StrokeCap.round,
                        backgroundColor: primary.withValues(alpha: 0.12),
                        color: over ? const Color(0xFFEF4444) : primary,
                      ),
                    ),
                    Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Text('${remaining.abs()}',
                            style: GoogleFonts.inter(
                                fontSize: 26, fontWeight: FontWeight.w800)),
                        Text(over ? 'kcal fazla' : 'kcal kaldı',
                            style: TextStyle(
                                fontSize: 12, color: Colors.grey.shade600)),
                      ],
                    ),
                  ],
                ),
              ),
              const SizedBox(width: 20),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    _stat('Alınan', '$calories kcal'),
                    const SizedBox(height: 12),
                    _stat('Hedef', '${targets.calories} kcal'),
                  ],
                ),
              ),
            ],
          ),
          const SizedBox(height: 20),
          _bar('Protein', protein, targets.protein, const Color(0xFF3B82F6)),
          const SizedBox(height: 12),
          _bar('Karbonhidrat', carbs, targets.carbs, const Color(0xFFF59E0B)),
          const SizedBox(height: 12),
          _bar('Yağ', fat, targets.fat, secondary),
        ],
      ),
    );
  }

  Widget _stat(String label, String value) => Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(label,
              style: TextStyle(fontSize: 12, color: Colors.grey.shade600)),
          Text(value,
              style: GoogleFonts.inter(
                  fontSize: 18, fontWeight: FontWeight.w700)),
        ],
      );

  Widget _bar(String label, int value, int target, Color color) {
    final p = target == 0 ? 0.0 : (value / target).clamp(0.0, 1.0);
    return Column(
      children: [
        Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            Text(label,
                style:
                    GoogleFonts.inter(fontSize: 13, fontWeight: FontWeight.w600)),
            Text('$value / $target g',
                style: TextStyle(fontSize: 12, color: Colors.grey.shade600)),
          ],
        ),
        const SizedBox(height: 6),
        ClipRRect(
          borderRadius: BorderRadius.circular(6),
          child: LinearProgressIndicator(
            value: p,
            minHeight: 8,
            backgroundColor: color.withValues(alpha: 0.15),
            color: color,
          ),
        ),
      ],
    );
  }
}
