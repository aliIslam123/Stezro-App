import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../core/api.dart';
import '../../core/format.dart';
import '../../core/labels.dart';
import '../../core/state.dart';
import '../../core/theme.dart';
import '../../core/ui.dart';
import '../media.dart';
import 'logbook_tab.dart';

Future<void> openFile(BuildContext context, String? url) async {
  if (url == null) return;
  final opened = await launchUrl(Uri.parse(Api.fileUrl(url)), mode: LaunchMode.externalApplication).catchError((_) => false);
  if (!opened && context.mounted) toast(context, context.t('This file could not be opened.', 'تعذر فتح الملف.'));
}

const _specAr = {
  'Engine': 'المحرك',
  'Power': 'القوة',
  'Torque': 'العزم',
  'Transmission': 'ناقل الحركة',
  'Drivetrain': 'نظام الدفع',
  '0-100 km/h': '0-100 كم/س',
  'Fuel tank': 'خزان الوقود',
  'Fuel': 'الوقود',
  'Exterior': 'اللون الخارجي',
  'Interior': 'المقصورة',
  'Wheels': 'الجنوط',
  'Packages': 'الباقات',
  'Options': 'التجهيزات',
};

/// Turns a stored object into label and value rows, whatever it holds.
List<(String, String?)> _rows(BuildContext context, dynamic source) => [
      if (source is Map)
        for (final e in source.entries)
          (
            context.isAr ? (_specAr[e.key] ?? '${e.key}') : '${e.key}',
            e.value is List ? (e.value as List).join('\n') : '${e.value ?? ''}',
          ),
    ];

List<Map> _items(dynamic source) => source is Map && source['items'] is List ? (source['items'] as List).whereType<Map>().toList() : const [];

class ChapterPage extends ConsumerWidget {
  final String code;
  const ChapterPage({super.key, required this.code});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final vehicle = ref.watch(vehicleProvider);
    final path = vehicle == null ? '/garage' : logbookPath(vehicle);
    final data = ref.watch(dataProvider(path));
    final chapters = (data.valueOrNull?['chapters'] as List?)?.cast<Map>() ?? const [];
    final chapter = chapters.where((c) => c['code'] == code).firstOrNull;
    return SterzoPage(
      title: chapter == null ? context.t('Logbook', 'السجل') : context.pick(chapter['title'], chapter['titleAr']),
      tab: 1,
      onRefresh: () => ref.refresh(dataProvider(path).future),
      children: loaded(
        context,
        data,
        () => ref.invalidate(dataProvider(path)),
        (d) => chapter == null
            ? [EmptyState(icon: 'logbook--overview', title: context.t('This chapter is not available.', 'هذا الفصل غير متاح.'))]
            : [
                Eyebrow('${context.t('Chapter $code', 'الفصل $code')} · ${ltr(vehicleName(d['vehicle'] as Map))}'),
                const Gap(8),
                ..._body(context, ref, d),
              ],
      ),
    );
  }

  List<Widget> _body(BuildContext context, WidgetRef ref, Json d) => switch (code) {
        '01' => _overview(context, d),
        '02' => _identity(context, d),
        '03' => _blueprint(context, d),
        '04' => _about(context, d),
        '05' => _engineering(context, d),
        '06' => _inspection(context, d),
        '07' => _diagnostic(context, d),
        '08' => [_Records(data: d)],
        '09' => [_Documents(data: d)],
        '10' => _gallery(context, d),
        '11' => _edition(context, ref, d),
        _ => _chain(context, d),
      };

  List<Widget> _missing(BuildContext context) => [
        const Gap(16),
        NoteStrip(context.t('This information has not been added to the record yet.', 'لم تُضف هذه المعلومات إلى السجل بعد.')),
      ];

  Widget _photo(Json d, String category) {
    final photos = (d['gallery'] as List).cast<Map>().where((m) => m['category'] == category && m['mediaType'] == 'IMAGE').toList();
    if (photos.isEmpty) return const Gap(16);
    return Builder(
      builder: (context) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 18),
        child: GestureDetector(
          onTap: () => openViewer(context, photos, 0),
          child: ClipRRect(
            borderRadius: BorderRadius.circular(radius),
            child: AspectRatio(aspectRatio: 1.75, child: RemoteImage(photos.first['url'] as String?, label: context.pick(photos.first['title'], photos.first['titleAr']))),
          ),
        ),
      ),
    );
  }

  List<Widget> _overview(BuildContext context, Json d) {
    final v = d['vehicle'] as Map;
    Widget stat(String value, String label) => Expanded(
          child: SterzoCard(
            padding: const EdgeInsets.all(14),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(value, style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w600)),
                const Gap(2),
                Text(label, style: TextStyle(fontSize: 12.5, color: context.c.textSecondary)),
              ],
            ),
          ),
        );
    return [
      Headline(context.t('Your vehicle, documented.', 'سيارتك موثقة.')),
      _photo(d, 'EXTERIOR'),
      IntrinsicHeight(
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            stat(context.km(v['mileage'] as num), '${context.t('Last recorded', 'آخر قراءة')} · ${context.date(v['mileageUpdatedAt'])}'),
            const SizedBox(width: 10),
            stat('${v['year']}', context.t('Model year', 'سنة الموديل')),
          ],
        ),
      ),
      const Gap(8),
      Facts([
        (context.t('Sterzo ID', 'رقم ستيرزو'), ltr('${v['sterzoId']}')),
        (context.t('Vehicle', 'السيارة'), ltr(vehicleName(v))),
        (context.t('Ownership status', 'حالة الملكية'), context.t('Active', 'سارية')),
        (context.t('Handover', 'التسليم'), v['handoverAt'] == null ? null : context.date(v['handoverAt'])),
      ]),
      RowItem(icon: 'logbook--initial-inspection', title: context.t('Initial Inspection', 'الفحص المبدئي'), subtitle: context.t('View the documented baseline', 'الحالة الموثقة عند البداية'), onTap: () => context.push('/logbook/chapter/06')),
      RowItem(icon: 'logbook--records-timeline', title: context.t('Records & Timeline', 'السجلات والتسلسل'), subtitle: context.t('Maintenance and vehicle history', 'الصيانة وتاريخ السيارة'), onTap: () => context.push('/logbook/chapter/08')),
    ];
  }

  List<Widget> _identity(BuildContext context, Json d) {
    final v = d['vehicle'] as Map;
    final specs = d['specifications'];
    final vin = '${v['vin'] ?? ''}';
    return [
      Headline(context.t('Vehicle identity', 'هوية السيارة')),
      const Gap(6),
      Muted(context.t('The identifying details of your vehicle.', 'البيانات التعريفية لسيارتك.')),
      const Gap(12),
      Facts([
        (context.t('Sterzo ID', 'رقم ستيرزو'), ltr('${v['sterzoId']}')),
        (context.t('VIN', 'رقم الهيكل'), vin.isEmpty ? null : ltr(vin)),
        (context.t('Make', 'الماركة'), '${v['make']}'),
        (context.t('Model', 'الموديل'), ltr('${v['model']}')),
        (context.t('Model year', 'سنة الموديل'), '${v['year']}'),
        (context.t('Exterior colour', 'اللون الخارجي'), v['color'] as String?),
        (context.t('Plate number', 'رقم اللوحة'), v['plateNumber'] as String?),
        ..._rows(context, specs),
      ]),
      if (vin.isNotEmpty) ...[
        const Gap(18),
        ActionButton(
          context.t('Copy VIN', 'نسخ رقم الهيكل'),
          look: ButtonLook.outline,
          icon: LucideIcons.copy,
          onPressed: () async {
            await Clipboard.setData(ClipboardData(text: vin));
            if (context.mounted) toast(context, context.t('VIN copied', 'تم نسخ رقم الهيكل'));
          },
        ),
      ],
    ];
  }

  List<Widget> _blueprint(BuildContext context, Json d) {
    final rows = _rows(context, d['blueprint']);
    return [
      Headline(context.t('As it was built.', 'كما خرجت من المصنع.')),
      const Gap(6),
      Muted(context.t('Factory configuration and documented equipment.', 'مواصفات المصنع والتجهيزات الموثقة.')),
      _photo(d, 'INTERIOR'),
      if (rows.isEmpty) ..._missing(context) else Facts(rows),
      const Gap(16),
      NoteStrip(context.t('Factory information is kept separate from later modifications.', 'بيانات المصنع منفصلة عن أي تعديلات لاحقة.')),
    ];
  }

  List<Widget> _about(BuildContext context, Json d) {
    final about = d['about'];
    final text = about is Map ? context.pick(about['text'], about['textAr']) : '';
    return [
      Headline(ltr(vehicleName(d['vehicle'] as Map))),
      const Gap(6),
      Muted(context.t('Model history and generation', 'تاريخ الموديل وجيله')),
      _photo(d, 'DELIVERY'),
      if (text.isEmpty)
        ..._missing(context)
      else ...[
        if (about['generation'] != null) Text('${about['generation']}', style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600)),
        const Gap(8),
        Text(text, style: const TextStyle(fontSize: 15, height: 1.65)),
      ],
      const Gap(20),
      NoteStrip(context.t('Model information is not an inspection of your vehicle.', 'معلومات الموديل ليست فحصًا لسيارتك.')),
    ];
  }

  List<Widget> _engineering(BuildContext context, Json d) {
    final items = _items(d['engineering']);
    return [
      Headline(context.t('What makes it special.', 'ما الذي يميزها.')),
      const Gap(6),
      Muted(context.t('Engineering details of this model.', 'التفاصيل الهندسية لهذا الموديل.')),
      _photo(d, 'ENGINEERING'),
      if (items.isEmpty) ..._missing(context),
      for (final i in items)
        Padding(
          padding: const EdgeInsets.only(bottom: 20),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(context.pick(i['title'], i['titleAr']), style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600)),
              const Gap(5),
              Muted(context.pick(i['text'], i['textAr'])),
            ],
          ),
        ),
    ];
  }

  List<Widget> _findings(BuildContext context, dynamic source) => [
        for (final i in _items(source))
          RowItem(icon: 'status--verified', title: context.pick(i['name'], i['nameAr']), subtitle: context.pick(i['result'], i['resultAr'])),
      ];

  Widget _report(BuildContext context, Json d, String type, String label) {
    final record = (d['records'] as List).cast<Map>().where((r) => r['recordType'] == type && r['documentUrl'] != null).firstOrNull;
    if (record == null) return const SizedBox.shrink();
    return Padding(
      padding: const EdgeInsets.only(top: 18),
      child: ActionButton(label, icon: LucideIcons.fileText, onPressed: () => openFile(context, record['documentUrl'] as String?)),
    );
  }

  List<Widget> _inspection(BuildContext context, Json d) {
    final i = d['inspection'];
    final known = i is Map && i['date'] != null;
    return [
      Headline(context.t('The documented baseline.', 'نقطة البداية الموثقة.')),
      _photo(d, 'INSPECTION'),
      if (!known)
        ..._missing(context)
      else ...[
        Facts([
          (context.t('Inspection date', 'تاريخ الفحص'), context.date(i['date'])),
          (context.t('Mileage at inspection', 'العداد وقت الفحص'), i['mileage'] is num ? context.km(i['mileage'] as num) : null),
          (context.t('Provider', 'جهة الفحص'), i['inspector'] as String?),
        ]),
        const Gap(14),
        Muted(context.pick(i['summary'], i['summaryAr'])),
        SectionTitle(context.t('What was checked', 'ما تم فحصه')),
        ..._findings(context, i),
        _report(context, d, 'Initial Inspection', context.t('View full inspection report', 'عرض تقرير الفحص الكامل')),
      ],
      const Gap(18),
      NoteStrip(context.t('This reflects the vehicle on the inspection date, not its condition today.', 'يوضح الحالة في تاريخ الفحص وليس حالة السيارة اليوم.')),
    ];
  }

  List<Widget> _diagnostic(BuildContext context, Json d) {
    final g = d['diagnostic'];
    final known = g is Map && g['date'] != null;
    return [
      Headline(context.t('Diagnostic baseline', 'الفحص الإلكتروني المبدئي')),
      const Gap(6),
      Muted(context.t('The recorded specialist scan, not a live health check.', 'فحص متخصص مسجل، وليس متابعة مباشرة لحالة السيارة.')),
      const Gap(12),
      if (!known)
        ..._missing(context)
      else ...[
        Facts([
          (context.t('Scan date', 'تاريخ الفحص'), context.date(g['date'])),
          (context.t('Source', 'المصدر'), g['provider'] as String?),
          (context.t('Equipment', 'الجهاز'), g['tool'] as String?),
        ]),
        const Gap(14),
        Muted(context.pick(g['summary'], g['summaryAr'])),
        SectionTitle(context.t('Recorded observations', 'الملاحظات المسجلة')),
        ..._findings(context, g),
        _report(context, d, 'Diagnostic Baseline', context.t('Open original report', 'فتح التقرير الأصلي')),
      ],
    ];
  }

  List<Widget> _gallery(BuildContext context, Json d) {
    final media = (d['gallery'] as List).cast<Map>();
    final byCategory = <String, List<Map>>{};
    for (final m in media) {
      (byCategory[m['mediaType'] == 'VIDEO' ? 'FILMS' : m['category'] as String] ??= []).add(m);
    }
    const order = ['EXTERIOR', 'INTERIOR', 'ENGINEERING', 'DELIVERY', 'INSPECTION', 'MODIFICATIONS', 'FILMS'];
    final shown = order.where(byCategory.containsKey).toList();
    return [
      Headline(context.t('The visual record.', 'السجل المصور.')),
      const Gap(18),
      if (shown.isEmpty) EmptyState(icon: 'logbook--gallery', title: context.t('No photographs yet.', 'لا توجد صور بعد.')),
      GridView.count(
        crossAxisCount: 2,
        shrinkWrap: true,
        physics: const NeverScrollableScrollPhysics(),
        mainAxisSpacing: 12,
        crossAxisSpacing: 12,
        childAspectRatio: 1.08,
        children: [
          for (final category in shown)
            SterzoCard(
              padding: EdgeInsets.zero,
              onTap: () => context.push(category == 'FILMS' ? '/film' : '/logbook/gallery/$category'),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Expanded(
                    child: Stack(
                      fit: StackFit.expand,
                      children: [
                        RemoteImage((byCategory[category]!.first['posterUrl'] ?? (category == 'FILMS' ? null : byCategory[category]!.first['url'])) as String?, fallback: LucideIcons.play),
                        if (category == 'FILMS') const Center(child: Icon(LucideIcons.circlePlay, color: Colors.white, size: 34)),
                      ],
                    ),
                  ),
                  Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                    child: Text('${context.mediaCategory(category)}  ${byCategory[category]!.length}', maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600)),
                  ),
                ],
              ),
            ),
        ],
      ),
    ];
  }

  static const _editionIcons = {
    'FIRST_CHAPTER': 'logbook--ownership-brief-pack',
    'COST_TO_OWN': LucideIcons.coins,
    'FUTURE_COSTS': 'logbook--records-timeline',
    'DONT_RUIN_IT': 'status--warning',
    'KNOW_THE_WARNING': 'status--attention',
    'HIDDEN_IN_PLAIN_SIGHT': 'booking--search',
  };

  List<Widget> _edition(BuildContext context, WidgetRef ref, Json d) {
    final path = '/vehicles/${(d['vehicle'] as Map)['id']}/edition';
    return [
      Headline(context.t("Owner's Edition.", 'نسخة المالك.')),
      const Gap(6),
      Muted(context.t('Understand, maintain and enjoy your vehicle.', 'افهم سيارتك، وحافظ عليها، واستمتع بها.')),
      const Gap(12),
      ...loaded(context, ref.watch(dataProvider(path)), () => ref.invalidate(dataProvider(path)), (e) {
        final items = (e['items'] as List).cast<Map>();
        return [
          if (items.isEmpty) EmptyState(icon: 'logbook--ownership-brief-pack', title: context.t('Guides for your vehicle will appear here.', 'ستظهر أدلة سيارتك هنا.')),
          for (final a in items)
            RowItem(
              icon: _editionIcons[a['section']] ?? 'logbook--about-this-model',
              title: context.pick(a['title'], a['titleAr']),
              subtitle: context.pick(a['summary'], a['summaryAr']),
              onTap: () => context.push('/logbook/edition/${a['id']}'),
            ),
        ];
      }),
    ];
  }

  List<Widget> _chain(BuildContext context, Json d) {
    final v = d['vehicle'] as Map;
    final periods = (d['chain'] as List).cast<Map>().reversed.toList();
    return [
      Headline(context.t('One vehicle. One record.', 'سيارة واحدة. سجل واحد.')),
      const Gap(6),
      Muted(context.t('Documented Sterzo ownership continuity.', 'استمرارية الملكية الموثقة لدى ستيرزو.')),
      const Gap(10),
      Facts([(context.t('Sterzo ID', 'رقم ستيرزو'), ltr('${v['sterzoId']}')), (context.t('Vehicle', 'السيارة'), ltr(vehicleName(v)))]),
      const Gap(22),
      for (final p in periods)
        TimelineEntry(
          label: p['active'] == true ? context.t('Current ownership', 'الملكية الحالية') : context.t('Previous ownership', 'ملكية سابقة'),
          title: context.t('Ownership period ${p['period']}', 'فترة الملكية ${p['period']}'),
          text: p['isYou'] == true
              ? '${context.t('You, since', 'أنت، منذ')} ${context.date(p['startedAt'])}'
              : context.t('Closed · private details protected', 'مغلقة · البيانات الخاصة محمية'),
        ),
      TimelineEntry(label: context.date(d['recordCreatedAt']), title: context.t('Sterzo record created', 'إنشاء سجل ستيرزو'), last: true),
      const Gap(16),
      NoteStrip(context.t('Sterzo documentation is not a legal title or government ownership registry.', 'توثيق ستيرزو ليس سند ملكية قانونيًا ولا سجلًا حكوميًا.')),
    ];
  }
}

class TimelineEntry extends StatelessWidget {
  final String label, title;
  final String? text;
  final Widget? child;
  final bool last;
  final VoidCallback? onTap;
  const TimelineEntry({super.key, required this.label, required this.title, this.text, this.child, this.last = false, this.onTap});

  @override
  Widget build(BuildContext context) => InkWell(
        onTap: onTap,
        child: IntrinsicHeight(
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              SizedBox(
                width: 22,
                child: Column(
                  children: [
                    const Gap(5),
                    Container(width: 8, height: 8, decoration: BoxDecoration(shape: BoxShape.circle, color: context.c.accent)),
                    Expanded(child: last ? const SizedBox.shrink() : Container(width: 1, color: context.c.accent.withValues(alpha: .5))),
                  ],
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: Padding(
                  padding: const EdgeInsets.only(bottom: 22),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(label, style: TextStyle(fontSize: 12.5, color: context.c.textSecondary)),
                      const Gap(3),
                      Text(title, style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600)),
                      if (text != null) ...[const Gap(2), Text(text!, style: TextStyle(fontSize: 13, color: context.c.textSecondary, height: 1.4))],
                      if (child != null) ...[const Gap(8), child!],
                    ],
                  ),
                ),
              ),
              if (onTap != null) const Padding(padding: EdgeInsets.only(bottom: 22), child: Chevron()),
            ],
          ),
        ),
      );
}

class _Records extends StatefulWidget {
  final Json data;
  const _Records({required this.data});
  @override
  State<_Records> createState() => _RecordsState();
}

class _RecordsState extends State<_Records> {
  String _filter = 'ALL';

  @override
  Widget build(BuildContext context) {
    final entries = <(DateTime, Widget Function(bool last))>[
      if (_filter != 'MILEAGE')
        for (final r in (widget.data['records'] as List).cast<Map>())
          (
            parseDate(r['recordDate'])!,
            (last) {
              final (state, tone) = context.recordState(r['state'] as String);
              return TimelineEntry(
                label: context.date(r['recordDate']),
                title: '${r['recordType']}',
                text: [if (r['mileage'] != null) context.km(r['mileage'] as num), '${r['providerName'] ?? ''}'].where((s) => s.isNotEmpty).join(' · '),
                last: last,
                onTap: () => context.push('/logbook/record/${r['id']}'),
                child: StatusChip(state, tone: tone),
              );
            },
          ),
      if (_filter != 'SERVICE')
        for (final m in (widget.data['mileage'] as List).cast<Map>().where((m) => m['status'] == 'ACCEPTED'))
          (
            parseDate(m['recordedAt'])!,
            (last) => TimelineEntry(
                  label: context.date(m['recordedAt']),
                  title: context.km(m['value'] as num),
                  text: '${context.t('Mileage', 'قراءة العداد')} · ${context.recordSource(m['source'] as String)}',
                  last: last,
                ),
          ),
    ]..sort((a, b) => b.$1.compareTo(a.$1));

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Headline(context.t('Every chapter of its story.', 'كل فصل من حكايتها.')),
        const Gap(18),
        ActionButton(context.t('Add to Logbook', 'أضف إلى السجل'), icon: LucideIcons.plus, onPressed: () async => context.push('/logbook/record/new')),
        const Gap(14),
        FilterStrip(
          options: [('ALL', context.t('All records', 'كل السجلات')), ('SERVICE', context.t('Service', 'الصيانة')), ('MILEAGE', context.t('Mileage', 'العداد'))],
          selected: _filter,
          onChanged: (v) => setState(() => _filter = v),
        ),
        const Gap(18),
        if (entries.isEmpty) EmptyState(icon: 'logbook--records-timeline', title: context.t('Nothing is recorded here yet.', 'لا يوجد شيء مسجل هنا بعد.')),
        for (final (i, e) in entries.indexed) e.$2(i == entries.length - 1),
        RowItem(icon: 'garage--mileage', title: context.t('Mileage history', 'تاريخ العداد'), subtitle: context.t('View previous readings', 'عرض القراءات السابقة'), onTap: () => context.push('/logbook/mileage')),
      ],
    );
  }
}

class _Documents extends StatefulWidget {
  final Json data;
  const _Documents({required this.data});
  @override
  State<_Documents> createState() => _DocumentsState();
}

class _DocumentsState extends State<_Documents> {
  String _kind = 'ALL';

  @override
  Widget build(BuildContext context) {
    final all = (widget.data['documents'] as List).cast<Map>();
    final shown = all.where((x) => _kind == 'ALL' || x['kind'] == _kind).toList();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Headline(context.t('Your vehicle archive.', 'أرشيف سيارتك.')),
        const Gap(6),
        Muted(context.t('All authorized documents, in one place.', 'كل المستندات المصرح بها في مكان واحد.')),
        const Gap(14),
        FilterStrip(
          options: [
            ('ALL', context.t('All', 'الكل')),
            ('INVOICE', context.t('Invoices', 'الفواتير')),
            ('REPORT', context.t('Reports', 'التقارير')),
            ('WARRANTY', context.t('Coverage', 'التغطية')),
          ],
          selected: _kind,
          onChanged: (v) => setState(() => _kind = v),
        ),
        const Gap(8),
        if (shown.isEmpty) EmptyState(icon: 'logbook--documents', title: context.t('No documents here yet.', 'لا توجد مستندات هنا بعد.')),
        for (final x in shown)
          RowItem(
            icon: 'logbook--documents',
            title: context.pick(x['title'], x['titleAr']),
            subtitle: '${x['date'] == null ? '' : '${context.date(x['date'])} · '}${context.recordState(x['state'] as String).$1}',
            onTap: () => openFile(context, x['url'] as String?),
          ),
        const Gap(18),
        ActionButton(context.t('Add document', 'أضف مستندًا'), look: ButtonLook.outline, icon: LucideIcons.plus, onPressed: () async => context.push('/logbook/record/new')),
      ],
    );
  }
}

/// One reusable reader for every Owner's Edition guide.
class EditionPage extends ConsumerWidget {
  final String id;
  const EditionPage({super.key, required this.id});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final vehicle = ref.watch(vehicleProvider);
    final path = vehicle == null ? '/garage' : '/vehicles/${vehicle['id']}/edition';
    return SterzoPage(
      title: context.t("Owner's Edition", 'نسخة المالك'),
      tab: 1,
      children: loaded(context, ref.watch(dataProvider(path)), () => ref.invalidate(dataProvider(path)), (d) {
        final a = (d['items'] as List?)?.cast<Map>().where((x) => x['id'] == id).firstOrNull;
        if (a == null) return [EmptyState(icon: 'logbook--ownership-brief-pack', title: context.t('This guide is not available.', 'هذا الدليل غير متاح.'))];
        return [
          Eyebrow(context.t("Owner's Edition", 'نسخة المالك')),
          const Gap(8),
          Headline(context.pick(a['title'], a['titleAr'])),
          const Gap(6),
          Muted(context.pick(a['summary'], a['summaryAr'])),
          if (a['videoUrl'] != null) ...[
            const Gap(16),
            ActionButton(context.t('Watch the short guide', 'شاهد الدليل المختصر'), look: ButtonLook.outline, icon: LucideIcons.play, onPressed: () => openFile(context, a['videoUrl'] as String?)),
          ],
          const Gap(20),
          for (final b in (a['blocks'] as List).cast<Map>()) ..._block(context, b),
          if ('${a['sourceNote'] ?? ''}'.isNotEmpty) ...[
            const Gap(10),
            Text('${context.t('Source', 'المصدر')}: ${a['sourceNote']}', style: TextStyle(fontSize: 12.5, color: context.c.textMuted, height: 1.5)),
          ],
        ];
      }),
    );
  }

  List<Widget> _block(BuildContext context, Map b) {
    final text = context.pick(b['en'], b['ar']);
    switch (b['type']) {
      case 'heading':
        return [SectionTitle(text)];
      case 'note':
        return [NoteStrip(text), const Gap(16)];
      case 'table':
        final rows = ((context.isAr ? b['rowsAr'] : null) ?? b['rows'] ?? const []) as List;
        return [
          Facts([
            for (final r in rows.whereType<List>())
              if (r.isNotEmpty) ('${r.first}', r.length > 1 ? r.skip(1).join(' · ') : '-'),
          ]),
          const Gap(16),
        ];
      default:
        return [Text(text, style: const TextStyle(fontSize: 15, height: 1.7)), const Gap(14)];
    }
  }
}
