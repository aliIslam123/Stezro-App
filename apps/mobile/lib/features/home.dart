import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import '../core/alerts.dart';
import '../core/api.dart';
import '../core/format.dart';
import '../core/labels.dart';
import '../core/router.dart';
import '../core/state.dart';
import '../core/theme.dart';
import '../core/ui.dart';
import 'access/access_tab.dart';
import 'logbook/logbook_tab.dart';
import 'media.dart';
import 'notifications.dart';
import 'profile.dart';
import 'pulse/pulse_tab.dart';

/// Holds the five tabs. A tab is built on its first visit and keeps its place after that.
class HomeTabs extends ConsumerStatefulWidget {
  final int index;
  const HomeTabs({super.key, required this.index});
  @override
  ConsumerState<HomeTabs> createState() => _HomeTabsState();
}

class _HomeTabsState extends ConsumerState<HomeTabs> with WidgetsBindingObserver {
  final _visited = <int>{};
  Timer? _timer;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _startTimer();
    final router = ref.read(routerProvider);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _link();
      startAlerts(
        onTap: (link) {
          final to = safeLink(link) ?? '/notifications';
          tabs.contains(to) ? router.go(to) : router.push(to);
        },
        onMessage: _show,
        onNewToken: _link,
      );
    });
    ref.listenManual(localeProvider, (_, __) => _link());
  }

  void _link() {
    if (mounted) linkPhone(ref.read(apiProvider), ref.read(localeProvider).languageCode);
  }

  void _show(Map message) {
    if (!mounted) return;
    final router = ref.read(routerProvider);
    final overlay = router.routerDelegate.navigatorKey.currentState?.overlay;
    if (overlay != null) showBanner(overlay, message, (link) => tabs.contains(link) ? router.go(link) : router.push(link));
    ref.invalidate(dataProvider);
  }

  void _startTimer() {
    _timer?.cancel();
    _timer = Timer.periodic(const Duration(seconds: 45), (_) => _check());
  }

  /// New messages show once as a banner; the inbox refreshes with them.
  Future<void> _check() async {
    ref.invalidate(dataProvider('/notifications'));
    try {
      final items = ((await ref.read(apiProvider).post('/notifications/alerts'))['items'] as List).cast<Map>();
      if (items.isEmpty || !mounted) return;
      // The most urgent one is shown; the rest wait in the inbox.
      items.sort((a, b) => (a['priority'] as int).compareTo(b['priority'] as int));
      _show(items.first);
    } catch (_) {
      // Tried again at the next turn.
    }
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      ref.invalidate(dataProvider('/garage'));
      _check();
      _startTimer();
    } else if (state == AppLifecycleState.paused) {
      _timer?.cancel();
    }
  }

  @override
  void dispose() {
    _timer?.cancel();
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    _visited.add(widget.index);
    const pages = [GarageTab(), LogbookTab(), PulseTab(), AccessTab(), ProfileTab()];
    return Scaffold(
      backgroundColor: widget.index == 2 ? context.c.pulseSurface : null,
      body: IndexedStack(
        index: widget.index,
        sizing: StackFit.expand,
        children: [
          for (final (i, page) in pages.indexed) _visited.contains(i) ? TickerMode(enabled: i == widget.index, child: page) : const SizedBox.shrink(),
        ],
      ),
      bottomNavigationBar: SterzoNav(active: widget.index),
    );
  }
}

/// Wordmark and round buttons, the same on every tab that shows the brand.
class BrandHeader extends ConsumerWidget {
  final List<Widget> actions;
  const BrandHeader({super.key, this.actions = const []});

  @override
  Widget build(BuildContext context, WidgetRef ref) => Padding(
        padding: const EdgeInsetsDirectional.fromSTEB(gutter, 10, gutter - 8, 6),
        child: Row(children: [const Wordmark(), const Spacer(), ...actions]),
      );
}

class RoundButton extends StatelessWidget {
  final Object icon;
  final String label;
  final VoidCallback onTap;
  final int badge;
  const RoundButton({super.key, required this.icon, required this.label, required this.onTap, this.badge = 0});

  @override
  Widget build(BuildContext context) => Semantics(
        button: true,
        label: badge > 0 ? '$label, $badge' : label,
        child: ExcludeSemantics(
          child: IconButton(
            onPressed: onTap,
            icon: Badge(
              isLabelVisible: badge > 0,
              label: Text('$badge'),
              backgroundColor: context.c.accent,
              textColor: Theme.of(context).colorScheme.onPrimary,
              child: Container(
                width: 38,
                height: 38,
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  color: context.c.surface.withValues(alpha: .7),
                  border: Border.all(color: context.c.border),
                ),
                child: Center(child: anyIcon(icon, size: 20, color: context.c.text)),
              ),
            ),
          ),
        ),
      );
}

class NotificationsButton extends ConsumerWidget {
  const NotificationsButton({super.key});
  @override
  Widget build(BuildContext context, WidgetRef ref) => RoundButton(
        icon: 'booking--notification',
        label: context.t('Notifications', 'الإشعارات'),
        badge: ref.watch(dataProvider('/notifications')).valueOrNull?['unreadCount'] as int? ?? 0,
        onTap: () => context.push('/notifications'),
      );
}

// ---------- Garage ----------

class GarageTab extends ConsumerWidget {
  const GarageTab({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final garage = ref.watch(dataProvider('/garage'));
    final vehicle = ref.watch(vehicleProvider);
    return Stack(
      children: [
        // The Obsidian Bay environment sits behind the header and the vehicle.
        Positioned(
          top: 0,
          left: 0,
          right: 0,
          height: 430,
          child: ExcludeSemantics(
            child: ShaderMask(
              blendMode: BlendMode.dstIn,
              shaderCallback: (r) => const LinearGradient(
                begin: Alignment.topCenter,
                end: Alignment.bottomCenter,
                colors: [Colors.white, Colors.white, Colors.transparent],
                stops: [0, .55, 1],
              ).createShader(r),
              child: Opacity(
                opacity: context.isDark ? .9 : .75,
                child: Image.asset('assets/images/obsidian-bay-${context.isDark ? 'dark' : 'light'}.webp', fit: BoxFit.cover),
              ),
            ),
          ),
        ),
        // Keeps the name and the wordmark readable over the photograph.
        Positioned(
          top: 0,
          left: 0,
          right: 0,
          height: 300,
          child: DecoratedBox(
            decoration: BoxDecoration(
              gradient: LinearGradient(
                begin: Alignment.topCenter,
                end: Alignment.bottomCenter,
                colors: [
                  context.c.background.withValues(alpha: context.isDark ? .6 : .86),
                  context.c.background.withValues(alpha: context.isDark ? .42 : .74),
                  context.c.background.withValues(alpha: 0)
                ],
                stops: const [0, .7, 1],
              ),
            ),
          ),
        ),
        SafeArea(
          bottom: false,
          child: RefreshIndicator(
            color: context.c.accent,
            backgroundColor: context.c.surface,
            onRefresh: () => ref.refresh(dataProvider('/garage').future).then((_) {}, onError: (_) {}),
            child: ListView(
              physics: const AlwaysScrollableScrollPhysics(),
              padding: const EdgeInsets.only(bottom: 28),
              children: [
                BrandHeader(actions: [
                  const NotificationsButton(),
                  RoundButton(icon: 'navigation--profile', label: context.t('Profile', 'حسابي'), onTap: () => context.go('/profile')),
                ]),
                if (vehicle != null)
                  _Vehicle(vehicle: vehicle, garage: garage.requireValue)
                else
                  Padding(
                    padding: const EdgeInsets.all(gutter),
                    child: Column(
                      children: loaded(
                        context,
                        garage,
                        () => ref.invalidate(dataProvider('/garage')),
                        (_) => [
                          EmptyState(
                            icon: 'garage--vehicle',
                            title: context.t('No vehicle is linked to your account yet.', 'لا توجد سيارة مرتبطة بحسابك حتى الآن.'),
                            text: context.t('Sterzo links your vehicle at handover.', 'تربط ستيرزو سيارتك بحسابك عند التسليم.'),
                            action: context.t('Contact support', 'تواصل مع الدعم'),
                            onAction: () => context.push('/support'),
                          ),
                        ],
                      ),
                    ),
                  ),
              ],
            ),
          ),
        ),
      ],
    );
  }
}

class _Vehicle extends ConsumerWidget {
  final Json vehicle;
  final Json garage;
  const _Vehicle({required this.vehicle, required this.garage});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final vehicles = (garage['vehicles'] as List).cast<Map>();
    final next = vehicle['nextEvent'] as Map?;
    final chapter = vehicle['firstChapter'] as Map?;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(gutter, 14, gutter, 0),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(isolate('${ref.watch(sessionProvider).user['name'] ?? ''}'), style: TextStyle(color: context.c.accent, fontSize: 15, fontWeight: FontWeight.w600)),
              const Gap(2),
              InkWell(
                onTap: vehicles.length < 2 ? null : () => _pick(context, ref, vehicles),
                child: Row(
                  children: [
                    Flexible(
                      child: Semantics(
                        header: true,
                        child: Text(vehicleName(vehicle), textDirection: TextDirection.ltr, style: const TextStyle(fontSize: 32, height: 1.2, fontWeight: FontWeight.w400, letterSpacing: -.5)),
                      ),
                    ),
                    if (vehicles.length > 1) ...[
                      const SizedBox(width: 10),
                      Icon(LucideIcons.chevronsUpDown, size: 20, color: context.c.accent, semanticLabel: context.t('Change vehicle', 'تغيير السيارة')),
                    ],
                  ],
                ),
              ),
              Text('${vehicle['year']}', style: TextStyle(fontSize: 16, color: context.c.textSecondary)),
              const Gap(14),
              _StatusPill(status: vehicle['status'] as Map),
            ],
          ),
        ),
        const Gap(14),
        MediaStage(key: ValueKey(vehicle['id']), vehicle: vehicle),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: gutter),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const Gap(18),
              if (next != null) _NextEvent(event: next),
              const Gap(14),
              _Quick(items: [
                ('navigation--logbook', context.t('Logbook', 'السجل'), null, () => context.go('/logbook')),
                ('navigation--pulse', context.t('Pulse', 'النبض'), context.c.pulse, () => context.go('/pulse')),
                ('garage--coverage', context.t('Coverage', 'التغطية'), null, () => context.push('/pulse/coverage')),
                ('navigation--access', context.t('Access', 'الخدمات'), null, () => context.go('/access')),
              ]),
              if (chapter != null && (chapter['daysLeft'] as int) > 0) ...[
                const Gap(10),
                Center(
                  child: Text(
                    '${context.t('The First Chapter', 'الفصل الأول')} · ${context.t('Sterzo support until', 'دعم ستيرزو حتى')} ${context.date(chapter['endsAt'])}',
                    textAlign: TextAlign.center,
                    style: TextStyle(fontSize: 12.5, color: context.c.textMuted, height: 1.5),
                  ),
                ),
              ],
            ],
          ),
        ),
      ],
    );
  }

  void _pick(BuildContext context, WidgetRef ref, List<Map> vehicles) => showModalBottomSheet<void>(
        context: context,
        isScrollControlled: true,
        builder: (sheet) => SafeArea(
          child: Padding(
            padding: const EdgeInsets.fromLTRB(gutter, 0, gutter, 20),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                for (final v in vehicles)
                  RowItem(
                    icon: 'garage--vehicle',
                    title: vehicleLine(v),
                    subtitle: ltr('${v['sterzoId']}'),
                    trailing: v['id'] == vehicle['id'] ? Icon(LucideIcons.check, color: context.c.accent, size: 20) : null,
                    onTap: () {
                      ref.read(selectedVehicleProvider.notifier).state = v['id'] as String;
                      Navigator.pop(sheet);
                    },
                  ),
              ],
            ),
          ),
        ),
      );
}

class _StatusPill extends StatelessWidget {
  final Map status;
  const _StatusPill({required this.status});

  @override
  Widget build(BuildContext context) {
    final c = context.c;
    final count = status['count'] as int? ?? 0;
    final (text, color) = switch (status['code']) {
      'ATTENTION' => (
          context.t(count == 1 ? '1 ITEM NEEDS ATTENTION' : '$count ITEMS NEED ATTENTION', count == 1 ? 'أمر واحد يحتاج انتباهك' : '$count أمور تحتاج انتباهك'),
          c.warning,
        ),
      'INFO_REQUIRED' => (context.t('INFORMATION UPDATE REQUIRED', 'مطلوب تحديث البيانات'), c.warning),
      _ => (context.t('EVERYTHING IS IN ORDER', 'كل شيء على ما يرام'), c.success),
    };
    return Semantics(
      button: true,
      child: InkWell(
        borderRadius: BorderRadius.circular(24),
        onTap: () => context.go('/pulse'),
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 9),
          decoration: BoxDecoration(
            color: c.background.withValues(alpha: .6),
            borderRadius: BorderRadius.circular(24),
            border: Border.all(color: color.withValues(alpha: .6)),
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Container(width: 7, height: 7, decoration: BoxDecoration(shape: BoxShape.circle, color: color)),
              const SizedBox(width: 9),
              Flexible(child: Text(text, style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: color, letterSpacing: context.isAr ? 0 : .6))),
            ],
          ),
        ),
      ),
    );
  }
}

/// "1,850 km remaining", "29 days", or "Overdue". Nothing is shown that the record does not say.
String eventDetail(BuildContext context, Map e) {
  final km = e['kmRemaining'] as num?;
  final days = e['daysRemaining'] as int?;
  if ((km != null && km <= 0) || (days != null && days < 0)) return context.t('Due now', 'مستحق الآن');
  if (e['needsAction'] == true && days == 0) return context.t('Due today', 'مستحق اليوم');
  final parts = [
    if (km != null) context.t('${context.km(km)} remaining', 'باقي ${context.km(km)}'),
    if (e['dueDate'] != null) context.date(e['dueDate']),
  ];
  return parts.isEmpty ? context.pick(e['description'], e['descriptionAr']) : parts.join(' · ');
}

class _NextEvent extends StatelessWidget {
  final Map event;
  const _NextEvent({required this.event});

  @override
  Widget build(BuildContext context) => SterzoCard(
        onTap: () => context.push('/pulse/event/${event['id']}'),
        child: Row(
          children: [
            AppIcon(eventIcons[event['category']] ?? 'garage--next-event', size: 28),
            const SizedBox(width: 16),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Eyebrow(context.t('Next event', 'الحدث القادم'), color: context.c.textSecondary),
                  const Gap(3),
                  Text(context.pick(event['title'], event['titleAr']), style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600)),
                  const Gap(2),
                  Text(eventDetail(context, event), style: TextStyle(color: context.c.textSecondary, fontSize: 13, height: 1.4)),
                ],
              ),
            ),
            const Chevron(),
          ],
        ),
      );
}

/// Four short ways in, on one line. Large text moves them to two lines.
class _Quick extends StatelessWidget {
  final List<(String, String, Color?, VoidCallback)> items;
  const _Quick({required this.items});

  @override
  Widget build(BuildContext context) => LayoutBuilder(
        builder: (context, box) {
          final columns = MediaQuery.textScalerOf(context).scale(1) > 1.35 || box.maxWidth < 280 ? 2 : 4;
          return Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              for (final (icon, title, color, onTap) in items)
                SizedBox(
                  width: (box.maxWidth - 8 * (columns - 1)) / columns - .01,
                  child: Semantics(
                    button: true,
                    child: SterzoCard(
                      onTap: onTap,
                      padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 14),
                      child: Column(
                        children: [
                          AppIcon(icon, size: 26, color: color),
                          const Gap(9),
                          FittedBox(fit: BoxFit.scaleDown, child: Text(title, maxLines: 1, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600))),
                        ],
                      ),
                    ),
                  ),
                ),
            ],
          );
        },
      );
}
