import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../core/format.dart';
import '../core/state.dart';
import '../core/theme.dart';
import '../core/ui.dart';

/// Where a notification leads. Anything unknown opens the Garage rather than an error.
String? safeLink(String? link) {
  if (link == null || !link.startsWith('/')) return null;
  const known = ['/bookings/', '/roadside/', '/product-requests/', '/pulse', '/logbook', '/privileges', '/garage', '/support', '/requests', '/access', '/profile'];
  return known.any(link.startsWith) ? link : '/garage';
}

void openLink(BuildContext context, String link) => tabs.contains(link) ? context.go(link) : context.push(link);

class NotificationsPage extends ConsumerStatefulWidget {
  const NotificationsPage({super.key});
  @override
  ConsumerState<NotificationsPage> createState() => _NotificationsPageState();
}

class _NotificationsPageState extends ConsumerState<NotificationsPage> {
  bool _unread = false;

  static String _icon(String type) {
    if (type.startsWith('BOOKING')) return 'booking--calendar';
    if (type.startsWith('ROADSIDE')) return 'access--roadside';
    if (type.contains('PRODUCT') || type.contains('PART')) return 'access--parts-desk';
    if (type.startsWith('PULSE')) return 'navigation--pulse';
    if (type.contains('LOGBOOK') || type.contains('RECORD') || type.contains('MILEAGE')) return 'navigation--logbook';
    if (type.contains('COVERAGE')) return 'garage--coverage';
    if (type.contains('SUPPORT') || type.contains('ACCOUNT')) return 'profile--support';
    return 'booking--notification';
  }

  @override
  Widget build(BuildContext context) {
    const path = '/notifications';
    final data = ref.watch(dataProvider(path));
    final unread = data.valueOrNull?['unreadCount'] as int? ?? 0;
    return SterzoPage(
      title: context.t('Notifications', 'الإشعارات'),
      icon: 'booking--notification',
      tab: 0,
      onRefresh: () => ref.refresh(dataProvider(path).future),
      children: [
        Row(
          children: [
            Expanded(
              child: FilterStrip(
                options: [(false, context.t('All', 'الكل')), (true, '${context.t('Unread', 'غير المقروءة')}${unread > 0 ? '  $unread' : ''}')],
                selected: _unread,
                onChanged: (v) => setState(() => _unread = v),
              ),
            ),
            if (unread > 0)
              TextButton(
                onPressed: () async {
                  try {
                    await ref.read(apiProvider).post('/notifications/read-all');
                    ref.invalidate(dataProvider(path));
                  } catch (e) {
                    if (context.mounted) showError(context, e);
                  }
                },
                child: Text(context.t('Mark all read', 'قراءة الكل')),
              ),
          ],
        ),
        const Gap(6),
        ...loaded(context, data, () => ref.invalidate(dataProvider(path)), (d) {
          final items = (d['items'] as List).cast<Map>().where((n) => !_unread || n['readAt'] == null).toList();
          if (items.isEmpty) {
            return [
              EmptyState(
                icon: 'booking--notification',
                title: _unread ? context.t('You have read everything.', 'قرأت كل الإشعارات.') : context.t('No notifications yet.', 'لا توجد إشعارات بعد.'),
                text: context.t('Booking replies and vehicle reminders arrive here.', 'هنا تصلك ردود الحجوزات وتذكيرات سيارتك.'),
              ),
            ];
          }
          return [for (final n in items) _Notice(n: n, icon: _icon('${n['type']}'))];
        }),
      ],
    );
  }
}

class _Notice extends ConsumerWidget {
  final Map n;
  final String icon;
  const _Notice({required this.n, required this.icon});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final fresh = n['readAt'] == null;
    final link = safeLink(n['deepLink'] as String?);
    return InkWell(
      onTap: () {
        if (fresh) {
          ref.read(apiProvider).patch('/notifications/${n['id']}/read', {}).then((_) => ref.invalidate(dataProvider('/notifications')), onError: (_) {});
        }
        if (link != null) openLink(context, link);
      },
      child: Container(
        padding: const EdgeInsets.symmetric(vertical: 15),
        decoration: BoxDecoration(border: Border(bottom: BorderSide(color: context.c.border, width: .6))),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            AppIcon(icon, color: fresh ? context.c.accent : context.c.textMuted),
            const SizedBox(width: 14),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(context.pick(n['title'], n['titleAr']), style: TextStyle(fontSize: 15, height: 1.35, fontWeight: fresh ? FontWeight.w600 : FontWeight.w500)),
                  const Gap(3),
                  Text(context.pick(n['body'], n['bodyAr']), style: TextStyle(fontSize: 13.5, color: context.c.textSecondary, height: 1.45)),
                  const Gap(5),
                  Text(context.dateTime(n['createdAt']), style: TextStyle(fontSize: 12, color: context.c.textMuted)),
                ],
              ),
            ),
            if (fresh)
              Semantics(
                label: context.t('Unread', 'غير مقروء'),
                child: Container(width: 8, height: 8, margin: const EdgeInsets.only(top: 6), decoration: BoxDecoration(shape: BoxShape.circle, color: context.c.accent)),
              ),
          ],
        ),
      ),
    );
  }
}
