import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import '../../core/api.dart';
import '../../core/format.dart';
import '../../core/labels.dart';
import '../../core/state.dart';
import '../../core/theme.dart';
import '../../core/ui.dart';
import '../home.dart';
import 'book.dart';

String logbookPath(Map vehicle) => '/vehicles/${vehicle['id']}/logbook';

class LogbookTab extends ConsumerWidget {
  const LogbookTab({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final vehicle = ref.watch(vehicleProvider);
    if (vehicle == null) return const NoVehicle();
    final path = logbookPath(vehicle);
    final data = ref.watch(dataProvider(path));
    return SafeArea(
      bottom: false,
      child: RefreshIndicator(
        color: context.c.accent,
        backgroundColor: context.c.surface,
        onRefresh: () => ref.refresh(dataProvider(path).future).then((_) {}, onError: (_) {}),
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.fromLTRB(gutter, 14, gutter, 28),
          children: [
            Semantics(
              header: true,
              label: context.t('Logbook', 'السجل'),
              child: Text(ltr('${vehicle['sterzoId']}'), textAlign: TextAlign.center, style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600, letterSpacing: .6)),
            ),
            const Gap(14),
            ...loaded(context, data, () => ref.invalidate(dataProvider(path)), (d) => _content(context, d)),
          ],
        ),
      ),
    );
  }

  List<Widget> _content(BuildContext context, Json d) {
    final chapters = (d['chapters'] as List).cast<Map>();
    return [
      Directionality(
        textDirection: TextDirection.ltr,
        child: Row(
          children: [
            Expanded(child: BookCover(data: d)),
            SizedBox(
              width: 40,
              child: AspectRatio(
                aspectRatio: 40 / 330,
                child: ExcludeSemantics(
                  child: Column(
                    children: [
                      for (final ch in chapters)
                        Expanded(
                          child: InkWell(
                            onTap: () => context.push('/logbook/chapter/${ch['code']}'),
                            child: Center(child: Text('${ch['code']}', style: TextStyle(fontSize: 12, color: context.c.textSecondary, fontWeight: FontWeight.w500))),
                          ),
                        ),
                    ],
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
      const Gap(10),
      for (final (i, ch) in chapters.indexed)
        RowItem(
          icon: chapterIcons[i],
          title: '${ch['code']}   ${context.pick(ch['title'], ch['titleAr'])}',
          subtitle: context.pick(ch['subtitle'], ch['subtitleAr']),
          onTap: () => context.push('/logbook/chapter/${ch['code']}'),
        ),
    ];
  }
}

/// A tab that needs a vehicle, before one is linked or while the garage loads.
class NoVehicle extends ConsumerWidget {
  const NoVehicle({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final garage = ref.watch(dataProvider('/garage'));
    return SafeArea(
      child: ListView(
        padding: const EdgeInsets.only(bottom: 28),
        children: [
          const BrandHeader(),
          Padding(
            padding: const EdgeInsets.all(gutter),
            child: Column(
              children: loaded(
                context,
                garage,
                () => ref.invalidate(dataProvider('/garage')),
                (_) => [
                  EmptyState(
                    icon: LucideIcons.car,
                    title: context.t('No vehicle is linked to your account yet.', 'لا توجد سيارة مرتبطة بحسابك حتى الآن.'),
                    action: context.t('Contact support', 'تواصل مع الدعم'),
                    onAction: () => context.push('/support'),
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}
