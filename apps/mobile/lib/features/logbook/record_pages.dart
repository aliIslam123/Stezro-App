import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import '../../core/api.dart';
import '../../core/format.dart';
import '../../core/labels.dart';
import '../../core/state.dart';
import '../../core/theme.dart';
import '../../core/ui.dart';
import '../attachments.dart';
import '../media.dart';
import '../mileage_field.dart';
import '../file_page.dart';
import 'logbook_tab.dart';

class RecordPage extends ConsumerWidget {
  final String id;
  const RecordPage({super.key, required this.id});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    // A notification may be about any of the owner's vehicles, not only the selected one.
    final vehicles = (ref.watch(dataProvider('/garage')).valueOrNull?['vehicles'] as List?)?.cast<Map>() ?? const [];
    Map? record;
    Map? vehicle;
    AsyncValue<Json> data = const AsyncValue.loading();
    for (final v in vehicles) {
      data = ref.watch(dataProvider(logbookPath(v)));
      record = (data.valueOrNull?['records'] as List?)?.cast<Map>().where((r) => r['id'] == id).firstOrNull;
      if (record != null) {
        vehicle = v;
        break;
      }
    }
    final r = record;
    return SterzoPage(
      title: context.t('Record details', 'تفاصيل السجل'),
      tab: 1,
      children: loaded(context, data, () => ref.invalidate(dataProvider), (_) {
        if (r == null) return [EmptyState(icon: 'logbook--records-timeline', title: context.t('This record is not available.', 'هذا السجل غير متاح.'))];
        final (state, tone) = context.recordState(r['state'] as String);
        final photos = (r['photos'] as List? ?? const []).map((p) => {'url': p, 'title': r['recordType'], 'titleAr': null}).toList();
        final open = r['sourceType'] == 'OWNER' && (r['state'] == 'DRAFT' || r['state'] == 'NEEDS_UPDATE');
        return [
          VehicleLine(vehicle),
          Headline('${r['recordType']}'),
          const Gap(12),
          Align(alignment: AlignmentDirectional.centerStart, child: StatusChip(state, tone: tone)),
          if ('${r['reviewerNotes'] ?? ''}'.isNotEmpty) ...[const Gap(16), NoteStrip('${context.t('Sterzo review', 'مراجعة ستيرزو')}: ${r['reviewerNotes']}')],
          const Gap(10),
          Facts([
            (context.t('Date', 'التاريخ'), context.date(r['recordDate'])),
            (context.t('Mileage', 'العداد'), r['mileage'] == null ? null : context.km(r['mileage'] as num)),
            (context.t('Provider', 'مقدم الخدمة'), r['providerName'] as String?),
            (context.t('Amount', 'المبلغ'), r['amountEgp'] == null ? null : context.egp(r['amountEgp'] as num)),
            (context.t('Source', 'المصدر'), context.recordSource(r['sourceType'] as String)),
          ]),
          if ('${r['notes'] ?? ''}'.isNotEmpty) ...[SectionTitle(context.t('Notes', 'ملاحظات')), Text('${r['notes']}', style: const TextStyle(height: 1.6))],
          if (photos.isNotEmpty) ...[
            SectionTitle(context.t('Photographs', 'الصور')),
            SizedBox(
              height: 96,
              child: ListView.separated(
                scrollDirection: Axis.horizontal,
                itemCount: photos.length,
                separatorBuilder: (_, __) => const SizedBox(width: 10),
                itemBuilder: (_, i) => GestureDetector(
                  onTap: () => openViewer(context, photos, i),
                  child: ClipRRect(borderRadius: BorderRadius.circular(10), child: AspectRatio(aspectRatio: 1.3, child: RemoteImage(photos[i]['url'] as String?))),
                ),
              ),
            ),
          ],
          const Gap(20),
          if (r['documentUrl'] != null)
            ActionButton(context.t('Open document', 'فتح المستند'), look: ButtonLook.outline, icon: LucideIcons.fileText, onPressed: () => openFile(context, r['documentUrl'] as String?)),
          if (open) _Resubmit(id: id, path: logbookPath(vehicle!), draft: r['state'] == 'DRAFT'),
          const Gap(16),
          NoteStrip(
            r['state'] == 'VERIFIED'
                ? context.t('Verification applies to this documented record.', 'التوثيق يخص هذا السجل المحدد.')
                : context.t('Sterzo reviews owner submissions before marking them verified.', 'تراجع ستيرزو ما يضيفه المالك قبل توثيقه.'),
          ),
        ];
      }),
    );
  }
}

/// Answering a review: add the missing detail or file, then send the record back.
class _Resubmit extends ConsumerStatefulWidget {
  final String id, path;
  final bool draft;
  const _Resubmit({required this.id, required this.path, required this.draft});
  @override
  ConsumerState<_Resubmit> createState() => _ResubmitState();
}

class _ResubmitState extends ConsumerState<_Resubmit> {
  final _notes = TextEditingController();
  final _files = Attachments(max: 1, allowPdf: true);

  @override
  void dispose() {
    _notes.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(top: 22),
        child: Column(
          children: [
            LabeledField(label: context.t('Added details (optional)', 'تفاصيل إضافية (اختياري)'), controller: _notes, maxLines: 4, maxLength: 1000),
            AttachmentPicker(attachments: _files, label: context.t('Attach invoice or photo', 'أرفق فاتورة أو صورة')),
            const Gap(14),
            ActionButton(
              context.t('Send for review', 'إرسال للمراجعة'),
              onPressed: () async {
                final api = ref.read(apiProvider);
                final paths = await _files.upload(api);
                await api.post('/logbook/records/${widget.id}/submit', {
                  if (_notes.text.trim().isNotEmpty) 'notes': _notes.text.trim(),
                  if (paths.isNotEmpty) 'documentPath': paths.first,
                });
                ref.invalidate(dataProvider(widget.path));
                if (context.mounted) toast(context, context.t('Sent for review.', 'تم الإرسال للمراجعة.'));
              },
            ),
          ],
        ),
      );
}

class AddRecordPage extends ConsumerStatefulWidget {
  final String? type, notes;
  const AddRecordPage({super.key, this.type, this.notes});
  @override
  ConsumerState<AddRecordPage> createState() => _AddRecordPageState();
}

class _AddRecordPageState extends ConsumerState<AddRecordPage> {
  final _form = GlobalKey<FormState>();
  final _other = TextEditingController();
  final _mileage = TextEditingController();
  final _provider = TextEditingController();
  late final _notes = TextEditingController(text: widget.notes);
  final _files = Attachments(max: 5, allowPdf: true);
  DateTime _date = DateTime.now();
  late String _type = widget.type ?? 'Routine maintenance';

  static const _types = [
    ('Routine maintenance', 'صيانة دورية'),
    ('Oil service', 'تغيير زيت'),
    ('Brakes', 'فرامل'),
    ('Tyres', 'إطارات'),
    ('Battery', 'بطارية'),
    ('Repair', 'إصلاح'),
    ('Inspection', 'فحص'),
    ('Modification', 'تعديل'),
    ('Other', 'أخرى'),
  ];

  @override
  void dispose() {
    for (final c in [_other, _mileage, _provider, _notes]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _submit(String vehicleId) async {
    if (!_form.currentState!.validate()) return;
    final api = ref.read(apiProvider);
    final paths = await _files.upload(api);
    final documents = paths.where((p) => p.toLowerCase().endsWith('.pdf')).toList();
    final photos = paths.where((p) => !p.toLowerCase().endsWith('.pdf')).toList();
    await api.post('/vehicles/$vehicleId/logbook/records', {
      'recordType': _type == 'Other' ? _other.text.trim() : _type,
      'recordDate': _date.toIso8601String(),
      if (_mileage.text.trim().isNotEmpty) 'mileage': parseWhole(_mileage.text),
      'providerName': _provider.text.trim(),
      if (_notes.text.trim().isNotEmpty) 'notes': _notes.text.trim(),
      // The first file is the evidence a reviewer opens.
      if (paths.isNotEmpty) 'documentPath': documents.isNotEmpty ? documents.first : photos.removeAt(0),
      'photos': photos,
    });
    ref.invalidate(dataProvider);
    if (!mounted) return;
    toast(context, context.t('Submitted. Sterzo will review it.', 'تم الإرسال. ستراجعه ستيرزو.'));
    goBack(context, 1);
  }

  @override
  Widget build(BuildContext context) {
    final vehicle = ref.watch(vehicleProvider);
    String? required(String v) => v.trim().length < 2 ? context.t('Required', 'مطلوب') : null;
    return SterzoPage(
      title: context.t('Add to Logbook', 'أضف إلى السجل'),
      tab: 1,
      children: [
        VehicleLine(vehicle),
        Headline(context.t('Record a service.', 'سجّل خدمة تمت.')),
        const Gap(20),
        Form(
          key: _form,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(context.t('Record type', 'نوع السجل'), style: TextStyle(fontSize: 13, color: context.c.textSecondary)),
              const Gap(4),
              FilterStrip(options: [for (final (en, ar) in _types) (en, context.t(en, ar))], selected: _type, onChanged: (v) => setState(() => _type = v)),
              const Gap(14),
              if (_type == 'Other') LabeledField(label: context.t('What was done', 'ما الذي تم'), controller: _other, validate: required),
              DateField(label: context.t('Service date', 'تاريخ الخدمة'), value: _date, last: DateTime.now(), onChanged: (d) => setState(() => _date = d)),
              LabeledField(
                label: context.t('Mileage at that time (km, optional)', 'العداد وقتها (كم، اختياري)'),
                controller: _mileage,
                keyboard: TextInputType.number,
                forceLtr: true,
                validate: (v) => v.trim().isEmpty || parseWhole(v) != null ? null : context.t('Numbers only', 'أرقام فقط'),
              ),
              LabeledField(label: context.t('Provider', 'مقدم الخدمة'), hint: context.t('Workshop or person', 'الورشة أو الشخص'), controller: _provider, validate: required),
              LabeledField(label: context.t('Notes (optional)', 'ملاحظات (اختياري)'), controller: _notes, maxLines: 5, maxLength: 1000),
            ],
          ),
        ),
        AttachmentPicker(attachments: _files, label: context.t('Attach invoice or photo', 'أرفق فاتورة أو صورة')),
        const Gap(16),
        ActionButton(context.t('Submit record', 'إرسال السجل'), onPressed: vehicle == null ? null : () => _submit(vehicle['id'] as String)),
        const Gap(16),
        NoteStrip(context.t('Your submission is marked as owner submitted until Sterzo reviews it.', 'يظهر السجل كإضافة من المالك حتى تراجعه ستيرزو.')),
      ],
    );
  }
}

class MileagePage extends ConsumerWidget {
  const MileagePage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final vehicle = ref.watch(vehicleProvider);
    final path = vehicle == null ? '/garage' : logbookPath(vehicle);
    return SterzoPage(
      title: context.t('Mileage history', 'تاريخ العداد'),
      tab: 1,
      onRefresh: () => ref.refresh(dataProvider(path).future),
      children: loaded(context, ref.watch(dataProvider(path)), () => ref.invalidate(dataProvider(path)), (d) {
        final v = d['vehicle'] as Map?;
        if (v == null) return const [];
        final readings = (d['mileage'] as List).cast<Map>();
        return [
          VehicleLine(v),
          Headline(context.km(v['mileage'] as num)),
          const Gap(4),
          Muted('${context.t('Last recorded', 'آخر قراءة')} · ${context.date(v['mileageUpdatedAt'])}'),
          const Gap(20),
          MileageField(vehicleId: v['id'] as String),
          SectionTitle(context.t('Previous readings', 'القراءات السابقة')),
          if (readings.isEmpty) Muted(context.t('No readings yet.', 'لا توجد قراءات بعد.')),
          for (final m in readings)
            RowItem(
              icon: m['status'] == 'ACCEPTED' ? 'garage--mileage' : 'status--pending',
              title: context.km(m['value'] as num),
              subtitle: '${context.date(m['recordedAt'])} · ${context.recordSource(m['source'] as String)}',
              trailing: switch (m['status']) {
                'CONFLICT' => StatusChip(context.t('In review', 'قيد المراجعة'), tone: Tone.wait),
                'REJECTED' => StatusChip(context.t('Not accepted', 'لم تُقبل'), tone: Tone.bad),
                _ => null,
              },
            ),
          const Gap(16),
          NoteStrip(context.t('Previous readings remain part of the record.', 'تبقى القراءات السابقة جزءًا من السجل.')),
        ];
      }),
    );
  }
}
