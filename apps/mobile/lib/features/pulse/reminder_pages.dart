import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import '../../core/api.dart';
import '../../core/format.dart';
import '../../core/state.dart';
import '../../core/theme.dart';
import '../../core/ui.dart';
import '../logbook/record_pages.dart';
import '../mileage_field.dart';

String repeatLabel(BuildContext context, String recurrence) => switch (recurrence) {
      'DAILY' => context.t('Every day', 'كل يوم'),
      'WEEKLY' => context.t('Every week', 'كل أسبوع'),
      'MONTHLY' => context.t('Every month', 'كل شهر'),
      _ => context.t('Once', 'مرة واحدة'),
    };

String leadLabel(BuildContext context, int minutes) => switch (minutes) {
      0 => context.t('At the time', 'في الموعد'),
      60 => context.t('1 hour before', 'قبلها بساعة'),
      120 => context.t('2 hours before', 'قبلها بساعتين'),
      _ => context.t('1 day before', 'قبلها بيوم'),
    };

/// The owner's own note with a time. It is never a booking or a service that was done.
class ReminderFormPage extends ConsumerStatefulWidget {
  final Json? reminder;
  const ReminderFormPage({super.key, this.reminder});
  @override
  ConsumerState<ReminderFormPage> createState() => _ReminderFormPageState();
}

class _ReminderFormPageState extends ConsumerState<ReminderFormPage> {
  final _form = GlobalKey<FormState>();
  final _key = Api.newKey();
  late final _title = TextEditingController(text: '${widget.reminder?['title'] ?? ''}');
  late final _notes = TextEditingController(text: '${widget.reminder?['notes'] ?? ''}');
  late bool _more = _notes.text.isNotEmpty;
  late DateTime _date;
  late TimeOfDay _time;
  late int _lead = widget.reminder?['leadMinutes'] as int? ?? 60;
  late String _repeat = widget.reminder?['recurrence'] as String? ?? 'NONE';

  @override
  void initState() {
    super.initState();
    final due = parseDate(widget.reminder?['dueAt']);
    final start = due != null && due.isAfter(DateTime.now()) ? due : null;
    final tomorrow = DateTime.now().add(const Duration(days: 1));
    _date = start ?? DateTime(tomorrow.year, tomorrow.month, tomorrow.day);
    _time = due == null ? const TimeOfDay(hour: 10, minute: 0) : TimeOfDay.fromDateTime(due);
  }

  @override
  void dispose() {
    _title.dispose();
    _notes.dispose();
    super.dispose();
  }

  String get _clock => '${'${_time.hour}'.padLeft(2, '0')}:${'${_time.minute}'.padLeft(2, '0')}';

  Future<void> _save(String vehicleId) async {
    if (!_form.currentState!.validate()) return;
    final api = ref.read(apiProvider);
    final body = {
      'title': _title.text.trim(),
      'notes': _notes.text.trim().isEmpty ? null : _notes.text.trim(),
      'date': isoDay(_date),
      'time': _clock,
      'leadMinutes': _lead,
      'recurrence': _repeat,
    };
    if (widget.reminder == null) {
      await api.post('/vehicles/$vehicleId/reminders', {...body, 'idempotencyKey': _key});
    } else {
      await api.patch('/reminders/${widget.reminder!['id']}', body);
    }
    ref.invalidate(dataProvider);
    if (!mounted) return;
    toast(context, context.t('Reminder saved.', 'تم حفظ التذكير.'));
    Navigator.pop(context);
  }

  @override
  Widget build(BuildContext context) {
    final vehicle = ref.watch(vehicleProvider);
    Widget label(String text) => Padding(padding: const EdgeInsets.only(bottom: 4), child: Text(text, style: TextStyle(fontSize: 13, color: context.c.textSecondary)));
    return SterzoPage(
      title: widget.reminder == null ? context.t('New reminder', 'تذكير جديد') : context.t('Edit reminder', 'تعديل التذكير'),
      icon: 'navigation--pulse',
      tab: 2,
      bottom: ActionButton(context.t('Save reminder', 'حفظ التذكير'), look: ButtonLook.pulse, onPressed: vehicle == null ? null : () => _save(vehicle['id'] as String)),
      children: [
        VehicleLine(widget.reminder?['vehicle'] as Map? ?? vehicle),
        const Gap(10),
        Form(
          key: _form,
          child: LabeledField(
            label: context.t('Remind me to', 'ذكرني بـ'),
            hint: context.t('Check the tyre pressure', 'قياس ضغط الإطارات'),
            controller: _title,
            maxLength: 100,
            validate: (v) => v.trim().length < 2 ? context.t('Write a few words', 'اكتب كلمتين') : null,
          ),
        ),
        Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Expanded(
              flex: 3,
              child: DateField(label: context.t('Date', 'التاريخ'), value: _date, first: DateTime.now(), last: DateTime.now().add(const Duration(days: 730)), onChanged: (d) => setState(() => _date = d)),
            ),
            const SizedBox(width: 12),
            Expanded(
              flex: 2,
              child: LabeledField(
                key: ValueKey(_clock),
                label: context.t('Time', 'الوقت'),
                controller: TextEditingController(text: _clock),
                readOnly: true,
                forceLtr: true,
                onTap: () async {
                  final picked = await showTimePicker(context: context, initialTime: _time);
                  if (picked != null) setState(() => _time = picked);
                },
              ),
            ),
          ],
        ),
        label(context.t('Alert me', 'نبهني')),
        FilterStrip(pulse: true, options: [for (final m in const [0, 60, 120, 1440]) (m, leadLabel(context, m))], selected: _lead, onChanged: (v) => setState(() => _lead = v)),
        const Gap(14),
        label(context.t('Repeat', 'التكرار')),
        FilterStrip(pulse: true, options: [for (final r in const ['NONE', 'WEEKLY', 'MONTHLY', 'DAILY']) (r, repeatLabel(context, r))], selected: _repeat, onChanged: (v) => setState(() => _repeat = v)),
        const Gap(14),
        if (_more)
          LabeledField(label: context.t('Note', 'ملاحظة'), controller: _notes, maxLines: 3, maxLength: 500)
        else
          Align(
            alignment: AlignmentDirectional.centerStart,
            child: TextButton.icon(
              onPressed: () => setState(() => _more = true),
              style: TextButton.styleFrom(foregroundColor: context.c.pulseText),
              icon: const Icon(LucideIcons.plus, size: 18),
              label: Text(context.t('Add a note', 'أضف ملاحظة')),
            ),
          ),
      ],
    );
  }
}

class ReminderPage extends ConsumerWidget {
  final String id;
  const ReminderPage({super.key, required this.id});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final path = '/reminders/$id';
    final data = ref.watch(dataProvider(path));
    return SterzoPage(
      title: context.t('Your reminder', 'تذكيرك'),
      icon: 'navigation--pulse',
      tab: 2,
      onRefresh: () => ref.refresh(dataProvider(path).future),
      action: data.valueOrNull?['status'] == 'ACTIVE'
          ? IconButton(
              tooltip: context.t('Edit', 'تعديل'),
              icon: Icon(LucideIcons.pencil, size: 20, color: context.c.pulseText),
              onPressed: () => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => ReminderFormPage(reminder: data.requireValue))),
            )
          : null,
      children: loaded(context, data, () => ref.invalidate(dataProvider(path)), (r) => _content(context, ref, r)),
    );
  }

  List<Widget> _content(BuildContext context, WidgetRef ref, Json r) {
    final active = r['status'] == 'ACTIVE';
    Future<Json> send(String action, [Json? body]) async {
      final res = await ref.read(apiProvider).post('/reminders/$id/$action', body);
      ref.invalidate(dataProvider);
      return res;
    }

    Future<void> snooze(int minutes) async {
      await send('snooze', {'minutes': minutes});
      if (context.mounted) toast(context, context.t('We will remind you again.', 'هنفكرك تاني.'));
    }

    return [
      StatusChip(
        active ? context.t('Set by you', 'ضبطته أنت') : (r['status'] == 'DONE' ? context.t('Done', 'تم') : context.t('Cancelled', 'ملغي')),
        tone: r['status'] == 'DONE' ? Tone.good : Tone.calm,
      ),
      const Gap(12),
      Headline('${r['title']}'),
      const Gap(4),
      VehicleLine(r['vehicle'] as Map),
      const Gap(8),
      Facts([
        (context.t('When', 'الموعد'), context.dateTime(r['dueAt'])),
        (context.t('Alert', 'التنبيه'), leadLabel(context, r['leadMinutes'] as int)),
        (context.t('Repeat', 'التكرار'), repeatLabel(context, '${r['recurrence']}')),
        (context.t('Snoozed until', 'مؤجل حتى'), r['snoozedUntil'] == null ? null : context.dateTime(r['snoozedUntil'])),
        (context.t('Note', 'ملاحظة'), r['notes'] as String?),
      ]),
      const Gap(20),
      if (active) ...[
        ActionButton(
          context.t('Done', 'تم'),
          look: ButtonLook.pulse,
          icon: LucideIcons.check,
          onPressed: () async {
            final res = await send('done');
            if (!context.mounted) return;
            toast(context, res['status'] == 'ACTIVE' ? '${context.t('Done. Next', 'تم. القادم')}: ${context.dateTime(res['dueAt'])}' : context.t('Done.', 'تم.'));
            goBack(context, 2);
          },
        ),
        const Gap(10),
        Row(
          children: [
            Expanded(child: ActionButton(context.t('In 1 hour', 'بعد ساعة'), look: ButtonLook.outline, onPressed: () => snooze(60))),
            const SizedBox(width: 10),
            Expanded(child: ActionButton(context.t('Tomorrow', 'بكرة'), look: ButtonLook.outline, onPressed: () => snooze(1440))),
          ],
        ),
        const Gap(10),
      ],
      // Real work belongs in the Logbook, as the owner's own evidence.
      ActionButton(
        context.t('Add to Logbook', 'أضف إلى السجل'),
        look: ButtonLook.outline,
        icon: LucideIcons.bookOpen,
        onPressed: () async => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => AddRecordPage(notes: '${r['title']}'))),
      ),
      if (active) ...[
        const Gap(10),
        ActionButton(
          context.t('Delete reminder', 'حذف التذكير'),
          look: ButtonLook.danger,
          onPressed: () async {
            final sure = await confirm(
              context,
              title: context.t('Delete this reminder?', 'حذف هذا التذكير؟'),
              text: r['recurrence'] == 'NONE' ? null : context.t('It will stop repeating.', 'سيتوقف التكرار أيضًا.'),
              yes: context.t('Delete', 'حذف'),
              no: context.t('Keep it', 'الإبقاء عليه'),
              danger: true,
            );
            if (!sure) return;
            await send('cancel');
            if (context.mounted) context.canPop() ? context.pop() : context.go('/pulse/events');
          },
        ),
      ],
    ];
  }
}
