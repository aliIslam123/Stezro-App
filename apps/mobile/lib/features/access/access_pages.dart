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
import '../mileage_field.dart';

/// After a request is sent, show it over the Access tab so Back leads somewhere useful.
void openSent(BuildContext context, String route, String title, [String? text]) {
  final router = GoRouter.of(context);
  router.go('/access');
  WidgetsBinding.instance.addPostFrameCallback((_) {
    router.push(route);
    final root = router.routerDelegate.navigatorKey.currentContext;
    if (root != null) celebrate(root, title, text);
  });
}

String partnerName(BuildContext context, Map p) => context.pick(p['businessName'], p['businessNameAr']);

class ServicesPage extends ConsumerWidget {
  final String category;
  const ServicesPage({super.key, required this.category});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final path = '/services?category=$category';
    final event = GoRouterState.of(context).uri.queryParameters['event'];
    final (title, icon, plain, accent) = switch (category) {
      'ROAD_READY' => (context.t('Road Ready', 'جاهز للطريق'), 'access--road-ready', context.t('Prepare your', 'جهّز'), context.t('vehicle.', 'سيارتك.')),
      'DETAIL_BAY' => (context.t('Detail Bay', 'العناية والتلميع'), 'access--detail-bay', context.t('Care &', 'العناية'), context.t('protection.', 'والحماية.')),
      _ => (context.t('Service Bay', 'مركز الخدمة'), 'access--service-bay', context.t('Choose your', 'اختر'), context.t('service.', 'الخدمة.')),
    };
    return SterzoPage(
      title: title,
      icon: icon,
      tab: 3,
      children: [
        VehicleLine(ref.watch(vehicleProvider)),
        Headline(plain, accent),
        const Gap(14),
        ...loaded(
            context,
            ref.watch(dataProvider(path)),
            () => ref.invalidate(dataProvider(path)),
            (d) => [
                  for (final s in (d['items'] as List).cast<Map>())
                    RowItem(
                      icon: serviceIcon(s['routeKey'] as String?),
                      title: context.pick(s['name'], s['nameAr']),
                      subtitle: context.pick(s['description'], s['descriptionAr']),
                      onTap: () => context.push('/access/service/${s['id']}${event == null ? '' : '?event=$event'}'),
                    ),
                ]),
      ],
    );
  }
}

/// Partners who really offer this service for this vehicle, with their own price and next free time.
class OffersPage extends ConsumerStatefulWidget {
  final String serviceId;
  final String? partnerId, eventId;
  const OffersPage({super.key, required this.serviceId, this.partnerId, this.eventId});
  @override
  ConsumerState<OffersPage> createState() => _OffersPageState();
}

class _OffersPageState extends ConsumerState<OffersPage> {
  String? _selected;

  @override
  Widget build(BuildContext context) {
    final vehicle = ref.watch(vehicleProvider);
    final services = ref.watch(dataProvider('/services')).valueOrNull?['items'] as List?;
    final service = services?.cast<Map>().where((s) => s['id'] == widget.serviceId).firstOrNull;
    final path = '/access/offers?serviceId=${widget.serviceId}&vehicleId=${vehicle?['id']}';
    final data = vehicle == null ? const AsyncValue<Json>.loading() : ref.watch(dataProvider(path));
    final offers = [
      for (final o in (data.valueOrNull?['items'] as List? ?? const []).cast<Map>())
        if (widget.partnerId == null || (o['partner'] as Map)['id'] == widget.partnerId) o,
    ];
    final selected = offers.where((o) => o['id'] == _selected).firstOrNull ?? offers.firstOrNull;
    return SterzoPage(
      title: service == null ? context.t('Service', 'الخدمة') : context.pick(service['name'], service['nameAr']),
      icon: serviceIcon(service?['routeKey'] as String?),
      tab: 3,
      onRefresh: () => ref.refresh(dataProvider(path).future),
      bottom: selected == null || vehicle == null || service == null
          ? null
          : ActionButton(
              selected['instant'] == true ? context.t('Choose a time', 'اختر الموعد') : context.t('Request appointment', 'اطلب موعدًا'),
              onPressed: () async => Navigator.of(context).push(
                MaterialPageRoute<void>(
                  builder: (_) => selected['instant'] == true
                      ? BookSlotPage(offer: selected, service: service, vehicle: vehicle, eventId: widget.eventId)
                      : RequestVisitPage(offer: selected, service: service, vehicle: vehicle, eventId: widget.eventId),
                ),
              ),
            ),
      children: [
        VehicleLine(vehicle),
        Headline(context.t('Choose a', 'اختر'), context.t('partner.', 'الشريك.')),
        const Gap(18),
        ...loaded(
            context,
            data,
            () => ref.invalidate(dataProvider(path)),
            (_) => [
                  if (offers.isEmpty)
                    EmptyState(
                      icon: 'booking--partner',
                      title: context.t('No partner offers this for your vehicle right now.', 'لا يوجد شريك يقدم هذه الخدمة لسيارتك الآن.'),
                      action: context.t('Ask Sterzo', 'اسأل ستيرزو'),
                      onAction: () => context.push('/support'),
                    ),
                  for (final o in offers)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 12),
                      child: ChoiceCard(selected: o == selected, onTap: () => setState(() => _selected = o['id'] as String), child: _OfferBody(offer: o)),
                    ),
                  if (offers.isNotEmpty) ...[const Gap(4), NoteStrip(context.t('Prices are set by the partner. You pay the partner directly.', 'الأسعار يحددها الشريك، والدفع للشريك مباشرة.'))],
                ]),
      ],
    );
  }
}

class _OfferBody extends StatelessWidget {
  final Map offer;
  const _OfferBody({required this.offer});

  @override
  Widget build(BuildContext context) {
    final partner = offer['partner'] as Map;
    final branch = offer['branch'] as Map;
    final next = offer['nextSlot'] as Map?;
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        ClipRRect(
          borderRadius: BorderRadius.circular(8),
          child: SizedBox(width: 76, height: 84, child: RemoteImage(partner['coverUrl'] as String?, fallback: 'booking--partner')),
        ),
        const SizedBox(width: 14),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(partnerName(context, partner), style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600)),
              const Gap(6),
              _Line(LucideIcons.mapPin, '${context.pick(branch['name'], branch['nameAr'])} · ${branch['city']}'),
              _Line(LucideIcons.tag, offer['priceEgp'] == null ? context.t('Price on request', 'السعر حسب الطلب') : context.egp(offer['priceEgp'] as num)),
              _Line(
                LucideIcons.calendar,
                next == null
                    ? context.t('Request availability', 'اطلب معرفة المواعيد')
                    : '${context.weekday(DateTime.parse(next['date'] as String))} ${context.dayMonth(DateTime.parse(next['date'] as String))} · ${ltr('${next['time']}')}',
              ),
              if ('${offer['notes'] ?? ''}'.isNotEmpty) Text('${offer['notes']}', style: TextStyle(fontSize: 12.5, color: context.c.textMuted, height: 1.4)),
            ],
          ),
        ),
      ],
    );
  }
}

class _Line extends StatelessWidget {
  final IconData icon;
  final String text;
  const _Line(this.icon, this.text);
  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(bottom: 4),
        child: Row(
          children: [
            Icon(icon, size: 14, color: context.c.accent),
            const SizedBox(width: 7),
            Expanded(child: Text(text, style: TextStyle(fontSize: 13, color: context.c.textSecondary))),
          ],
        ),
      );
}

/// Real free times of a branch, by day.
class SlotPicker extends ConsumerStatefulWidget {
  final String branchId;
  final String? selected;
  final ValueChanged<Map> onSelected;
  const SlotPicker({super.key, required this.branchId, required this.selected, required this.onSelected});
  @override
  ConsumerState<SlotPicker> createState() => _SlotPickerState();
}

class _SlotPickerState extends ConsumerState<SlotPicker> {
  String? _day;

  @override
  Widget build(BuildContext context) {
    final path = '/availability/slots?branchId=${widget.branchId}&days=21';
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: loaded(context, ref.watch(dataProvider(path)), () => ref.invalidate(dataProvider(path)), (d) {
        final byDay = <String, List<Map>>{};
        for (final s in (d['items'] as List).cast<Map>()) {
          (byDay[s['date'] as String] ??= []).add(s);
        }
        if (byDay.isEmpty) {
          return [EmptyState(icon: 'booking--time-slot', title: context.t('No free times are published now.', 'لا توجد مواعيد متاحة الآن.'))];
        }
        final day = byDay.containsKey(_day) ? _day! : byDay.keys.first;
        return [
          SizedBox(
            height: 70 * MediaQuery.textScalerOf(context).scale(1).clamp(1, 1.6),
            child: ListView(
              scrollDirection: Axis.horizontal,
              clipBehavior: Clip.none,
              children: [
                for (final key in byDay.keys)
                  Padding(
                    padding: const EdgeInsetsDirectional.only(end: 8),
                    child: Semantics(
                      selected: key == day,
                      button: true,
                      child: InkWell(
                        borderRadius: BorderRadius.circular(10),
                        onTap: () => setState(() => _day = key),
                        child: AnimatedContainer(
                          duration: const Duration(milliseconds: 160),
                          constraints: const BoxConstraints(minWidth: 62),
                          padding: const EdgeInsets.symmetric(horizontal: 10),
                          decoration: BoxDecoration(
                            color: key == day ? context.c.accent : context.c.surface,
                            borderRadius: BorderRadius.circular(10),
                            border: Border.all(color: key == day ? context.c.accent : context.c.border),
                          ),
                          child: DefaultTextStyle.merge(
                            style: TextStyle(color: key == day ? Theme.of(context).colorScheme.onPrimary : context.c.text),
                            child: Column(
                              mainAxisAlignment: MainAxisAlignment.center,
                              children: [
                                Text(context.weekday(DateTime.parse(key)), style: const TextStyle(fontSize: 12)),
                                const Gap(3),
                                Text(context.dayMonth(DateTime.parse(key)), style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w600)),
                              ],
                            ),
                          ),
                        ),
                      ),
                    ),
                  ),
              ],
            ),
          ),
          const Gap(16),
          for (final s in byDay[day]!)
            Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: ChoiceCard(
                selected: s['id'] == widget.selected,
                onTap: () => widget.onSelected(s),
                child: Text(ltr('${s['startTime']} – ${s['endTime']}'), style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600)),
              ),
            ),
        ];
      }),
    );
  }
}

class _PartnerStrip extends StatelessWidget {
  final Map offer;
  const _PartnerStrip({required this.offer});

  @override
  Widget build(BuildContext context) {
    final partner = offer['partner'] as Map;
    final branch = offer['branch'] as Map;
    return SterzoCard(
      padding: const EdgeInsets.all(10),
      child: Row(
        children: [
          ClipRRect(borderRadius: BorderRadius.circular(8), child: SizedBox(width: 72, height: 50, child: RemoteImage(partner['coverUrl'] as String?, fallback: 'booking--partner'))),
          const SizedBox(width: 14),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(partnerName(context, partner), style: const TextStyle(fontWeight: FontWeight.w600)),
                const Gap(2),
                Text('${branch['address'] ?? branch['city']}', style: TextStyle(fontSize: 12.5, color: context.c.textSecondary, height: 1.35)),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class BookSlotPage extends ConsumerStatefulWidget {
  final Map offer, service, vehicle;
  final String? eventId;
  const BookSlotPage({super.key, required this.offer, required this.service, required this.vehicle, this.eventId});
  @override
  ConsumerState<BookSlotPage> createState() => _BookSlotPageState();
}

class _BookSlotPageState extends ConsumerState<BookSlotPage> {
  final _key = Api.newKey();
  Map? _slot;

  Future<void> _book() async {
    final branchId = (widget.offer['branch'] as Map)['id'];
    try {
      final booking = await ref.read(apiProvider).post('/bookings', {
        'vehicleId': widget.vehicle['id'],
        'partnerId': (widget.offer['partner'] as Map)['id'],
        'branchId': branchId,
        'serviceId': widget.service['id'],
        'slotId': _slot!['id'],
        'expectedPriceEgp': widget.offer['priceEgp'],
        if (widget.eventId != null) 'maintenanceEventId': widget.eventId,
        'idempotencyKey': _key,
      });
      ref.invalidate(dataProvider);
      if (!mounted) return;
      openSent(context, '/bookings/${booking['id']}', context.t('Your booking is confirmed', 'تم تأكيد حجزك'), context.t('We will remind you before it.', 'سنذكرك قبل الموعد.'));
    } on ApiException {
      // Someone may have taken the time or the price changed: show what is true now.
      setState(() => _slot = null);
      ref.invalidate(dataProvider);
      rethrow;
    }
  }

  @override
  Widget build(BuildContext context) => SterzoPage(
        title: context.pick(widget.service['name'], widget.service['nameAr']),
        icon: serviceIcon(widget.service['routeKey'] as String?),
        tab: 3,
        bottom: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Row(
              children: [
                Icon(LucideIcons.tag, size: 18, color: context.c.accent),
                const SizedBox(width: 10),
                Text(context.egp(widget.offer['priceEgp'] as num), style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600)),
                const SizedBox(width: 12),
                Expanded(child: Text(context.t('Pay the partner directly', 'الدفع للشريك مباشرة'), textAlign: TextAlign.end, style: TextStyle(fontSize: 12.5, color: context.c.textSecondary))),
              ],
            ),
            const Gap(12),
            ActionButton(context.t('Confirm booking', 'تأكيد الحجز'), onPressed: _slot == null ? null : _book),
          ],
        ),
        children: [
          VehicleLine(widget.vehicle),
          Headline(context.t('Choose a', 'اختر'), context.t('slot.', 'الموعد.')),
          const Gap(16),
          _PartnerStrip(offer: widget.offer),
          const Gap(18),
          SlotPicker(branchId: (widget.offer['branch'] as Map)['id'] as String, selected: _slot?['id'] as String?, onSelected: (s) => setState(() => _slot = s)),
        ],
      );
}

class RequestVisitPage extends ConsumerStatefulWidget {
  final Map offer, service, vehicle;
  final String? eventId;
  const RequestVisitPage({super.key, required this.offer, required this.service, required this.vehicle, this.eventId});
  @override
  ConsumerState<RequestVisitPage> createState() => _RequestVisitPageState();
}

class _RequestVisitPageState extends ConsumerState<RequestVisitPage> {
  final _key = Api.newKey();
  final _notes = TextEditingController();
  DateTime? _date;

  @override
  void dispose() {
    _notes.dispose();
    super.dispose();
  }

  Future<void> _send() async {
    final booking = await ref.read(apiProvider).post('/bookings', {
      'vehicleId': widget.vehicle['id'],
      'partnerId': (widget.offer['partner'] as Map)['id'],
      'branchId': (widget.offer['branch'] as Map)['id'],
      'serviceId': widget.service['id'],
      if (_date != null) 'preferredDate': isoDay(_date!),
      if (_notes.text.trim().isNotEmpty) 'notes': _notes.text.trim(),
      if (widget.eventId != null) 'maintenanceEventId': widget.eventId,
      'idempotencyKey': _key,
    });
    ref.invalidate(dataProvider);
    if (!mounted) return;
    openSent(context, '/bookings/${booking['id']}', context.t('Request sent', 'تم إرسال الطلب'), context.t('You will be told when the partner replies.', 'سيصلك إشعار عند رد الشريك.'));
  }

  @override
  Widget build(BuildContext context) {
    final price = widget.offer['priceEgp'] as num?;
    return SterzoPage(
      title: context.pick(widget.service['name'], widget.service['nameAr']),
      icon: serviceIcon(widget.service['routeKey'] as String?),
      tab: 3,
      children: [
        VehicleLine(widget.vehicle),
        Headline(context.t('Request', 'اطلب'), context.t('appointment.', 'موعدًا.')),
        const Gap(16),
        _PartnerStrip(offer: widget.offer),
        const Gap(18),
        DateField(
          label: context.t('Preferred date (optional)', 'التاريخ المفضل (اختياري)'),
          value: _date,
          first: DateTime.now(),
          last: DateTime.now().add(const Duration(days: 60)),
          onChanged: (d) => setState(() => _date = d),
          onClear: () => setState(() => _date = null),
        ),
        LabeledField(
          label: context.t('Describe your request', 'اوصف طلبك'),
          hint: context.t('What did you notice, or what would you like done?', 'ما الذي لاحظته أو تريد عمله؟'),
          controller: _notes,
          maxLines: 5,
          maxLength: 500,
        ),
        RowItem(
          icon: LucideIcons.tag,
          title: price == null ? context.t('Partner quote required', 'يحدد الشريك السعر') : context.egp(price),
          subtitle: context.t('You approve the time and price before anything is confirmed.', 'توافق على الموعد والسعر قبل أي تأكيد.'),
          divider: false,
        ),
        const Gap(14),
        ActionButton(context.t('Send request', 'إرسال الطلب'), onPressed: _send),
        const Gap(12),
        Center(child: Muted(context.t("We'll notify you when a time is proposed.", 'سنرسل لك إشعارًا عند اقتراح موعد.'))),
      ],
    );
  }
}

// ---------- Sterzo Select ----------

class PartnersPage extends ConsumerStatefulWidget {
  const PartnersPage({super.key});
  @override
  ConsumerState<PartnersPage> createState() => _PartnersPageState();
}

class _PartnersPageState extends ConsumerState<PartnersPage> {
  final _search = TextEditingController();
  String _filter = 'ALL';

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return SterzoPage(
      title: 'Sterzo Select',
      icon: 'access--sterzo-select',
      tab: 3,
      onRefresh: () => ref.refresh(dataProvider('/partners').future),
      children: [
        VehicleLine(ref.watch(vehicleProvider)),
        Headline(context.t('Find a', 'اعثر على'), context.t('partner.', 'شريك.')),
        const Gap(16),
        SearchField(controller: _search, hint: context.t('Search partners', 'ابحث عن شريك'), onChanged: () => setState(() {})),
        const Gap(10),
        FilterStrip(
          options: [
            ('ALL', context.t('All', 'الكل')),
            ('SERVICE_BAY', context.t('Service', 'الصيانة')),
            ('DETAIL_BAY', context.t('Detail', 'العناية')),
            ('PARTS_DESK', context.t('Parts', 'قطع الغيار')),
          ],
          selected: _filter,
          onChanged: (v) => setState(() => _filter = v),
        ),
        const Gap(8),
        ...loaded(context, ref.watch(dataProvider('/partners')), () => ref.invalidate(dataProvider('/partners')), (d) {
          final q = _search.text.trim().toLowerCase();
          final shown = (d['items'] as List).cast<Map>().where((p) {
            final offers = (p['partnerServices'] as List).cast<Map>().map((s) => (s['service'] as Map)['category']).toSet();
            final fits = _filter == 'ALL' || p['category'] == _filter || offers.contains(_filter) || (_filter == 'PARTS_DESK' && ((p['_count'] as Map)['products'] as int) > 0);
            return fits && (q.isEmpty || '${p['businessName']} ${p['businessNameAr']}'.toLowerCase().contains(q));
          }).toList();
          return [
            if (shown.isEmpty) EmptyState(icon: 'booking--search', title: context.t('No partner matches.', 'لا يوجد شريك مطابق.')),
            for (final p in shown)
              InkWell(
                onTap: () => context.push('/access/partner/${p['id']}'),
                child: Container(
                  padding: const EdgeInsets.symmetric(vertical: 12),
                  decoration: BoxDecoration(border: Border(bottom: BorderSide(color: context.c.border, width: .6))),
                  child: Row(
                    children: [
                      ClipRRect(borderRadius: BorderRadius.circular(8), child: SizedBox(width: 104, height: 68, child: RemoteImage(p['coverUrl'] as String?, fallback: 'booking--partner'))),
                      const SizedBox(width: 14),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(partnerName(context, p), style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600)),
                            const Gap(3),
                            Text(_kind(context, p['category'] as String), style: TextStyle(fontSize: 13, color: context.c.textSecondary)),
                            if (p['isSterzoSelect'] == true) ...[const Gap(4), Text('Sterzo Select', style: TextStyle(fontSize: 12, color: context.c.accent, fontWeight: FontWeight.w600))],
                          ],
                        ),
                      ),
                      const Chevron(),
                    ],
                  ),
                ),
              ),
          ];
        }),
      ],
    );
  }
}

String _kind(BuildContext context, String category) => switch (category) {
      'SERVICE_BAY' => context.t('Workshop', 'ورشة متخصصة'),
      'DETAIL_BAY' => context.t('Detailing studio', 'مركز عناية وتلميع'),
      'ROADSIDE' => context.t('Roadside assistance', 'مساعدة على الطريق'),
      'PARTS_DESK' => context.t('Parts supplier', 'مورد قطع غيار'),
      _ => context.t('Sterzo partner', 'شريك ستيرزو'),
    };

class SearchField extends StatelessWidget {
  final TextEditingController controller;
  final String hint;
  final VoidCallback onChanged;
  const SearchField({super.key, required this.controller, required this.hint, required this.onChanged});

  @override
  Widget build(BuildContext context) => TextField(
        controller: controller,
        onChanged: (_) => onChanged(),
        textInputAction: TextInputAction.search,
        decoration: InputDecoration(
          hintText: hint,
          prefixIcon: Icon(LucideIcons.search, size: 19, color: context.c.textSecondary),
          suffixIcon: controller.text.isEmpty
              ? null
              : IconButton(
                  tooltip: context.t('Clear', 'مسح'),
                  icon: const Icon(LucideIcons.x, size: 18),
                  onPressed: () {
                    controller.clear();
                    onChanged();
                  },
                ),
        ),
      );
}

class PartnerPage extends ConsumerWidget {
  final String id;
  const PartnerPage({super.key, required this.id});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final vehicle = ref.watch(vehicleProvider);
    return SterzoPage(
      title: context.t('Partner details', 'تفاصيل الشريك'),
      icon: 'access--sterzo-select',
      tab: 3,
      children: loaded(context, ref.watch(dataProvider('/partners')), () => ref.invalidate(dataProvider('/partners')), (d) {
        final p = (d['items'] as List).cast<Map>().where((x) => x['id'] == id).firstOrNull;
        if (p == null) return [EmptyState(icon: 'booking--partner', title: context.t('This partner is not available.', 'هذا الشريك غير متاح.'))];
        final branches = (p['branches'] as List).cast<Map>();
        bool fits(Map s) {
          final makes = '${s['compatibleMakes'] ?? ''}'.toLowerCase().split(',').map((m) => m.trim()).where((m) => m.isNotEmpty);
          return makes.isEmpty || makes.contains('${vehicle?['make']}'.toLowerCase());
        }

        final services = (p['partnerServices'] as List).cast<Map>().where(fits).toList();
        return [
          Headline(partnerName(context, p)),
          const Gap(6),
          Muted('${_kind(context, p['category'] as String)}${branches.isEmpty ? '' : ' · ${branches.map((b) => b['city']).toSet().join('، ')}'}'),
          const Gap(16),
          ClipRRect(borderRadius: BorderRadius.circular(radius), child: AspectRatio(aspectRatio: 1.9, child: RemoteImage(p['coverUrl'] as String?, fallback: 'booking--partner'))),
          if ('${p['description'] ?? ''}'.isNotEmpty) ...[const Gap(14), Muted('${p['description']}')],
          if (services.isNotEmpty) ...[
            const Gap(24),
            Headline(context.t('Services for your', 'خدمات'), context.t('vehicle.', 'لسيارتك.')),
            const Gap(8),
            for (final s in services)
              Builder(builder: (context) {
                final service = s['service'] as Map;
                final roadside = service['category'] == 'ROADSIDE';
                return RowItem(
                  icon: serviceIcon(service['routeKey'] as String?),
                  title: context.pick(service['name'], service['nameAr']),
                  subtitle: s['priceModel'] == 'FIXED' && s['priceEgp'] != null ? context.egp(s['priceEgp'] as num) : context.t('Price on request', 'السعر حسب الطلب'),
                  onTap: () => context.push(roadside ? '/access/roadside' : '/access/service/${service['id']}?partner=$id'),
                );
              }),
          ],
          if (((p['_count'] as Map)['products'] as int) > 0)
            RowItem(
                icon: 'access--accessories',
                title: context.t('Products', 'المنتجات'),
                subtitle: context.t('Accessories and parts', 'إكسسوارات وقطع غيار'),
                onTap: () => context.push('/access/accessories')),
          SectionTitle(context.t('Branches', 'الفروع')),
          for (final b in branches)
            RowItem(
              icon: LucideIcons.mapPin,
              title: context.pick(b['name'], b['nameAr']),
              subtitle: '${b['address'] ?? b['city']}',
              onTap: b['latitude'] == null ? null : () => openMap(context, b['latitude'] as num, b['longitude'] as num),
            ),
        ];
      }),
    );
  }
}
