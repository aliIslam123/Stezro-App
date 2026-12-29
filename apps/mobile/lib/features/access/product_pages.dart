import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import '../../core/api.dart';
import '../../core/format.dart';
import '../../core/state.dart';
import '../../core/theme.dart';
import '../../core/ui.dart';
import '../attachments.dart';
import 'access_pages.dart';

String productsPath(Map? vehicle) => '/products?vehicleId=${vehicle?['id']}';

const _partGroups = [
  ('FILTERS', LucideIcons.funnel, 'Filters', 'الفلاتر'),
  ('BRAKES', LucideIcons.disc3, 'Brake components', 'الفرامل'),
  ('BATTERY', 'roadside--battery-emergency', 'Battery', 'البطارية'),
  ('TYRES', 'roadside--flat-tyre', 'Tyres', 'الإطارات'),
  ('OTHER', LucideIcons.settings, 'Other parts', 'قطع أخرى'),
];

class PartsPage extends ConsumerStatefulWidget {
  const PartsPage({super.key});
  @override
  ConsumerState<PartsPage> createState() => _PartsPageState();
}

class _PartsPageState extends ConsumerState<PartsPage> {
  final _search = TextEditingController();
  String? _group;

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final vehicle = ref.watch(vehicleProvider);
    final path = productsPath(vehicle);
    final data = vehicle == null ? const AsyncValue<Json>.loading() : ref.watch(dataProvider(path));
    final q = _search.text.trim().toLowerCase();
    return SterzoPage(
      title: context.t('Parts Desk', 'قطع الغيار'),
      icon: 'access--parts-desk',
      tab: 3,
      bottom: ActionButton(
        context.t('Request a part', 'اطلب قطعة'),
        look: ButtonLook.outline,
        onPressed: () async => context.push(Uri(path: '/access/parts/request', queryParameters: q.isEmpty ? null : {'name': _search.text.trim()}).toString()),
      ),
      children: [
        VehicleLine(vehicle),
        Headline(context.t('Find the right', 'اعثر على'), context.t('part.', 'القطعة المناسبة.')),
        const Gap(16),
        SearchField(controller: _search, hint: context.t('Part name or number', 'اسم القطعة أو رقمها'), onChanged: () => setState(() {})),
        const Gap(8),
        ...loaded(context, data, () => ref.invalidate(dataProvider(path)), (d) {
          final parts = (d['items'] as List).cast<Map>().where((p) => p['kind'] == 'PART').toList();
          if (q.isNotEmpty) {
            final hits = parts.where((p) => '${p['name']} ${p['nameAr']} ${p['brand']}'.toLowerCase().contains(q)).toList();
            return [
              for (final p in hits) _PartRow(part: p),
              if (hits.isEmpty)
                EmptyState(
                  icon: 'booking--search',
                  title: context.t('Not listed yet.', 'غير مدرجة حتى الآن.'),
                  text: context.t('Send a request and Sterzo will find a supplier.', 'ابعت طلبًا وستيرزو هتلاقي لك المورد المناسب.'),
                ),
            ];
          }
          return [
            for (final (key, icon, en, ar) in _partGroups) ...[
              RowItem(
                icon: icon,
                title: context.t(en, ar),
                trailing: Text('${parts.where((p) => p['category'] == key).length}', style: TextStyle(color: context.c.textMuted)),
                onTap: () => setState(() => _group = _group == key ? null : key),
              ),
              AnimatedSize(
                duration: Duration(milliseconds: context.reduceMotion ? 0 : 220),
                curve: Curves.easeOutCubic,
                alignment: Alignment.topCenter,
                child: _group != key
                    ? const SizedBox(width: double.infinity)
                    : Padding(
                        padding: const EdgeInsetsDirectional.only(start: 14),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            for (final p in parts.where((p) => p['category'] == key)) _PartRow(part: p),
                            if (!parts.any((p) => p['category'] == key))
                              Padding(
                                  padding: const EdgeInsets.symmetric(vertical: 16),
                                  child: Muted(context.t('Nothing is listed here. Request the part you need.', 'لا يوجد شيء مدرج هنا. اطلب القطعة التي تحتاجها.'))),
                          ],
                        ),
                      ),
              ),
            ],
          ];
        }),
      ],
    );
  }
}

String priceText(BuildContext context, Map p) => p['priceEgp'] == null ? context.t('Price on request', 'السعر حسب الطلب') : context.egp(p['priceEgp'] as num);

class _PartRow extends StatelessWidget {
  final Map part;
  const _PartRow({required this.part});
  @override
  Widget build(BuildContext context) => RowItem(
        title: context.pick(part['name'], part['nameAr']),
        subtitle: [if (part['brand'] != null) '${part['brand']}', partnerName(context, part['partner'] as Map)].join(' · '),
        trailing: Text(priceText(context, part), style: TextStyle(color: context.c.accent, fontSize: 13, fontWeight: FontWeight.w600)),
        onTap: () => context.push('/access/product/${part['id']}'),
      );
}

class AccessoriesPage extends ConsumerStatefulWidget {
  const AccessoriesPage({super.key});
  @override
  ConsumerState<AccessoriesPage> createState() => _AccessoriesPageState();
}

class _AccessoriesPageState extends ConsumerState<AccessoriesPage> {
  String _filter = 'ALL';

  @override
  Widget build(BuildContext context) {
    final vehicle = ref.watch(vehicleProvider);
    final path = productsPath(vehicle);
    final data = vehicle == null ? const AsyncValue<Json>.loading() : ref.watch(dataProvider(path));
    return SterzoPage(
      title: context.t('Accessories', 'الإكسسوارات'),
      icon: 'access--accessories',
      tab: 3,
      onRefresh: () => ref.refresh(dataProvider(path).future),
      children: [
        VehicleLine(vehicle),
        Headline(context.t('Selected for your', 'مختارة'), context.t('vehicle.', 'لسيارتك.')),
        const Gap(14),
        FilterStrip(
          options: [
            ('ALL', context.t('All', 'الكل')),
            ('INTERIOR', context.t('Interior', 'المقصورة')),
            ('EXTERIOR', context.t('Exterior', 'الخارج')),
            ('CARE', context.t('Care', 'العناية')),
          ],
          selected: _filter,
          onChanged: (v) => setState(() => _filter = v),
        ),
        const Gap(14),
        ...loaded(context, data, () => ref.invalidate(dataProvider(path)), (d) {
          final items = (d['items'] as List).cast<Map>().where((p) => p['kind'] == 'ACCESSORY' && (_filter == 'ALL' || p['category'] == _filter)).toList();
          if (items.isEmpty) return [EmptyState(icon: 'access--accessories', title: context.t('Nothing is listed here yet.', 'لا يوجد شيء مدرج هنا بعد.'))];
          return [
            LayoutBuilder(
              builder: (context, box) => Wrap(
                spacing: 12,
                runSpacing: 12,
                children: [
                  for (final p in items)
                    SizedBox(
                      width: (box.maxWidth - 12) / 2,
                      child: SterzoCard(
                        padding: EdgeInsets.zero,
                        onTap: () => context.push('/access/product/${p['id']}'),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            AspectRatio(aspectRatio: 1.25, child: RemoteImage(p['imageUrl'] as String?, fallback: 'access--accessories')),
                            Padding(
                              padding: const EdgeInsets.all(12),
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  if ('${p['brand'] ?? ''}'.isNotEmpty) Text('${p['brand']}', style: TextStyle(fontSize: 11, color: context.c.textSecondary)),
                                  Text(context.pick(p['name'], p['nameAr']), maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w600)),
                                  const Gap(6),
                                  Text(priceText(context, p), style: TextStyle(fontSize: 13, color: context.c.accent, fontWeight: FontWeight.w600)),
                                ],
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                ],
              ),
            ),
          ];
        }),
      ],
    );
  }
}

class ProductPage extends ConsumerStatefulWidget {
  final String id;
  const ProductPage({super.key, required this.id});
  @override
  ConsumerState<ProductPage> createState() => _ProductPageState();
}

class _ProductPageState extends ConsumerState<ProductPage> {
  final _key = Api.newKey();
  final _note = TextEditingController();
  bool _install = false;

  @override
  void dispose() {
    _note.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final vehicle = ref.watch(vehicleProvider);
    final path = productsPath(vehicle);
    final data = vehicle == null ? const AsyncValue<Json>.loading() : ref.watch(dataProvider(path));
    return SterzoPage(
      title: context.t('Product details', 'تفاصيل المنتج'),
      icon: 'access--accessories',
      tab: 3,
      children: loaded(context, data, () => ref.invalidate(dataProvider(path)), (d) {
        final p = (d['items'] as List).cast<Map>().where((x) => x['id'] == widget.id).firstOrNull;
        if (p == null) return [EmptyState(icon: 'access--accessories', title: context.t('This product is not available for your vehicle.', 'هذا المنتج غير متاح لسيارتك.'))];
        final description = context.pick(p['description'], p['descriptionAr']);
        return [
          if ('${p['brand'] ?? ''}'.isNotEmpty) Text('${p['brand']}', style: TextStyle(fontSize: 13, color: context.c.textSecondary, letterSpacing: 1)),
          Headline(context.pick(p['name'], p['nameAr'])),
          const Gap(16),
          if (p['imageUrl'] != null)
            ClipRRect(borderRadius: BorderRadius.circular(radius), child: AspectRatio(aspectRatio: 1.5, child: RemoteImage(p['imageUrl'] as String?, label: context.pick(p['name'], p['nameAr'])))),
          if (description.isNotEmpty) ...[const Gap(14), Muted(description)],
          const Gap(8),
          RowItem(
            icon: 'commerce--compatible-product',
            title: p['madeForMake'] == true ? context.t('Listed for ${vehicle!['make']}', 'مدرج لسيارات ${vehicle['make']}') : context.t('Fits most vehicles', 'يناسب أغلب السيارات'),
            subtitle: context.t('The partner confirms compatibility before you pay.', 'يؤكد الشريك التوافق قبل الدفع.'),
          ),
          RowItem(icon: LucideIcons.tag, title: priceText(context, p)),
          RowItem(
              icon: LucideIcons.store, title: partnerName(context, p['partner'] as Map), subtitle: context.t('Sold by the partner. You pay the partner directly.', 'يباع من الشريك والدفع له مباشرة.')),
          if (p['installationOffered'] == true)
            RowItem(
              icon: 'commerce--installation',
              title: context.t('Ask for installation', 'اطلب التركيب'),
              trailing: Switch(value: _install, onChanged: (v) => setState(() => _install = v)),
            ),
          const Gap(16),
          LabeledField(label: context.t('Note (optional)', 'ملاحظة (اختياري)'), hint: context.t('Colour, size or question', 'اللون أو المقاس أو سؤال'), controller: _note, maxLines: 3, maxLength: 500),
          ActionButton(
            context.t('Request product', 'اطلب المنتج'),
            onPressed: () async {
              final res = await ref.read(apiProvider).post('/product-requests', {
                'vehicleId': vehicle!['id'],
                'productId': widget.id,
                if (_note.text.trim().isNotEmpty) 'note': _note.text.trim(),
                'wantsInstallation': _install,
                'idempotencyKey': _key,
              });
              ref.invalidate(dataProvider);
              if (context.mounted) {
                openSent(context, '/product-requests/${res['id']}', context.t('Request sent', 'تم إرسال الطلب'), context.t('The supplier will reply with a price.', 'المورد هيرد عليك بالسعر.'));
              }
            },
          ),
        ];
      }),
    );
  }
}

class RequestPartPage extends ConsumerStatefulWidget {
  final String? name;
  const RequestPartPage({super.key, this.name});
  @override
  ConsumerState<RequestPartPage> createState() => _RequestPartPageState();
}

class _RequestPartPageState extends ConsumerState<RequestPartPage> {
  final _key = Api.newKey();
  final _form = GlobalKey<FormState>();
  late final _name = TextEditingController(text: widget.name);
  final _note = TextEditingController();
  final _photo = Attachments();

  @override
  void dispose() {
    _name.dispose();
    _note.dispose();
    super.dispose();
  }

  Future<void> _send(String vehicleId) async {
    if (!_form.currentState!.validate()) return;
    final api = ref.read(apiProvider);
    final paths = await _photo.upload(api);
    final res = await api.post('/product-requests', {
      'vehicleId': vehicleId,
      'itemName': _name.text.trim(),
      if (_note.text.trim().isNotEmpty) 'note': _note.text.trim(),
      if (paths.isNotEmpty) 'photoPath': paths.first,
      'idempotencyKey': _key,
    });
    ref.invalidate(dataProvider);
    if (mounted) openSent(context, '/product-requests/${res['id']}', context.t('Request sent', 'تم إرسال الطلب'), context.t('The supplier will reply with a price.', 'المورد هيرد عليك بالسعر.'));
  }

  @override
  Widget build(BuildContext context) {
    final vehicle = ref.watch(vehicleProvider);
    return SterzoPage(
      title: context.t('Request a part', 'اطلب قطعة'),
      icon: 'access--parts-desk',
      tab: 3,
      children: [
        VehicleLine(vehicle),
        Headline(context.t('Request a', 'اطلب'), context.t('part.', 'قطعة.')),
        const Gap(18),
        Form(
          key: _form,
          child: Column(
            children: [
              LabeledField(
                label: context.t('Part name or number', 'اسم القطعة أو رقمها'),
                controller: _name,
                validate: (v) => v.trim().length < 2 ? context.t('Name the part', 'اكتب اسم القطعة') : null,
              ),
              LabeledField(label: context.t('Note (optional)', 'ملاحظة (اختياري)'), controller: _note, maxLines: 4, maxLength: 500),
            ],
          ),
        ),
        AttachmentPicker(attachments: _photo, label: context.t('Attach photo (optional)', 'أرفق صورة (اختياري)')),
        const Gap(18),
        RowItem(
          icon: 'access--sterzo-select',
          title: context.t('A partner confirms price & availability', 'يؤكد الشريك السعر والتوفر'),
          subtitle: context.t('Sterzo sends your request to the right supplier.', 'توجه ستيرزو طلبك للمورد المناسب.'),
          divider: false,
        ),
        const Gap(14),
        ActionButton(context.t('Send request', 'إرسال الطلب'), onPressed: vehicle == null ? null : () => _send(vehicle['id'] as String)),
      ],
    );
  }
}
