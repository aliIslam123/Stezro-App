import 'dart:async';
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
import '../mileage_field.dart';
import 'access_pages.dart';

/// Refreshes a screen on a timer while it is open, so a partner's reply shows up by itself.
class LiveRefresh extends ConsumerStatefulWidget {
  final String path;
  final bool active;
  final Duration every;
  final Widget child;
  const LiveRefresh({super.key, required this.path, required this.active, required this.child, this.every = const Duration(seconds: 12)});
  @override
  ConsumerState<LiveRefresh> createState() => _LiveRefreshState();
}

class _LiveRefreshState extends ConsumerState<LiveRefresh> {
  Timer? _timer;

  @override
  void initState() {
    super.initState();
    _timer = Timer.periodic(widget.every, (_) {
      final visible = WidgetsBinding.instance.lifecycleState != AppLifecycleState.paused;
      if (widget.active && visible) ref.invalidate(dataProvider(widget.path));
    });
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => widget.child;
}

class BookingPage extends ConsumerWidget {
  final String id;
  const BookingPage({super.key, required this.id});

  static const _open = ['PENDING_PARTNER_CONFIRMATION', 'PROPOSED', 'CONFIRMED', 'RESCHEDULE_REQUESTED', 'CHECKED_IN', 'IN_PROGRESS'];
  static const _movable = ['PENDING_PARTNER_CONFIRMATION', 'PROPOSED', 'CONFIRMED', 'RESCHEDULE_REQUESTED'];

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final path = '/bookings/$id';
    final data = ref.watch(dataProvider(path));
    final b = data.valueOrNull;
    final service = b?['service'] as Map?;
    return LiveRefresh(
      path: path,
      active: _open.contains(b?['status']),
      child: SterzoPage(
        title: b?['status'] == 'PROPOSED' ? context.t('Appointment proposed', 'موعد مقترح') : context.t('Booking', 'الحجز'),
        icon: service == null ? 'booking--calendar' : serviceIcon(service['routeKey'] as String?),
        tab: 3,
        onRefresh: () => ref.refresh(dataProvider(path).future),
        children: loaded(context, data, () => ref.invalidate(dataProvider(path)), (b) => _content(context, ref, b)),
      ),
    );
  }

  Future<void> _send(WidgetRef ref, Future<Json> Function(Api api) call) async {
    await call(ref.read(apiProvider));
    ref.invalidate(dataProvider);
  }

  List<Widget> _content(BuildContext context, WidgetRef ref, Json b) {
    final status = b['status'] as String;
    final service = b['service'] as Map;
    final partner = b['partner'] as Map;
    final branch = b['branch'] as Map;
    final quotation = b['quotation'] as Map?;
    final proposed = status == 'PROPOSED';
    final (label, tone) = context.bookingStatus(status);

    final day = (proposed ? b['suggestedDate'] : b['preferredDate']) as String? ?? '';
    final time = (proposed ? b['suggestedTime'] : b['preferredTime']) as String? ?? '';
    final end = (proposed ? b['suggestedEndTime'] : b['endTime']) as String? ?? '';
    final when = day.isEmpty
        ? context.t('Time to be agreed', 'يُحدد الموعد لاحقًا')
        : [context.date(day), if (time.isNotEmpty) ltr(end.isEmpty ? time : '$time – $end')].join(' · ');
    final price = (b['finalAmountEgp'] ?? (proposed ? b['proposedPriceEgp'] : b['priceEgp'])) as num?;

    Widget fact(IconData icon, String text, {String? value, VoidCallback? onTap, bool last = false}) => RowItem(
          icon: icon,
          title: text,
          trailing: value == null ? null : Text(value, style: TextStyle(color: context.c.accent, fontWeight: FontWeight.w600, fontSize: 15)),
          onTap: onTap,
          divider: !last,
        );

    return [
      VehicleLine(b['vehicle'] as Map),
      Headline(context.pick(service['name'], service['nameAr'])),
      const Gap(12),
      Wrap(
        spacing: 12,
        runSpacing: 8,
        crossAxisAlignment: WrapCrossAlignment.center,
        children: [StatusChip(label, tone: tone), Text(ltr('${b['reference']}'), style: TextStyle(fontSize: 13, color: context.c.textMuted))],
      ),
      const Gap(18),
      SterzoCard(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 2),
        child: Column(
          children: [
            fact(LucideIcons.store, partnerName(context, partner), onTap: () => context.push('/access/partner/${partner['id']}')),
            fact(LucideIcons.calendar, when),
            fact(LucideIcons.mapPin, '${context.pick(branch['name'], branch['nameAr'])} · ${branch['city']}'),
            fact(
              LucideIcons.tag,
              b['finalAmountEgp'] != null
                  ? context.t('Final amount', 'المبلغ النهائي')
                  : proposed
                      ? context.t('Partner quote', 'عرض الشريك')
                      : context.t('Price', 'السعر'),
              value: price == null ? context.t('To be quoted', 'يُحدد لاحقًا') : context.egp(price),
              last: true,
            ),
          ],
        ),
      ),
      if ('${b['notes'] ?? ''}'.isNotEmpty) ...[const Gap(14), Muted('${context.t('Your note', 'ملاحظتك')}: ${b['notes']}')],
      if (proposed && '${b['proposalNote'] ?? ''}'.isNotEmpty) ...[const Gap(14), Muted('${context.t('From the partner', 'من الشريك')}: ${b['proposalNote']}')],
      if ('${b['rejectionReason'] ?? ''}'.isNotEmpty) ...[const Gap(14), NoteStrip('${context.t('Reason', 'السبب')}: ${b['rejectionReason']}')],
      const Gap(18),
      if (quotation != null && quotation['status'] == 'PROVIDED') ..._priceChange(context, ref, quotation, b['priceEgp'] as num?),
      if (proposed) ...[
        SterzoCard(
          child: Column(
            children: [
              _Info(LucideIcons.info, context.t('Not confirmed until accepted and secured.', 'غير مؤكد حتى توافق ويتم حجز الموعد.')),
              const Gap(12),
              _Info(LucideIcons.creditCard, context.t('Direct payment to partner.', 'الدفع للشريك مباشرة.')),
            ],
          ),
        ),
        const Gap(16),
        ActionButton(
          context.t('Accept appointment', 'قبول الموعد'),
          onPressed: () async {
            await _send(ref, (api) => api.post('/bookings/$id/proposal/accept'));
            if (context.mounted) toast(context, context.t('Your appointment is confirmed.', 'تم تأكيد موعدك.'));
          },
        ),
        const Gap(10),
        ActionButton(context.t('Request another time', 'اطلب موعدًا آخر'), look: ButtonLook.outline, onPressed: () async => _reschedule(context, b)),
      ],
      if (status == 'CONFIRMED' && branch['latitude'] != null) ...[
        ActionButton(
          context.t('View location', 'عرض الموقع'),
          icon: LucideIcons.mapPin,
          onPressed: () => openMap(context, branch['latitude'] as num, branch['longitude'] as num),
        ),
        const Gap(10),
      ],
      if (status == 'PENDING_PARTNER_CONFIRMATION' || status == 'RESCHEDULE_REQUESTED') ...[
        NoteStrip(context.t('The partner will propose a time. Nothing is confirmed yet, and you will get a notification.', 'سيقترح الشريك موعدًا. لا يوجد تأكيد حتى الآن، وسيصلك إشعار.')),
        const Gap(16),
      ],
      if (status == 'CONFIRMED')
        Row(
          children: [
            Expanded(child: ActionButton(context.t('Reschedule', 'تغيير الموعد'), look: ButtonLook.outline, onPressed: () async => _reschedule(context, b))),
            const SizedBox(width: 10),
            Expanded(child: _cancel(context, ref)),
          ],
        )
      else if (_movable.contains(status)) ...[
        const Gap(10),
        _cancel(context, ref),
      ],
      if (_open.contains(status) && '${partner['phone'] ?? ''}'.isNotEmpty) ...[
        const Gap(10),
        ActionButton(context.t('Call the partner', 'اتصل بالشريك'), look: ButtonLook.outline, icon: LucideIcons.phone, onPressed: () => callNumber(context, '${partner['phone']}')),
      ],
      if (status == 'COMPLETED') ...[
        if ('${b['completionSummary'] ?? ''}'.isNotEmpty) ...[SectionTitle(context.t('Work completed', 'ما تم عمله')), Text('${b['completionSummary']}', style: const TextStyle(height: 1.6)), const Gap(16)],
        if (service['createsRecord'] == true) RowItem(icon: 'navigation--logbook', title: context.t('Added to your Logbook', 'أُضيف إلى سجل سيارتك'), onTap: () => context.push('/logbook/chapter/08')),
      ],
    ];
  }

  Widget _cancel(BuildContext context, WidgetRef ref) => ActionButton(
        context.t('Cancel booking', 'إلغاء الحجز'),
        look: ButtonLook.danger,
        onPressed: () async {
          final sure = await confirm(
            context,
            title: context.t('Cancel this booking?', 'إلغاء هذا الحجز؟'),
            text: context.t('The partner will be told and the time released.', 'سيتم إبلاغ الشريك وإتاحة الموعد لغيرك.'),
            yes: context.t('Cancel booking', 'إلغاء الحجز'),
            no: context.t('Keep it', 'الإبقاء عليه'),
            danger: true,
          );
          if (sure) await _send(ref, (api) => api.patch('/bookings/$id/status', {'status': 'CANCELLED'}));
        },
      );

  void _reschedule(BuildContext context, Json b) => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => _ReschedulePage(booking: b)));

  List<Widget> _priceChange(BuildContext context, WidgetRef ref, Map q, num? current) => [
        SterzoCard(
          border: context.c.warning,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(context.t('The partner asks to change the price', 'الشريك يطلب تغيير السعر'), style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600)),
              const Gap(8),
              Text('${current == null ? '' : '${context.egp(current)}  ←  '}${context.egp(q['amountEgp'] as num)}'.replaceAll('←', context.isAr ? '←' : '→'), style: TextStyle(fontSize: 18, color: context.c.accent, fontWeight: FontWeight.w600)),
              const Gap(8),
              Muted('${q['description'] ?? ''}'),
              const Gap(14),
              ActionButton(context.t('Approve the new price', 'الموافقة على السعر الجديد'), onPressed: () => _send(ref, (api) => api.patch('/bookings/$id/quotation/respond', {'decision': 'CUSTOMER_APPROVED'}))),
              const Gap(8),
              ActionButton(context.t('Decline', 'رفض'), look: ButtonLook.outline, onPressed: () => _send(ref, (api) => api.patch('/bookings/$id/quotation/respond', {'decision': 'CUSTOMER_REJECTED'}))),
            ],
          ),
        ),
        const Gap(16),
      ];
}

class _Info extends StatelessWidget {
  final IconData icon;
  final String text;
  const _Info(this.icon, this.text);
  @override
  Widget build(BuildContext context) => Row(
        children: [Icon(icon, size: 20, color: context.c.accent), const SizedBox(width: 12), Expanded(child: Text(text, style: const TextStyle(fontSize: 14, height: 1.4)))],
      );
}

class _ReschedulePage extends ConsumerStatefulWidget {
  final Json booking;
  const _ReschedulePage({required this.booking});
  @override
  ConsumerState<_ReschedulePage> createState() => _ReschedulePageState();
}

class _ReschedulePageState extends ConsumerState<_ReschedulePage> {
  final _note = TextEditingController();
  Map? _slot;
  DateTime? _date;

  @override
  void dispose() {
    _note.dispose();
    super.dispose();
  }

  Future<void> _send(Json body) async {
    await ref.read(apiProvider).post('/bookings/${widget.booking['id']}/reschedule', body);
    ref.invalidate(dataProvider);
    if (!mounted) return;
    Navigator.pop(context);
    toast(context, body.containsKey('slotId') ? context.t('Your new time is saved.', 'تم حفظ موعدك الجديد.') : context.t('The partner will propose another time.', 'سيقترح الشريك موعدًا آخر.'));
  }

  @override
  Widget build(BuildContext context) {
    // A fixed-price booking moves to another free time at once. Other work is agreed with the partner.
    final instant = widget.booking['mode'] == 'INSTANT';
    return SterzoPage(
      title: context.t('Another time', 'موعد آخر'),
      icon: 'booking--time-slot',
      tab: 3,
      children: [
        Headline(context.t('Choose a', 'اختر'), context.t('new time.', 'موعدًا جديدًا.')),
        const Gap(18),
        if (instant) ...[
          SlotPicker(branchId: (widget.booking['branch'] as Map)['id'] as String, selected: _slot?['id'] as String?, onSelected: (s) => setState(() => _slot = s)),
          const Gap(14),
          ActionButton(context.t('Save new time', 'حفظ الموعد الجديد'), onPressed: _slot == null ? null : () => _send({'slotId': _slot!['id']})),
        ] else ...[
          DateField(
            label: context.t('Preferred date', 'التاريخ المفضل'),
            value: _date,
            first: DateTime.now(),
            last: DateTime.now().add(const Duration(days: 60)),
            onChanged: (d) => setState(() => _date = d),
          ),
          LabeledField(label: context.t('Note to the partner (optional)', 'ملاحظة للشريك (اختياري)'), controller: _note, maxLines: 3, maxLength: 300),
          ActionButton(
            context.t('Send request', 'إرسال الطلب'),
            onPressed: _date == null ? null : () => _send({'preferredDate': isoDay(_date!), if (_note.text.trim().isNotEmpty) 'note': _note.text.trim()}),
          ),
        ],
      ],
    );
  }
}
