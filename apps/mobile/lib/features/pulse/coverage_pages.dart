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
import '../attachments.dart';
import '../logbook/chapter_pages.dart';
import '../media.dart';

String coveragePath(Map vehicle) => '/vehicles/${vehicle['id']}/coverage';

/// The date or distance that ends this cover.
String _limit(BuildContext context, Map item) {
  if (item['expiryDate'] != null) return context.date(item['expiryDate']);
  if (item['expiryMileage'] != null) return context.km(item['expiryMileage'] as num);
  return context.t('No date recorded', 'لا يوجد تاريخ مسجل');
}

class WalletPage extends ConsumerWidget {
  const WalletPage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final vehicle = ref.watch(vehicleProvider);
    final path = vehicle == null ? '/garage' : coveragePath(vehicle);
    return SterzoPage(
      title: context.t('Warranty Wallet', 'محفظة الضمان'),
      tab: 2,
      iconColor: context.c.accent,
      onRefresh: () => ref.refresh(dataProvider(path).future),
      children: loaded(context, ref.watch(dataProvider(path)), () => ref.invalidate(dataProvider(path)), (d) {
        final items = (d['items'] as List?)?.cast<Map>() ?? const [];
        if (items.isEmpty) {
          return [
            EmptyState(
              icon: 'garage--warranty-wallet',
              title: context.t('No coverage is recorded yet.', 'لا توجد تغطية مسجلة بعد.'),
              text: context.t('Warranty, insurance and licence dates appear here once Sterzo records them.', 'تظهر هنا تواريخ الضمان والتأمين والرخصة بعد أن تسجلها ستيرزو.'),
              action: context.t('Contact support', 'تواصل مع الدعم'),
              onAction: () => context.push('/support'),
            ),
          ];
        }
        return [
          Center(child: VehicleLine(d['vehicle'] as Map)),
          const Gap(8),
          _Wallet(items: items),
        ];
      }),
    );
  }
}

class _Wallet extends StatefulWidget {
  final List<Map> items;
  const _Wallet({required this.items});
  @override
  State<_Wallet> createState() => _WalletState();
}

class _WalletState extends State<_Wallet> {
  /// Opens on the nearest recorded expiry that is still ahead.
  late int _index = () {
    var best = 0;
    DateTime? nearest;
    for (final (i, item) in widget.items.indexed) {
      final date = parseDate(item['expiryDate']);
      if (date != null && date.isAfter(DateTime.now()) && (nearest == null || date.isBefore(nearest))) {
        nearest = date;
        best = i;
      }
    }
    return best;
  }();
  late final _pages = PageController(viewportFraction: widget.items.length > 1 ? .78 : 1, initialPage: _index);

  @override
  void dispose() {
    _pages.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final items = widget.items;
    final rest = [for (final (i, item) in items.indexed) if (i != _index) item];
    final scale = MediaQuery.textScalerOf(context).scale(1);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        SizedBox(
          height: 270 * scale.clamp(1, 1.8),
          child: PageView.builder(
            clipBehavior: Clip.none,
            controller: _pages,
            itemCount: items.length,
            onPageChanged: (i) => setState(() => _index = i),
            itemBuilder: (context, i) => AnimatedScale(
              scale: i == _index ? 1 : .9,
              duration: Duration(milliseconds: context.reduceMotion ? 0 : 220),
              curve: Curves.easeOutCubic,
              child: AnimatedOpacity(
                opacity: i == _index ? 1 : .55,
                duration: const Duration(milliseconds: 220),
                child: Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 5),
                  child: _Pass(
                    item: items[i],
                    onTap: () => i == _index
                        ? context.push('/pulse/coverage/${items[i]['id']}')
                        : _pages.animateToPage(i, duration: const Duration(milliseconds: 220), curve: Curves.easeOutCubic),
                  ),
                ),
              ),
            ),
          ),
        ),
        if (items.length > 1) ...[const Gap(14), Center(child: Dots(count: items.length, index: _index))],
        if (rest.isNotEmpty) ...[
          SectionTitle(context.t('All coverage', 'كل التغطية')),
          LayoutBuilder(
            builder: (context, box) {
              final columns = scale > 1.3 ? 1 : 2;
              final width = (box.maxWidth - (columns - 1) * 10) / columns;
              return Wrap(
                spacing: 10,
                runSpacing: 10,
                children: [for (final item in rest) SizedBox(width: width, child: _Small(item: item))],
              );
            },
          ),
        ],
      ],
    );
  }
}

class _Pass extends StatelessWidget {
  final Map item;
  final VoidCallback onTap;
  const _Pass({required this.item, required this.onTap});

  @override
  Widget build(BuildContext context) {
    final c = context.c;
    final (state, tone) = context.coverageState(item['state'] as String);
    return Semantics(
      button: true,
      child: GestureDetector(
        onTap: onTap,
        child: Container(
          width: double.infinity,
          padding: const EdgeInsets.all(18),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(16),
            border: Border.all(color: c.accent.withValues(alpha: .75)),
            gradient: LinearGradient(
              begin: Alignment.topLeft,
              end: Alignment.bottomRight,
              colors: context.isDark ? const [Color(0xFF1B1F1F), Color(0xFF0B0E0F)] : const [Color(0xFFFFFDF8), Color(0xFFF0E9DC)],
            ),
          ),
          child: Column(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              anyIcon(coverageIcon(item['type'] as String?), size: 36),
              Text(context.pick(item['title'], item['titleAr']), maxLines: 2, textAlign: TextAlign.center, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w500)),
              StatusChip(state, tone: tone),
              FittedBox(child: Text(_limit(context, item), style: const TextStyle(fontSize: 26, fontWeight: FontWeight.w400))),
              Container(
                width: double.infinity,
                padding: const EdgeInsets.symmetric(vertical: 11),
                decoration: BoxDecoration(border: Border.all(color: c.accent), borderRadius: BorderRadius.circular(10)),
                child: Text(context.t('View details', 'عرض التفاصيل'), textAlign: TextAlign.center, style: TextStyle(color: c.accent, fontWeight: FontWeight.w600)),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _Small extends StatelessWidget {
  final Map item;
  const _Small({required this.item});

  @override
  Widget build(BuildContext context) {
    final (state, tone) = context.coverageState(item['state'] as String);
    return SterzoCard(
      padding: const EdgeInsets.all(14),
      onTap: () => context.push('/pulse/coverage/${item['id']}'),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              anyIcon(coverageIcon(item['type'] as String?), size: 24),
              const SizedBox(width: 10),
              Expanded(child: Text(context.pick(item['title'], item['titleAr']), maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600, height: 1.3))),
            ],
          ),
          const Gap(10),
          StatusChip(state, tone: tone),
          const Gap(10),
          Text(_limit(context, item), style: TextStyle(fontSize: 13, color: context.c.textSecondary)),
        ],
      ),
    );
  }
}

class CoveragePage extends ConsumerWidget {
  final String id;
  const CoveragePage({super.key, required this.id});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final vehicles = (ref.watch(dataProvider('/garage')).valueOrNull?['vehicles'] as List?)?.cast<Map>() ?? const [];
    AsyncValue<Json> data = const AsyncValue.loading();
    Map? found;
    Map? vehicle;
    for (final v in vehicles) {
      data = ref.watch(dataProvider(coveragePath(v)));
      found = (data.valueOrNull?['items'] as List?)?.cast<Map>().where((i) => i['id'] == id).firstOrNull;
      if (found != null) {
        vehicle = v;
        break;
      }
    }
    final item = found;
    return SterzoPage(
      title: context.t('Coverage details', 'تفاصيل التغطية'),
      tab: 2,
      iconColor: context.c.accent,
      children: loaded(context, data, () => ref.invalidate(dataProvider), (_) {
        if (item == null) return [EmptyState(icon: 'garage--coverage', title: context.t('This coverage is not available.', 'هذه التغطية غير متاحة.'))];
        final (state, tone) = context.coverageState(item['state'] as String);
        return [
          Center(child: VehicleLine(vehicle)),
          const Gap(6),
          SterzoCard(
            border: context.c.accent.withValues(alpha: .6),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    anyIcon(coverageIcon(item['type'] as String?), size: 36),
                    const SizedBox(width: 16),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [Text(context.pick(item['title'], item['titleAr']), style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600)), const Gap(8), StatusChip(state, tone: tone)],
                      ),
                    ),
                  ],
                ),
                const Gap(16),
                const Divider(),
                const Gap(14),
                Text(item['expiryDate'] == null && item['expiryMileage'] != null ? context.t('Covers up to', 'تغطي حتى') : context.t('Expires on', 'تنتهي في'), style: TextStyle(fontSize: 13, color: context.c.textSecondary)),
                const Gap(2),
                Text(_limit(context, item), style: const TextStyle(fontSize: 26)),
              ],
            ),
          ),
          const Gap(10),
          Facts([
            (context.t('Provider', 'الجهة'), item['provider'] as String?),
            (context.t('Policy number', 'رقم الوثيقة'), item['policyNumber'] == null ? null : ltr('${item['policyNumber']}')),
            (context.t('Start date', 'تاريخ البداية'), item['startDate'] == null ? null : context.date(item['startDate'])),
            (context.t('Expiry date', 'تاريخ الانتهاء'), item['expiryDate'] == null ? null : context.date(item['expiryDate'])),
            (context.t('Mileage limit', 'حد المسافة'), item['expiryMileage'] == null ? null : context.km(item['expiryMileage'] as num)),
            (context.t('Verification', 'التوثيق'), item['isVerified'] == true ? context.t('Document verified', 'المستند موثق') : context.t('Not verified yet', 'لم يوثق بعد')),
            (context.t('Notes', 'ملاحظات'), item['notes'] as String?),
          ]),
          if (item['documentUrl'] != null) ...[
            SectionTitle(context.t('Supporting document', 'المستند الداعم')),
            SterzoCard(
              padding: const EdgeInsets.symmetric(horizontal: 14),
              child: RowItem(icon: 'logbook--documents', title: context.pick(item['title'], item['titleAr']), divider: false, onTap: () => openFile(context, item['documentUrl'] as String?)),
            ),
          ],
          const Gap(22),
          ActionButton(context.t('Update coverage', 'تحديث التغطية'), look: ButtonLook.outline, onPressed: () => _update(context)),
          const Gap(16),
          NoteStrip(context.t('Coverage follows the terms of the document. An expiry date does not mean a part needs replacing.', 'التغطية تتبع شروط المستند. انتهاء التاريخ لا يعني أن قطعة تحتاج تغييرًا.')),
        ];
      }),
    );
  }

  Future<void> _update(BuildContext context) => showModalBottomSheet<void>(context: context, isScrollControlled: true, builder: (_) => _UpdateSheet(id: id));
}

class _UpdateSheet extends ConsumerStatefulWidget {
  final String id;
  const _UpdateSheet({required this.id});
  @override
  ConsumerState<_UpdateSheet> createState() => _UpdateSheetState();
}

class _UpdateSheetState extends ConsumerState<_UpdateSheet> {
  final _form = GlobalKey<FormState>();
  final _message = TextEditingController();
  final _files = Attachments(max: 1, allowPdf: true);

  @override
  void dispose() {
    _message.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => SafeArea(
        child: SingleChildScrollView(
          padding: EdgeInsets.fromLTRB(gutter, 0, gutter, 20 + MediaQuery.viewInsetsOf(context).bottom),
          child: Form(
            key: _form,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(context.t('Update coverage', 'تحديث التغطية'), style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w600)),
                const Gap(6),
                Muted(context.t('Tell us what changed. Sterzo reviews it before the record is updated.', 'اكتب ما الذي تغيّر. تراجعه ستيرزو قبل تحديث السجل.')),
                const Gap(18),
                LabeledField(
                  label: context.t('What changed', 'ما الذي تغيّر'),
                  hint: context.t('New expiry date, provider or number', 'تاريخ انتهاء أو جهة أو رقم جديد'),
                  controller: _message,
                  maxLines: 4,
                  maxLength: 1000,
                  validate: (v) => v.trim().length < 3 ? context.t('Required', 'مطلوب') : null,
                ),
                AttachmentPicker(attachments: _files, label: context.t('Attach the new document', 'أرفق المستند الجديد')),
                const Gap(14),
                ActionButton(
                  context.t('Send for review', 'إرسال للمراجعة'),
                  icon: LucideIcons.send,
                  onPressed: () async {
                    if (!_form.currentState!.validate()) return;
                    final api = ref.read(apiProvider);
                    final paths = await _files.upload(api);
                    await api.post('/coverage/${widget.id}/update-request', {'message': _message.text.trim(), if (paths.isNotEmpty) 'documentPath': paths.first});
                    if (!context.mounted) return;
                    Navigator.pop(context);
                    toast(context, context.t('Sent. Sterzo will review it.', 'تم الإرسال. ستراجعه ستيرزو.'));
                  },
                ),
              ],
            ),
          ),
        ),
      );
}
