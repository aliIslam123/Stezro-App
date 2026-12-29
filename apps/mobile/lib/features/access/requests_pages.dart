import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import '../../core/api.dart';
import '../../core/format.dart';
import '../../core/labels.dart';
import '../../core/links.dart';
import '../../core/state.dart';
import '../../core/theme.dart';
import '../../core/ui.dart';
import '../job_care.dart';
import 'access_pages.dart';
import 'booking_pages.dart';

const _past = {'COMPLETED', 'CANCELLED', 'REJECTED', 'DECLINED', 'NO_SHOW'};

class RequestsPage extends ConsumerStatefulWidget {
  const RequestsPage({super.key});
  @override
  ConsumerState<RequestsPage> createState() => _RequestsPageState();
}

class _RequestsPageState extends ConsumerState<RequestsPage> {
  static const _paths = ['/bookings', '/roadside', '/product-requests'];
  bool _showPast = false;

  Future<void> _refresh() => Future.wait([for (final p in _paths) ref.refresh(dataProvider(p).future)]);

  @override
  Widget build(BuildContext context) {
    final results = [for (final p in _paths) ref.watch(dataProvider(p))];
    // One list from three sources: wait for all of them, and fail as one.
    final failed = results.where((r) => r.hasError && !r.hasValue).firstOrNull;
    final AsyncValue<Json> all =
        failed ?? (results.every((r) => r.hasValue) ? AsyncValue.data({for (final (i, r) in results.indexed) _paths[i]: r.requireValue['items']}) : const AsyncValue.loading());
    return SterzoPage(
      title: context.t('My Requests & Bookings', 'طلباتي وحجوزاتي'),
      icon: 'booking--calendar',
      tab: 3,
      onRefresh: _refresh,
      children: [
        Row(
          children: [
            for (final (past, label) in [(false, context.t('Active', 'النشطة')), (true, context.t('Past', 'السابقة'))]) ...[
              if (past) const SizedBox(width: 10),
              Expanded(
                child: Semantics(
                  selected: past == _showPast,
                  child: past == _showPast
                      ? FilledButton(onPressed: () {}, child: Text(label))
                      : OutlinedButton(
                          onPressed: () => setState(() => _showPast = past),
                          style: OutlinedButton.styleFrom(foregroundColor: context.c.text, side: BorderSide(color: context.c.border)),
                          child: Text(label),
                        ),
                ),
              ),
            ],
          ],
        ),
        const Gap(10),
        ...loaded(context, all, _refresh, _rows),
      ],
    );
  }

  List<Widget> _rows(Json d) {
    final rows = <(DateTime, Widget)>[];
    void add(Map item, Object icon, String title, String subtitle, (String, Tone) status, String route) {
      if (_past.contains(item['status']) != _showPast) return;
      rows.add((
        parseDate(item['createdAt'])!,
        Semantics(
          button: true,
          child: InkWell(
            onTap: () => context.push(route),
            child: Container(
              padding: const EdgeInsets.symmetric(vertical: 14),
              decoration: BoxDecoration(border: Border(bottom: BorderSide(color: context.c.border, width: .6))),
              child: Row(
                children: [
                  SizedBox(width: 30, child: Center(child: anyIcon(icon))),
                  const SizedBox(width: 14),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(title, style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600)),
                        const Gap(3),
                        Text(subtitle, style: TextStyle(fontSize: 13, color: context.c.textSecondary, height: 1.4)),
                        const Gap(8),
                        StatusChip(status.$1, tone: status.$2),
                      ],
                    ),
                  ),
                  const Chevron(),
                ],
              ),
            ),
          ),
        ),
      ));
    }

    for (final b in (d['/bookings'] as List).cast<Map>()) {
      final service = b['service'] as Map;
      final day = (b['status'] == 'PROPOSED' ? b['suggestedDate'] : b['preferredDate']) as String? ?? '';
      final time = (b['status'] == 'PROPOSED' ? b['suggestedTime'] : b['preferredTime']) as String? ?? '';
      add(
        b,
        serviceIcon(service['routeKey'] as String?),
        context.pick(service['name'], service['nameAr']),
        [partnerName(context, b['partner'] as Map), if (day.isNotEmpty) '${context.dayMonth(DateTime.parse(day))}${time.isEmpty ? '' : ' · ${ltr(time)}'}'].join('\n'),
        context.bookingStatus(b['status'] as String),
        '/bookings/${b['id']}',
      );
    }
    for (final r in (d['/roadside'] as List).cast<Map>()) {
      add(r, serviceIcon(r['assistanceType'] as String?), context.pick(r['label'], r['labelAr']), '${partnerName(context, r['partner'] as Map)}\n${context.dateTime(r['createdAt'])}',
          context.roadsideStatus(r['status'] as String), '/roadside/${r['id']}');
    }
    for (final p in (d['/product-requests'] as List).cast<Map>()) {
      final product = p['product'] as Map?;
      final partner = p['partner'] as Map?;
      add(
        p,
        'commerce--purchase-request',
        product == null ? '${p['itemName']}' : context.pick(product['name'], product['nameAr']),
        partner == null ? context.t('Sterzo is choosing a supplier', 'ستيرزو تختار المورد') : partnerName(context, partner),
        context.productStatus(p['status'] as String),
        '/product-requests/${p['id']}',
      );
    }
    rows.sort((a, b) => b.$1.compareTo(a.$1));
    return [
      for (final r in rows) r.$2,
      if (rows.isEmpty)
        EmptyState(
          icon: 'booking--calendar',
          title: _showPast ? context.t('Nothing in the past yet.', 'لا يوجد طلبات سابقة.') : context.t('No active requests.', 'لا توجد طلبات نشطة.'),
          action: _showPast ? null : context.t('Open Access', 'افتح الخدمات'),
          onAction: () => context.go('/access'),
        ),
    ];
  }
}

class ProductRequestPage extends ConsumerWidget {
  final String id;
  const ProductRequestPage({super.key, required this.id});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final path = '/product-requests/$id';
    final data = ref.watch(dataProvider(path));
    final status = data.valueOrNull?['status'] as String?;
    return LiveRefresh(
      path: path,
      active: status != null && !_past.contains(status),
      every: const Duration(seconds: 20),
      child: SterzoPage(
        title: context.t('Product request', 'طلب منتج'),
        icon: 'commerce--purchase-request',
        tab: 3,
        onRefresh: () => ref.refresh(dataProvider(path).future),
        children: loaded(context, data, () => ref.invalidate(dataProvider(path)), (r) => _content(context, ref, r)),
      ),
    );
  }

  List<Widget> _content(BuildContext context, WidgetRef ref, Json r) {
    final status = r['status'] as String;
    final (label, tone) = context.productStatus(status);
    final product = r['product'] as Map?;
    final partner = r['partner'] as Map?;
    final quote = r['quoteEgp'] as num?;
    Future<void> change(String to) async {
      await ref.read(apiProvider).patch('/product-requests/$id/status', {'status': to});
      ref.invalidate(dataProvider);
    }

    return [
      VehicleLine(r['vehicle'] as Map),
      Headline(product == null ? '${r['itemName']}' : context.pick(product['name'], product['nameAr'])),
      const Gap(12),
      Wrap(
        spacing: 12,
        runSpacing: 8,
        crossAxisAlignment: WrapCrossAlignment.center,
        children: [StatusChip(label, tone: tone), Text(ltr('${r['reference']}'), style: TextStyle(fontSize: 13, color: context.c.textMuted))],
      ),
      const Gap(16),
      if ((product?['imageUrl'] ?? r['photoUrl']) != null)
        ClipRRect(borderRadius: BorderRadius.circular(radius), child: AspectRatio(aspectRatio: 1.7, child: RemoteImage((product?['imageUrl'] ?? r['photoUrl']) as String?))),
      const Gap(8),
      Facts([
        (context.t('Supplier', 'المورد'), partner == null ? context.t('Being chosen by Sterzo', 'تختاره ستيرزو') : partnerName(context, partner)),
        (context.t('Quote', 'عرض السعر'), quote == null ? context.t('Waiting', 'في الانتظار') : context.egp(quote)),
        (context.t('Compatibility', 'التوافق'), r['compatibilityConfirmed'] == true ? context.t('Confirmed by the supplier', 'أكده المورد') : context.t('To be confirmed', 'في انتظار التأكيد')),
        (context.t('Installation', 'التركيب'), r['wantsInstallation'] == true ? context.t('Requested', 'مطلوب') : null),
        (context.t('Your note', 'ملاحظتك'), r['note'] as String?),
        (context.t('From the supplier', 'من المورد'), r['responseNote'] as String?),
      ]),
      const Gap(20),
      if (status == 'QUOTED') ...[
        ActionButton(context.t('Accept quote', 'قبول عرض السعر'), onPressed: () => change('ACCEPTED')),
        const Gap(10),
      ],
      if (status == 'READY') ...[
        NoteStrip(context.t('Your item is ready. Arrange collection with the supplier and pay them directly.', 'طلبك جاهز. اتفق مع المورد على الاستلام وادفع له مباشرة.')),
        const Gap(14),
      ],
      if (partner != null && '${partner['phone'] ?? ''}'.isNotEmpty && (status == 'ACCEPTED' || status == 'READY')) ...[
        ActionButton(context.t('Call the supplier', 'اتصل بالمورد'), look: ButtonLook.outline, icon: LucideIcons.phone, onPressed: () => callNumber(context, '${partner['phone']}')),
        const Gap(10),
      ],
      if (status == 'REQUESTED' || status == 'QUOTED')
        ActionButton(
          context.t('Cancel request', 'إلغاء الطلب'),
          look: ButtonLook.danger,
          onPressed: () async {
            final sure = await confirm(context,
                title: context.t('Cancel this request?', 'إلغاء هذا الطلب؟'), yes: context.t('Cancel request', 'إلغاء الطلب'), no: context.t('Keep it', 'الإبقاء عليه'), danger: true);
            if (sure) await change('CANCELLED');
          },
        ),
      JobCare(jobKey: 'product:$id', completed: status == 'COMPLETED'),
    ];
  }
}
