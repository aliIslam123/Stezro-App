import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../core/api.dart';
import '../../core/format.dart';
import '../../core/labels.dart';
import '../../core/state.dart';
import '../../core/theme.dart';
import '../../core/ui.dart';
import '../home.dart';
import '../logbook/logbook_tab.dart';
import 'waveform.dart';

String pulsePath(Map vehicle) => '/vehicles/${vehicle['id']}/pulse';

/// Where an open event leads. A check-in has its own short form.
String eventRoute(Map e) => '${e['id']}'.startsWith('chk_') ? '/pulse/check-in' : '/pulse/event/${e['id']}';

String recentRoute(Map e) => switch (e['kind']) {
      'RECORD' => '/logbook/record/${e['id']}',
      'MILEAGE' => '/logbook/mileage',
      _ => '/pulse/event/${e['id']}',
    };

String recentDetail(BuildContext context, Map e) =>
    [context.date(e['date']), if (e['mileage'] != null) context.km(e['mileage'] as num), if (e['providerName'] != null) isolate('${e['providerName']}')].join(' · ');

class PulseTab extends ConsumerWidget {
  const PulseTab({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final vehicle = ref.watch(vehicleProvider);
    if (vehicle == null) return const NoVehicle();
    final path = pulsePath(vehicle);
    final data = ref.watch(dataProvider(path));
    return DecoratedBox(
      decoration: BoxDecoration(
        gradient: RadialGradient(
          center: const Alignment(0, -.75),
          radius: 1.1,
          colors: [context.c.waveGlow.withValues(alpha: context.isDark ? .09 : .07), context.c.pulseSurface.withValues(alpha: 0)],
        ),
      ),
      child: SafeArea(
        bottom: false,
        child: RefreshIndicator(
          color: context.c.pulse,
          backgroundColor: context.c.surface,
          onRefresh: () => ref.refresh(dataProvider(path).future).then((_) {}, onError: (_) {}),
          child: ListView(
            physics: const AlwaysScrollableScrollPhysics(),
            padding: const EdgeInsets.only(bottom: 28),
            children: [
              const BrandHeader(actions: [NotificationsButton()]),
              _Wave(event: data.valueOrNull?['topEvent'] as Map?),
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: gutter),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: loaded(context, data, () => ref.invalidate(dataProvider(path)), (d) => _content(context, d)),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  List<Widget> _content(BuildContext context, Json d) {
    final c = context.c;
    final status = d['status'] as Map;
    final top = d['topEvent'] as Map?;
    final open = (d['open'] as List).cast<Map>();
    final recent = (d['recent'] as List).cast<Map>();
    final count = status['count'] as int? ?? 0;
    final conflict = d['mileageConflict'] as Map?;

    final (statement, detail) = switch (status['code']) {
      'ATTENTION' => (
          count == 1 && top != null ? context.pick(top['title'], top['titleAr']) : context.t('$count items need your attention.', '$count أمور تحتاج انتباهك.'),
          top == null ? '' : eventDetail(context, top),
        ),
      'INFO_REQUIRED' => (context.t('A quick update is needed.', 'نحتاج تحديثًا سريعًا.'), context.t('Some recorded information is missing or old.', 'بعض البيانات المسجلة ناقصة أو قديمة.')),
      _ => (context.t('Nothing needs your attention.', 'لا شيء يحتاج انتباهك.'), context.t('Based on your recorded information.', 'بناءً على بياناتك المسجلة.')),
    };
    final latest = top != null && top['needsAction'] == true ? top : recent.firstOrNull ?? top;
    final isRecent = latest != null && latest['kind'] != null;

    return [
      const Gap(26),
      Semantics(
        header: true,
        child: Text(statement, textAlign: TextAlign.center, style: TextStyle(fontSize: 25, height: 1.3, color: c.pulseText, fontWeight: FontWeight.w400)),
      ),
      const Gap(6),
      Text(detail, textAlign: TextAlign.center, style: TextStyle(color: c.textSecondary, height: 1.5)),
      const Gap(28),
      if (conflict != null) ...[
        NoteStrip(context.t(
          'The reading ${context.km(conflict['value'] as num)} is being reviewed by Sterzo. The recorded mileage stays ${context.km(d['mileage'] as num)}.',
          'قراءة ${context.km(conflict['value'] as num)} قيد مراجعة ستيرزو. العداد المسجل ما زال ${context.km(d['mileage'] as num)}.',
        )),
        const Gap(14),
      ],
      SterzoCard(
        color: c.pulseSurface,
        padding: const EdgeInsets.fromLTRB(16, 14, 16, 4),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Eyebrow(isRecent ? context.t('Latest event', 'آخر حدث') : context.t('Next event', 'الحدث القادم'), color: c.textSecondary),
            if (latest == null)
              Padding(padding: const EdgeInsets.symmetric(vertical: 18), child: Muted(context.t('No events are recorded yet.', 'لا توجد أحداث مسجلة بعد.')))
            else
              RowItem(
                icon: isRecent ? 'pulse--inspection-verified' : (eventIcons[latest['category']] ?? 'pulse--care'),
                iconColor: c.pulse,
                title: context.pick(latest['title'], latest['titleAr']),
                subtitle: isRecent ? recentDetail(context, latest) : eventDetail(context, latest),
                onTap: () => context.push(isRecent ? recentRoute(latest) : eventRoute(latest)),
              ),
            TextButton(
              onPressed: () => context.push('/pulse/events'),
              style: TextButton.styleFrom(foregroundColor: c.text),
              child: Text(context.t('VIEW ALL EVENTS', 'عرض كل الأحداث'), style: const TextStyle(fontSize: 13)),
            ),
          ],
        ),
      ),
      const Gap(24),
      Eyebrow(context.t('Pulse categories', 'أقسام النبض'), color: c.textSecondary),
      const Gap(10),
      IntrinsicHeight(
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            for (final category in eventIcons.keys)
              Expanded(
                child: Padding(
                  padding: EdgeInsetsDirectional.only(end: category == 'OWNERSHIP' ? 0 : 6),
                  child: _CategoryTile(category: category, count: open.where((e) => e['category'] == category).length),
                ),
              ),
          ],
        ),
      ),
    ];
  }
}

class _CategoryTile extends StatelessWidget {
  final String category;
  final int count;
  const _CategoryTile({required this.category, required this.count});

  @override
  Widget build(BuildContext context) {
    final c = context.c;
    final tint = count > 0 ? c.pulse : c.accent;
    return Semantics(
      label: '${context.eventCategory(category)}, $count',
      button: true,
      child: ExcludeSemantics(
        child: SterzoCard(
          color: c.pulseSurface,
          border: count > 0 ? c.pulse.withValues(alpha: .6) : null,
          padding: const EdgeInsets.fromLTRB(2, 10, 2, 10),
          onTap: () => context.push(category == 'COVERAGE' ? '/pulse/coverage' : '/pulse/events?category=$category'),
          child: Column(
            children: [
              Text('$count', style: TextStyle(fontSize: 11, fontWeight: FontWeight.w600, color: count > 0 ? c.pulseText : c.textMuted)),
              const Gap(4),
              AppIcon(eventIcons[category]!, size: 24, color: tint),
              const Gap(8),
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: 2),
                child: FittedBox(fit: BoxFit.scaleDown, child: Text(context.eventCategory(category), maxLines: 1, style: const TextStyle(fontSize: 10, fontWeight: FontWeight.w500))),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _Wave extends ConsumerWidget {
  final Map? event;
  const _Wave({required this.event});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final prefs = ref.read(prefsProvider);
    final e = event;
    final mark = e == null ? null : '${e['id']}:${e['needsAction']}';
    final now = DateTime.now();
    return Column(
      children: [
        PulseWaveform(
          glow: mark != null && prefs?.getString('pulse_seen') != mark,
          onGlowed: () {
            if (mark != null) prefs?.setString('pulse_seen', mark);
          },
        ),
        Directionality(
          textDirection: TextDirection.ltr,
          child: ExcludeSemantics(
            child: Container(
              decoration: BoxDecoration(border: Border(top: BorderSide(color: context.c.border.withValues(alpha: .7), width: .6))),
              padding: const EdgeInsets.only(top: 10),
              child: Row(
                children: [
                  for (var i = -3; i <= 1; i++)
                    Expanded(
                      child: Center(
                        child: Text(
                          context.isAr ? context.month(DateTime(now.year, now.month + i)) : context.month(DateTime(now.year, now.month + i)).toUpperCase(),
                          style: TextStyle(fontSize: 11, color: i == 0 ? context.c.pulseText : context.c.textMuted, fontWeight: i == 0 ? FontWeight.w700 : FontWeight.w500),
                        ),
                      ),
                    ),
                ],
              ),
            ),
          ),
        ),
      ],
    );
  }
}
