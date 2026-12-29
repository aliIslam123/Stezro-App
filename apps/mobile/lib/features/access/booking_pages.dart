import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import '../../core/api.dart';
import '../../core/brand.dart';
import '../../core/format.dart';
import '../../core/labels.dart';
import '../../core/links.dart';
import '../../core/state.dart';
import '../../core/theme.dart';
import '../../core/ui.dart';
import '../file_page.dart';
import '../job_care.dart';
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
    final quotes = (b['workQuotes'] as List? ?? const []).cast<Map>().where((q) => q['status'] != 'SUPERSEDED').toList();
    final startsAt = parseDate(b['startsAt']);
    final minutes = b['expectedMinutes'] as int?;
    final delay = b['delayMinutes'] as int?;
    final preparation = '${b['preparation'] ?? ''}';
    final proposed = status == 'PROPOSED';
    final (label, tone) = context.bookingStatus(status);

    final day = (proposed ? b['suggestedDate'] : b['preferredDate']) as String? ?? '';
    final time = (proposed ? b['suggestedTime'] : b['preferredTime']) as String? ?? '';
    final end = (proposed ? b['suggestedEndTime'] : b['endTime']) as String? ?? '';
    final when = day.isEmpty ? context.t('Time to be agreed', 'يُحدد الموعد لاحقًا') : [context.date(day), if (time.isNotEmpty) ltr(end.isEmpty ? time : '$time – $end')].join(' · ');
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
      if (delay != null && delay > 0 && const ['CONFIRMED', 'CHECKED_IN', 'IN_PROGRESS'].contains(status)) ...[
        NoteStrip('${context.t('Running about $delay minutes late.', 'فيه تأخير حوالي $delay دقيقة.')}${'${b['delayNote'] ?? ''}'.isEmpty ? '' : ' ${b['delayNote']}'}'),
        const Gap(14),
      ],
      // An open question comes before everything else on the page.
      for (final q in quotes.where((q) => q['status'] == 'PENDING')) _extraWork(context, ref, q),
      SterzoCard(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 2),
        child: Column(
          children: [
            fact(LucideIcons.store, partnerName(context, partner), onTap: () => context.push('/access/partner/${partner['id']}')),
            fact(LucideIcons.calendar, when),
            if (minutes != null)
              fact(LucideIcons.clock,
                  '${context.t('Takes about', 'يستغرق حوالي')} ${minutes < 60 ? context.t('$minutes minutes', '$minutes دقيقة') : context.t('${(minutes / 60).toStringAsFixed(minutes % 60 == 0 ? 0 : 1)} hours', '${(minutes / 60).toStringAsFixed(minutes % 60 == 0 ? 0 : 1)} ساعة')}'),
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
            if (context.mounted) await celebrate(context, context.t('Your appointment is confirmed', 'تم تأكيد موعدك'), when);
          },
        ),
        const Gap(10),
        ActionButton(context.t('Request another time', 'اطلب موعدًا آخر'), look: ButtonLook.outline, onPressed: () async => _reschedule(context, b)),
      ],
      if (const ['CONFIRMED', 'PROPOSED'].contains(status) && preparation.isNotEmpty) ...[NoteStrip('${context.t('Before you go', 'قبل ما تروح')}: $preparation'), const Gap(16)],
      if (status == 'CONFIRMED') ...[
        if (branch['latitude'] != null) ...[
          ActionButton(context.t('Directions', 'الاتجاهات'), icon: LucideIcons.navigation, onPressed: () => openDirections(context, branch['latitude'] as num, branch['longitude'] as num)),
          const Gap(10),
        ],
        if (startsAt != null) ...[
          ActionButton(
            context.t('Add to my calendar', 'أضف إلى تقويمي'),
            look: ButtonLook.outline,
            icon: LucideIcons.calendarPlus,
            onPressed: () => addToCalendar(
              context,
              title: '${context.pick(service['name'], service['nameAr'])} · ${partner['businessName']}',
              from: startsAt,
              to: startsAt.add(Duration(minutes: minutes ?? 60)),
              place: '${context.pick(branch['name'], branch['nameAr'])}, ${branch['city']}',
            ),
          ),
          const Gap(10),
        ],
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
        if ('${b['completionSummary'] ?? ''}'.isNotEmpty) ...[
          SectionTitle(context.t('Work completed', 'ما تم عمله')),
          Text('${b['completionSummary']}', style: const TextStyle(height: 1.6)),
          const Gap(16)
        ],
        if (service['createsRecord'] == true) RowItem(icon: 'navigation--logbook', title: context.t('Added to your Logbook', 'أُضيف إلى سجل سيارتك'), onTap: () => context.push('/logbook/chapter/08')),
      ],
      if (status == 'NO_SHOW') ActionButton(context.t('Book again', 'احجز مرة أخرى'), onPressed: () async => context.push('/access/partner/${partner['id']}')),
      for (final q in quotes.where((q) => q['status'] != 'PENDING')) Padding(padding: const EdgeInsets.only(top: 14), child: _extraWork(context, ref, q)),
      JobCare(jobKey: 'booking:$id', completed: status == 'COMPLETED'),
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

  /// Extra work found during the job. It never starts, and the price never changes, before a clear answer.
  Widget _extraWork(BuildContext context, WidgetRef ref, Map q) {
    final c = context.c;
    final pending = q['status'] == 'PENDING';
    final base = q['originalEgp'] as num?, extra = q['additionalEgp'] as num;
    final (label, tone) = switch (q['status']) {
      'PENDING' => (context.t('Needs your answer', 'في انتظار ردك'), Tone.wait),
      'APPROVED' => (context.t('Approved', 'وافقت عليه'), Tone.good),
      'DECLINED' => (context.t('Declined', 'رفضته'), Tone.calm),
      'EXPIRED' => (context.t('Expired', 'انتهت مدته'), Tone.calm),
      _ => (context.t('Withdrawn', 'سحبه الشريك'), Tone.calm),
    };
    Widget line(String name, String value, {bool strong = false}) => Padding(
          padding: const EdgeInsets.symmetric(vertical: 5),
          child: Row(
            children: [
              Expanded(child: Text(name, style: TextStyle(fontSize: 14, color: strong ? c.text : c.textSecondary, fontWeight: strong ? FontWeight.w600 : null))),
              Text(value, style: TextStyle(fontSize: strong ? 18 : 14.5, fontWeight: FontWeight.w600, color: strong ? c.accent : c.text)),
            ],
          ),
        );
    Future<void> answer(bool approve) => _send(ref, (api) => api.post('/bookings/$id/work-quotes/${q['id']}/respond', {'approve': approve}));

    return Padding(
      padding: const EdgeInsets.only(bottom: 14),
      child: SterzoCard(
        border: pending ? c.accent : null,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(children: [Expanded(child: Text(context.t('Extra work', 'شغل إضافي'), style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600))), StatusChip(label, tone: tone)]),
            const Gap(8),
            Text('${q['reason']}', style: TextStyle(fontSize: 14.5, height: 1.55, color: c.textSecondary)),
            if (q['photoUrl'] != null) ...[
              const Gap(12),
              GestureDetector(
                onTap: () => openFile(context, q['photoUrl'] as String?, title: context.t('Extra work', 'شغل إضافي')),
                child: ClipRRect(borderRadius: BorderRadius.circular(10), child: AspectRatio(aspectRatio: 1.8, child: RemoteImage(q['photoUrl'] as String?))),
              ),
            ],
            const Gap(8),
            if (pending) ...[
              if (base != null) line(context.t('Agreed price', 'السعر المتفق عليه'), context.egp(base)),
              line(context.t('Extra work', 'الشغل الإضافي'), '+ ${context.egp(extra)}'),
              Divider(color: c.border, height: 14),
              line(context.t('New total', 'الإجمالي الجديد'), context.egp((q['totalEgp'] as num?) ?? (base ?? 0) + extra), strong: true),
              const Gap(4),
              Text('${context.t('Valid until', 'ساري حتى')} ${context.dateTime(q['expiresAt'])}', style: TextStyle(fontSize: 12.5, color: c.textMuted)),
              const Gap(14),
              ActionButton(context.t('Approve', 'موافق'), onPressed: () => answer(true)),
              const Gap(8),
              ActionButton(context.t('Decline', 'رفض'), look: ButtonLook.outline, onPressed: () => answer(false)),
              const Gap(8),
              Center(
                  child: Text(context.t('If you decline, the agreed work continues.', 'لو رفضت، الشغل المتفق عليه هيكمل عادي.'),
                      textAlign: TextAlign.center, style: TextStyle(fontSize: 12.5, color: c.textMuted))),
            ] else
              line(context.t('Extra cost', 'التكلفة الإضافية'), '+ ${context.egp(extra)}'),
          ],
        ),
      ),
    );
  }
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
