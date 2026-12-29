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
import '../mileage_field.dart';
import 'pulse_tab.dart';

class EventsPage extends ConsumerStatefulWidget {
  final String? category;
  const EventsPage({super.key, this.category});
  @override
  ConsumerState<EventsPage> createState() => _EventsPageState();
}

class _EventsPageState extends ConsumerState<EventsPage> {
  late String _filter = eventIcons.containsKey(widget.category) ? widget.category! : 'ALL';

  @override
  Widget build(BuildContext context) {
    final vehicle = ref.watch(vehicleProvider);
    final path = vehicle == null ? '/garage' : pulsePath(vehicle);
    return SterzoPage(
      title: context.t('Pulse Events', 'أحداث النبض'),
      icon: 'navigation--pulse',
      tab: 2,
      onRefresh: () => ref.refresh(dataProvider(path).future),
      action: IconButton(
        tooltip: context.t('Add reminder', 'أضف تذكيرًا'),
        icon: Icon(LucideIcons.plus, color: context.c.pulseText),
        onPressed: vehicle == null ? null : () => context.push('/pulse/reminder/new'),
      ),
      children: [
        FilterStrip(
          pulse: true,
          options: [('ALL', context.t('All', 'الكل')), for (final k in eventIcons.keys) (k, context.eventCategory(k))],
          selected: _filter,
          onChanged: (v) => setState(() => _filter = v),
        ),
        const Gap(8),
        ...loaded(context, ref.watch(dataProvider(path)), () => ref.invalidate(dataProvider(path)), _content),
      ],
    );
  }

  List<Widget> _content(Json d) {
    if (d['open'] == null) return const [];
    bool match(Map e) => _filter == 'ALL' || e['category'] == _filter;
    final open = (d['open'] as List).cast<Map>().where(match).toList();
    final due = open.where((e) => e['needsAction'] == true).toList();
    // A date puts an event on the calendar; an event known only by distance is listed without one.
    final ahead = open.where((e) => e['needsAction'] != true && e['dueDate'] == null).toList();
    final shown = due.map((e) => e['id']).toSet();
    final calendar = (d['calendar'] as List? ?? const []).cast<Map>().where((i) => match(i) && !shown.contains(i['id'])).toList();
    final recent = (d['recent'] as List).cast<Map>().where(match).toList();
    List<Widget> section(String title, List<Map> events) => [
          if (events.isNotEmpty) SectionTitle(title),
          for (final e in events)
            RowItem(
              icon: eventIcons[e['category']] ?? 'pulse--care',
              title: context.pick(e['title'], e['titleAr']),
              subtitle: eventDetail(context, e),
              onTap: () => context.push(eventRoute(e)),
            ),
        ];
    return [
      ...section(context.t('Needs attention', 'يحتاج انتباهك'), due),
      if (calendar.isNotEmpty) SectionTitle(context.t('Coming up', 'القادم')),
      for (final i in calendar) _CalendarRow(item: i),
      ...section(calendar.isEmpty ? context.t('Upcoming', 'قادم') : context.t('By mileage', 'حسب العداد'), ahead),
      if (_filter == 'ALL' || _filter == 'OWNERSHIP')
        RowItem(icon: LucideIcons.bellPlus, iconColor: context.c.pulse, title: context.t('Add your own reminder', 'أضف تذكيرك الخاص'), divider: false, onTap: () => context.push('/pulse/reminder/new')),
      if (recent.isNotEmpty) SectionTitle(context.t('Recent events', 'أحداث سابقة')),
      for (final e in recent)
        RowItem(
          icon: e['kind'] == 'MILEAGE' ? 'garage--mileage' : 'pulse--inspection-verified',
          iconColor: context.c.pulse,
          title: context.pick(e['title'], e['titleAr']),
          subtitle: recentDetail(context, e),
          onTap: () => context.push(recentRoute(e)),
        ),
      if (open.isEmpty && recent.isEmpty)
        EmptyState(
          icon: 'pulse--checklist',
          title: context.t('Nothing here for now.', 'لا يوجد شيء هنا الآن.'),
          action: _filter == 'ALL' ? null : context.t('Show all events', 'عرض كل الأحداث'),
          onAction: () => setState(() => _filter = 'ALL'),
        ),
      if (_filter == 'ALL' || _filter == 'OWNERSHIP') ...[
        const Gap(24),
        RowItem(
          icon: 'pulse--checklist',
          title: context.t('Value Preservation', 'الحفاظ على القيمة'),
          subtitle: context.t('Keep your record complete', 'حافظ على سجلك مكتملًا'),
          divider: false,
          onTap: () => context.push('/pulse/preservation'),
        ),
      ],
    ];
  }
}

/// One dated line: the day on the side, what it is, and whether it is an appointment or the owner's own note.
class _CalendarRow extends StatelessWidget {
  final Map item;
  const _CalendarRow({required this.item});

  @override
  Widget build(BuildContext context) {
    final c = context.c;
    final at = parseDate(item['at'])!;
    final (route, tag) = switch (item['kind']) {
      'BOOKING' => ('/bookings/${item['id']}', context.t('Appointment', 'موعد مؤكد')),
      'PERSONAL' => ('/pulse/reminder/${item['id']}', context.t('Your reminder', 'تذكيرك')),
      _ => ('/pulse/event/${item['id']}', null),
    };
    final time = item['hasTime'] == true ? ltr('${'${at.hour}'.padLeft(2, '0')}:${'${at.minute}'.padLeft(2, '0')}') : null;
    return InkWell(
      onTap: () => context.push(route),
      child: Container(
        padding: const EdgeInsets.symmetric(vertical: 12),
        decoration: BoxDecoration(border: Border(bottom: BorderSide(color: c.border, width: .6))),
        child: Row(
          children: [
            SizedBox(
              width: 46,
              child: Column(
                children: [
                  Text('${at.day}', style: TextStyle(fontSize: 22, height: 1.1, fontWeight: FontWeight.w500, color: c.pulseText)),
                  Text(context.month(at), style: TextStyle(fontSize: 12, color: c.textSecondary)),
                ],
              ),
            ),
            const SizedBox(width: 14),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(context.pick(item['title'], item['titleAr']), style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600, height: 1.35)),
                  const Gap(2),
                  Text(
                    [if (time != null) time, if (tag != null) tag else context.eventCategory('${item['category']}'), if (item['by'] != null) isolate(context.pick(item['by'], item['byAr']))].join(' · '),
                    style: TextStyle(fontSize: 13, color: c.textSecondary, height: 1.4),
                  ),
                ],
              ),
            ),
            const SizedBox(width: 8),
            Chevron(color: c.pulse),
          ],
        ),
      ),
    );
  }
}

class EventPage extends ConsumerWidget {
  final String id;
  const EventPage({super.key, required this.id});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final path = '/pulse/events/$id';
    return SterzoPage(
      title: context.t('Pulse Event', 'حدث النبض'),
      icon: 'navigation--pulse',
      tab: 2,
      onRefresh: () => ref.refresh(dataProvider(path).future),
      children: loaded(context, ref.watch(dataProvider(path)), () => ref.invalidate(dataProvider(path)), (e) => _content(context, ref, e)),
    );
  }

  List<Widget> _content(BuildContext context, WidgetRef ref, Json e) {
    final c = context.c;
    final vehicle = e['vehicle'] as Map;
    final done = const ['COMPLETED', 'DISMISSED', 'WITHDRAWN'].contains(e['status']);
    final km = e['kmRemaining'] as num?;
    final days = e['daysRemaining'] as int?;
    final overdue = (km != null && km <= 0) || (days != null && days < 0);
    final (chip, tone) = done
        ? (e['status'] == 'COMPLETED' ? (context.t('Completed', 'اكتمل'), Tone.good) : (context.t('No longer active', 'لم يعد مطلوبًا'), Tone.calm))
        : overdue
            ? (context.t('Due', 'مستحق'), Tone.bad)
            : e['needsAction'] == true
                ? (context.t('Needs attention', 'يحتاج انتباهك'), Tone.wait)
                : (context.t('Upcoming', 'قادم'), Tone.calm);

    // The nearer condition leads. A passed date is never hidden behind a comfortable distance.
    final showKm = km != null && !(days != null && days < 0 && km > 0);
    final (big, small) = done
        ? (e['status'] == 'COMPLETED' ? (context.date(e['completedAt'] ?? e['updatedAt']), context.t('Completed on', 'تاريخ الإكمال')) : ('', ''))
        : showKm
            ? (context.km(km.abs()), km <= 0 ? context.t('Past the scheduled service', 'بعد موعد الصيانة المحدد') : context.t('Until scheduled service', 'حتى موعد الصيانة'))
            : e['dueDate'] != null
                ? (context.date(e['dueDate']), days != null && days >= 0 ? context.t('${context.days(days)} left', 'باقي ${context.days(days)}') : context.t('This date has passed', 'مر هذا التاريخ'))
                : ('', '');

    final start = e['intervalStartMileage'] as num?;
    final target = e['dueMileage'] as num?;
    final now = e['mileage'] as num;
    final service = e['serviceCategory'] as String?;
    final last = e['lastRecord'] as Map?;
    final coverageId = e['coverageId'] as String?;
    final description = context.pick(e['description'] ?? e['reason'], e['descriptionAr'] ?? e['reasonAr']);

    return [
      Row(
        children: [
          Text(context.eventCategory(e['category'] as String), style: TextStyle(fontSize: 13, color: c.textSecondary, fontWeight: FontWeight.w600)),
          const SizedBox(width: 12),
          Flexible(child: StatusChip(chip, tone: tone)),
        ],
      ),
      const Gap(12),
      Headline(context.pick(e['title'], e['titleAr'])),
      const Gap(4),
      VehicleLine(vehicle),
      if (big.isNotEmpty) ...[
        const Gap(14),
        Text(big, style: const TextStyle(fontSize: 36, height: 1.15, fontWeight: FontWeight.w400, letterSpacing: -.5)),
        const Gap(4),
        Muted(small),
      ],
      // A track appears only when both ends of the interval are recorded.
      if (!done && start != null && target != null && target > start) ...[
        const Gap(18),
        _Track(value: ((now - start) / (target - start)).clamp(0.0, 1.0).toDouble()),
        const Gap(8),
        Row(
          children: [
            Expanded(child: _ends(context, context.km(start), context.t('Last service', 'آخر صيانة'), CrossAxisAlignment.start)),
            Expanded(child: _ends(context, context.km(target), context.t('Scheduled', 'الموعد القادم'), CrossAxisAlignment.end)),
          ],
        ),
      ],
      if (!done && target != null) ...[
        const Gap(14),
        Muted('${context.t('Recorded mileage', 'العداد المسجل')}: ${context.km(now)} · ${context.date(e['mileageUpdatedAt'])}'),
      ],
      if (showKm && !done && e['dueDate'] != null) ...[
        const Gap(4),
        Muted('${context.t('Or by', 'أو قبل')} ${context.date(e['dueDate'])}${context.t(', whichever comes first', '، أيهما أقرب')}'),
      ],
      const Gap(16),
      if (description.isNotEmpty) RowItem(icon: 'booking--calendar', title: description),
      const Gap(18),
      if (coverageId != null)
        ActionButton(context.t('View coverage', 'عرض التغطية'), look: ButtonLook.pulse, onPressed: () async => context.push('/pulse/coverage/$coverageId'))
      else if (!done && e['systemType'] == 'HISTORY')
        ActionButton(context.t('Add the record', 'أضف السجل'), look: ButtonLook.pulse, onPressed: () async => context.push('/logbook/record/new'))
      else if (!done && service != null)
        ActionButton(context.t('Request service', 'اطلب الخدمة'), look: ButtonLook.pulse, onPressed: () async => context.push('/access/services/$service?event=$id')),
      if (!done && (target != null || (e['category'] == 'OWNERSHIP' && e['systemType'] != 'HISTORY'))) ...[
        const Gap(24),
        MileageField(vehicleId: vehicle['id'] as String, pulse: true),
      ],
      const Gap(14),
      if (last != null)
        RowItem(
          icon: 'logbook--documents',
          title: context.t('Last service record', 'آخر سجل صيانة'),
          subtitle: '${last['recordType']} · ${context.date(last['recordDate'])}',
          onTap: () => context.push('/logbook/record/${last['id']}'),
        ),
      if (!done && e['category'] == 'OPPORTUNITY') ...[
        const Gap(14),
        ActionButton(
          context.t('Hide this suggestion', 'إخفاء هذا الاقتراح'),
          look: ButtonLook.outline,
          onPressed: () async {
            await ref.read(apiProvider).patch('/pulse/events/$id', {'status': 'DISMISSED'});
            ref.invalidate(dataProvider);
            if (context.mounted) goBack(context, 2);
          },
        ),
      ],
    ];
  }

  Widget _ends(BuildContext context, String value, String label, CrossAxisAlignment align) => Column(
        crossAxisAlignment: align,
        children: [Text(value, style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w600)), Text(label, style: TextStyle(fontSize: 12.5, color: context.c.textSecondary))],
      );
}

class _Track extends StatelessWidget {
  final double value;
  const _Track({required this.value});

  @override
  Widget build(BuildContext context) => Semantics(
        label: context.t('${(value * 100).round()}% of the service interval', '${(value * 100).round()}% من فترة الصيانة'),
        child: TweenAnimationBuilder<double>(
          tween: Tween(begin: context.reduceMotion ? value : 0, end: value),
          duration: const Duration(milliseconds: 600),
          curve: Curves.easeOutCubic,
          builder: (context, t, _) => SizedBox(
            height: 14,
            child: Stack(
              alignment: AlignmentDirectional.centerStart,
              children: [
                Container(height: 4, decoration: BoxDecoration(color: context.c.border, borderRadius: BorderRadius.circular(2))),
                FractionallySizedBox(widthFactor: t, child: Container(height: 4, decoration: BoxDecoration(color: context.c.pulse, borderRadius: BorderRadius.circular(2)))),
                Align(
                  alignment: AlignmentDirectional(t * 2 - 1, 0),
                  child: Container(width: 14, height: 14, decoration: BoxDecoration(shape: BoxShape.circle, color: context.c.text, border: Border.all(color: context.c.pulse, width: 2))),
                ),
              ],
            ),
          ),
        ),
      );
}

class CheckInPage extends ConsumerStatefulWidget {
  const CheckInPage({super.key});
  @override
  ConsumerState<CheckInPage> createState() => _CheckInPageState();
}

class _CheckInPageState extends ConsumerState<CheckInPage> {
  final _form = GlobalKey<FormState>();
  final _mileage = TextEditingController();
  final _note = TextEditingController();
  final _key = Api.newKey();
  bool? _service;

  @override
  void dispose() {
    _mileage.dispose();
    _note.dispose();
    super.dispose();
  }

  Future<void> _submit(String vehicleId) async {
    if (!_form.currentState!.validate()) return;
    if (_service == null) {
      toast(context, context.t('Answer the service question first.', 'أجب عن سؤال الصيانة أولًا.'));
      return;
    }
    final res = await ref.read(apiProvider).post('/vehicles/$vehicleId/check-in', {
      'mileage': parseWhole(_mileage.text),
      'hadService': _service,
      if (_note.text.trim().isNotEmpty) 'note': _note.text.trim(),
      'idempotencyKey': _key,
    });
    ref.invalidate(dataProvider);
    if (!mounted) return;
    toast(
      context,
      res['status'] == 'ACCEPTED'
          ? context.t('Thank you. Your record is up to date.', 'شكرًا لك. سجلك محدث.')
          : context.t('This reading will be reviewed by Sterzo.', 'ستراجع ستيرزو هذه القراءة.'),
    );
    if (res['needsRecord'] == true) {
      context.pushReplacement('/logbook/record/new');
    } else {
      goBack(context, 2);
    }
  }

  @override
  Widget build(BuildContext context) {
    final vehicle = ref.watch(vehicleProvider);
    Widget answer(bool value, String label) => Expanded(
          child: Semantics(
            inMutuallyExclusiveGroup: true,
            checked: _service == value,
            child: OutlinedButton(
              onPressed: () => setState(() => _service = value),
              style: OutlinedButton.styleFrom(
                foregroundColor: _service == value ? context.c.pulseText : context.c.text,
                backgroundColor: _service == value ? context.c.pulse.withValues(alpha: .16) : null,
                side: BorderSide(color: _service == value ? context.c.pulse : context.c.border),
              ),
              child: Text(label),
            ),
          ),
        );
    return SterzoPage(
      title: context.t('Ownership check-in', 'تحديث بيانات الملكية'),
      icon: 'navigation--pulse',
      tab: 2,
      children: vehicle == null
          ? const [Skeleton()]
          : [
              VehicleLine(vehicle),
              Headline(context.t('A quick update.', 'تحديث سريع.')),
              const Gap(10),
              RowItem(icon: 'booking--calendar', title: context.t('Last recorded', 'آخر قراءة'), subtitle: '${context.km(vehicle['mileage'] as num)} · ${context.date(vehicle['mileageUpdatedAt'])}'),
              const Gap(18),
              Form(
                key: _form,
                child: LabeledField(
                  label: context.t('Current mileage (km)', 'العداد الحالي (كم)'),
                  hint: context.t('Enter current mileage', 'اكتب قراءة العداد'),
                  controller: _mileage,
                  keyboard: TextInputType.number,
                  forceLtr: true,
                  validate: (v) => (parseWhole(v) ?? 0) > 0 ? null : context.t('Enter the reading in numbers', 'اكتب القراءة بالأرقام'),
                ),
              ),
              Text(context.t('Any service since your last update?', 'هل تمت أي صيانة منذ آخر تحديث؟'), style: TextStyle(fontSize: 13, color: context.c.textSecondary)),
              const Gap(8),
              Row(children: [answer(false, context.t('No', 'لا')), const SizedBox(width: 10), answer(true, context.t('Yes', 'نعم'))]),
              const Gap(18),
              LabeledField(label: context.t('Anything else? (optional)', 'أي شيء آخر؟ (اختياري)'), hint: context.t('Add a note', 'أضف ملاحظة'), controller: _note, maxLines: 3, maxLength: 500),
              ActionButton(context.t('Submit update', 'إرسال التحديث'), look: ButtonLook.pulse, onPressed: () => _submit(vehicle['id'] as String)),
              Center(child: TextButton(onPressed: () => goBack(context, 2), style: TextButton.styleFrom(foregroundColor: context.c.textSecondary), child: Text(context.t('Not now', 'ليس الآن')))),
            ],
    );
  }
}

/// Only actions that apply to this record today. No score, no percentage.
class PreservationPage extends ConsumerWidget {
  const PreservationPage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final vehicle = ref.watch(vehicleProvider);
    final path = vehicle == null ? '/garage' : pulsePath(vehicle);
    return SterzoPage(
      title: context.t('Value Preservation', 'الحفاظ على القيمة'),
      icon: 'navigation--pulse',
      tab: 2,
      onRefresh: () => ref.refresh(dataProvider(path).future),
      children: loaded(context, ref.watch(dataProvider(path)), () => ref.invalidate(dataProvider(path)), (d) {
        if (d['open'] == null) return const [];
        final open = (d['open'] as List).cast<Map>();
        final updated = parseDate(d['mileageUpdatedAt']);
        final stale = updated == null || DateTime.now().difference(updated).inDays >= 30;
        final care = open.where((e) => e['category'] == 'CARE' || e['category'] == 'ATTENTION').firstOrNull;
        final cover = open.where((e) => e['category'] == 'COVERAGE').firstOrNull;
        final hasRecords = (d['recent'] as List).cast<Map>().any((e) => e['kind'] == 'RECORD');
        final rows = [
          if (stale)
            RowItem(icon: 'garage--mileage', title: context.t('Update mileage', 'حدّث العداد'), subtitle: '${context.t('Last updated', 'آخر تحديث')} ${context.date(d['mileageUpdatedAt'])}', onTap: () => context.push('/pulse/check-in')),
          if (!hasRecords)
            RowItem(icon: 'booking--add-record', title: context.t('Add a service record', 'أضف سجل صيانة'), subtitle: context.t('Upload an invoice if available', 'أرفق الفاتورة لو متوفرة'), onTap: () => context.push('/logbook/record/new')),
          if (care != null)
            RowItem(icon: 'pulse--maintenance', title: context.t('Review maintenance', 'راجع الصيانة'), subtitle: '${context.pick(care['title'], care['titleAr'])} · ${eventDetail(context, care)}', onTap: () => context.push(eventRoute(care))),
          if (cover != null)
            RowItem(icon: 'pulse--coverage', title: context.t('Review coverage', 'راجع التغطية'), subtitle: '${context.pick(cover['title'], cover['titleAr'])} · ${eventDetail(context, cover)}', onTap: () => context.push(eventRoute(cover))),
        ];
        return [
          VehicleLine(vehicle),
          Headline(context.t('Keep your record complete.', 'حافظ على سجلك مكتملًا.')),
          const Gap(16),
          ...rows,
          if (rows.isEmpty) EmptyState(icon: LucideIcons.circleCheck, title: context.t("You're up to date with your recorded ownership information.", 'بيانات ملكيتك المسجلة محدثة.')),
        ];
      }),
    );
  }
}
