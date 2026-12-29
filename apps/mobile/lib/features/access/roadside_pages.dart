import 'package:flutter/material.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:latlong2/latlong.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import '../../core/api.dart';
import '../../core/format.dart';
import '../../core/labels.dart';
import '../../core/links.dart';
import '../../core/state.dart';
import '../../core/theme.dart';
import '../../core/ui.dart';
import '../attachments.dart';
import '../job_care.dart';
import '../file_page.dart';
import '../pulse/coverage_pages.dart';
import 'access_pages.dart';
import 'booking_pages.dart';
import 'map.dart';

const _types = [
  ('SAFE_TOW', 'Safe Tow', 'سحب آمن'),
  ('JUMP_START', 'Jump Start', 'تشغيل البطارية بالوصلة'),
  ('FLAT_TYRE', 'Flat Tyre', 'إطار مثقوب'),
  ('BATTERY_EMERGENCY', 'Battery Emergency', 'طوارئ البطارية'),
  ('FUEL_ASSISTANCE', 'Fuel Assistance', 'توصيل وقود'),
];

class RoadsidePage extends ConsumerWidget {
  const RoadsidePage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final tint = context.c.roadsideAccent;
    final open = (ref.watch(dataProvider('/roadside')).valueOrNull?['items'] as List?)?.cast<Map>().where((r) => r['isOpen'] == true).firstOrNull;
    return SterzoPage(
      title: context.t('Roadside', 'المساعدة على الطريق'),
      icon: 'access--roadside',
      iconColor: tint,
      tab: 3,
      children: [
        VehicleLine(ref.watch(vehicleProvider)),
        Headline(context.t('What do you', 'ماذا'), context.t('need?', 'تحتاج؟')),
        const Gap(14),
        if (open != null) ...[
          SterzoCard(
            border: tint,
            onTap: () => context.push('/roadside/${open['id']}'),
            child: Row(
              children: [
                anyIcon(serviceIcon(open['assistanceType'] as String?), color: tint, size: 28),
                const SizedBox(width: 14),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(context.t('You have an open request', 'لديك طلب مفتوح'), style: const TextStyle(fontWeight: FontWeight.w600)),
                      const Gap(2),
                      Text('${context.pick(open['label'], open['labelAr'])} · ${context.roadsideStatus(open['status'] as String).$1}', style: TextStyle(fontSize: 13, color: context.c.textSecondary)),
                    ],
                  ),
                ),
                Chevron(color: tint),
              ],
            ),
          ),
          const Gap(10),
        ],
        for (final (key, en, ar) in _types) RowItem(icon: serviceIcon(key), iconColor: tint, title: context.t(en, ar), onTap: () => context.push('/access/roadside/request/$key')),
        RowItem(icon: 'roadside--accident-first-step', iconColor: tint, title: context.t('Accident First Step', 'أول خطوة بعد الحادث'), onTap: () => context.push('/access/roadside/accident')),
      ],
    );
  }
}

/// Where the vehicle is, where it goes, then who can come.
class RoadsideRequestPage extends ConsumerStatefulWidget {
  final String type;
  const RoadsideRequestPage({super.key, required this.type});
  @override
  ConsumerState<RoadsideRequestPage> createState() => _RoadsideRequestPageState();
}

class _RoadsideRequestPageState extends ConsumerState<RoadsideRequestPage> {
  final _map = MapController();
  final _where = TextEditingController();
  final _destination = TextEditingController();
  final _notes = TextEditingController();
  LatLng? _pickup, _dropoff;
  bool _settingDropoff = false, _more = false;

  bool get _tow => widget.type == 'SAFE_TOW';

  @override
  void dispose() {
    for (final c in [_where, _destination, _notes]) {
      c.dispose();
    }
    _map.dispose();
    super.dispose();
  }

  void _place(LatLng point) => setState(() {
        if (_settingDropoff) {
          _dropoff = point;
          _destination.clear();
        } else {
          _pickup = point;
          // After the pickup, the next tap is naturally the destination.
          if (_tow && _dropoff == null) _settingDropoff = true;
        }
      });

  /// The destination is most often a workshop, so the partners with a place on the map are one tap away.
  Future<void> _pickWorkshop() async {
    final items = ((await ref.read(dataProvider('/partners').future))['items'] as List).cast<Map>();
    if (!mounted) return;
    final places = [
      for (final p in items)
        if (p['category'] != 'ROADSIDE')
          for (final b in (p['branches'] as List).cast<Map>())
            if (b['latitude'] != null) (p, b),
    ];
    final chosen = await showModalBottomSheet<(Map, Map)>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      backgroundColor: context.c.surface,
      builder: (sheet) => ConstrainedBox(
        constraints: BoxConstraints(maxHeight: MediaQuery.sizeOf(sheet).height * .7),
        child: ListView(
          shrinkWrap: true,
          padding: const EdgeInsets.fromLTRB(gutter, 0, gutter, 24),
          children: [
            Text(sheet.t('Tow to', 'السحب إلى'), style: const TextStyle(fontSize: 19, fontWeight: FontWeight.w600)),
            const Gap(6),
            for (final (p, b) in places)
              RowItem(icon: LucideIcons.store, title: partnerName(sheet, p), subtitle: '${sheet.pick(b['name'], b['nameAr'])} · ${b['city']}', onTap: () => Navigator.pop(sheet, (p, b))),
            if (places.isEmpty) Muted(sheet.t('No workshop is listed yet. Tap the map instead.', 'لا توجد مراكز مسجلة بعد. اضغط على الخريطة.')),
          ],
        ),
      ),
    );
    if (chosen == null || !mounted) return;
    final (p, b) = chosen;
    final at = LatLng((b['latitude'] as num).toDouble(), (b['longitude'] as num).toDouble());
    setState(() {
      _dropoff = at;
      _destination.text = '${p['businessName']} · ${b['name']}';
    });
    _map.move(at, 13);
  }

  @override
  Widget build(BuildContext context) {
    final c = context.c;
    final vehicle = ref.watch(vehicleProvider);
    final (_, en, ar) = _types.firstWhere((t) => t.$1 == widget.type, orElse: () => _types.first);
    final ready = vehicle != null && _pickup != null && (!_tow || _dropoff != null);

    Widget place(String label, LatLng? point, Color color, bool dropoff) => Padding(
          padding: const EdgeInsets.only(bottom: 10),
          child: SterzoCard(
            border: _settingDropoff == dropoff ? color : null,
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 13),
            onTap: () => setState(() => _settingDropoff = dropoff),
            child: Row(
              children: [
                Icon(LucideIcons.mapPin, color: color),
                const SizedBox(width: 14),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(label, style: TextStyle(fontSize: 12.5, color: c.textSecondary)),
                      const Gap(1),
                      Text(
                        point == null
                            ? context.t('Tap the map to set the pin', 'اضغط على الخريطة لتحديد المكان')
                            : dropoff && _destination.text.isNotEmpty
                                ? _destination.text
                                : context.t('Pin selected', 'تم تحديد المكان'),
                        style: const TextStyle(fontSize: 14.5, fontWeight: FontWeight.w600),
                      ),
                    ],
                  ),
                ),
                if (point != null) Icon(LucideIcons.check, size: 19, color: c.success),
              ],
            ),
          ),
        );

    return SterzoPage(
      title: context.t(en, ar),
      icon: serviceIcon(widget.type),
      iconColor: c.roadsideAccent,
      tab: 3,
      bottom: ActionButton(
        context.t('Find available providers', 'ابحث عن مقدمي الخدمة'),
        onPressed: !ready
            ? null
            : () async => Navigator.of(context).push(
                  MaterialPageRoute<void>(
                    builder: (_) => _ProvidersPage(
                      type: widget.type,
                      title: context.t(en, ar),
                      vehicle: vehicle,
                      pickup: _pickup!,
                      dropoff: _tow ? _dropoff : null,
                      pickupText: _where.text.trim(),
                      dropoffText: _destination.text.trim(),
                      notes: _notes.text.trim(),
                    ),
                  ),
                ),
      ),
      children: [
        VehicleLine(vehicle),
        Padding(
          padding: const EdgeInsets.only(bottom: 10),
          child: Text(
            _tow && _settingDropoff ? context.t('Where should it go?', 'هنوديها فين؟') : context.t('Where is the car?', 'العربية فين؟'),
            style: const TextStyle(fontSize: 19, fontWeight: FontWeight.w600),
          ),
        ),
        ClipRRect(
          borderRadius: BorderRadius.circular(radius),
          child: SizedBox(
            height: 250,
            child: SterzoMap(
              controller: _map,
              center: cairo,
              zoom: 11,
              onTap: _place,
              markers: [
                if (_pickup != null) pin(_pickup!, const Color(0xFFDCCDE0), selected: !_settingDropoff),
                if (_dropoff != null && _tow) pin(_dropoff!, const Color(0xFFEAC492), icon: LucideIcons.flag, selected: _settingDropoff),
              ],
            ),
          ),
        ),
        const Gap(12),
        if (_tow && _settingDropoff)
          ActionButton(context.t('Choose a partner workshop', 'اختر مركز صيانة شريك'), look: ButtonLook.outline, icon: LucideIcons.store, onPressed: _pickWorkshop)
        else
          ActionButton(
            context.t('Use current location', 'استخدم موقعي الحالي'),
            look: ButtonLook.outline,
            icon: LucideIcons.locateFixed,
            onPressed: () async {
              final here = await currentPosition();
              if (!mounted) return;
              setState(() => _settingDropoff = false);
              _place(here);
              _map.move(here, 15);
            },
          ),
        const Gap(14),
        place(context.t('Pickup location', 'مكان السيارة'), _pickup, c.roadsideAccent, false),
        if (_tow) place(context.t('Tow destination', 'وجهة السحب'), _dropoff, c.accent, true),
        const Gap(8),
        if (!_more)
          Align(
            alignment: AlignmentDirectional.centerStart,
            child: TextButton.icon(
                onPressed: () => setState(() => _more = true), icon: const Icon(LucideIcons.plus, size: 18), label: Text(context.t('Add an address or a note', 'أضف عنوانًا أو ملاحظة'))),
          )
        else ...[
          LabeledField(label: context.t('Street or landmark', 'الشارع أو علامة مميزة'), controller: _where, maxLength: 200),
          if (_tow) LabeledField(label: context.t('Destination name', 'اسم الوجهة'), controller: _destination, maxLength: 200),
          LabeledField(label: context.t('Anything the driver should know', 'أي شيء يجب أن يعرفه السائق'), controller: _notes, maxLines: 3, maxLength: 500),
        ],
        NoteStrip(context.t('Your location is shared only with the provider you choose, and only for this request.', 'يُشارك موقعك مع مقدم الخدمة الذي تختاره فقط، ولهذا الطلب فقط.')),
      ],
    );
  }
}

class _ProvidersPage extends ConsumerStatefulWidget {
  final String type, title, pickupText, dropoffText, notes;
  final Map vehicle;
  final LatLng pickup;
  final LatLng? dropoff;
  const _ProvidersPage(
      {required this.type, required this.title, required this.vehicle, required this.pickup, required this.dropoff, required this.pickupText, required this.dropoffText, required this.notes});
  @override
  ConsumerState<_ProvidersPage> createState() => _ProvidersPageState();
}

class _ProvidersPageState extends ConsumerState<_ProvidersPage> {
  final _cards = PageController(viewportFraction: .9);
  int _index = 0;
  bool _list = false;

  late final _path = Uri(path: '/roadside/providers', queryParameters: {
    'vehicleId': '${widget.vehicle['id']}',
    'type': widget.type,
    'lat': '${widget.pickup.latitude}',
    'lng': '${widget.pickup.longitude}',
    if (widget.dropoff != null) ...{'destLat': '${widget.dropoff!.latitude}', 'destLng': '${widget.dropoff!.longitude}'},
  }).toString();

  @override
  void dispose() {
    _cards.dispose();
    super.dispose();
  }

  void _select(int i) {
    setState(() => _index = i);
    if (!_list && _cards.hasClients) _cards.animateToPage(i, duration: const Duration(milliseconds: 220), curve: Curves.easeOutCubic);
  }

  Future<void> _request(Map p) async {
    try {
      final res = await ref.read(apiProvider).post('/roadside', {
        'vehicleId': widget.vehicle['id'],
        'partnerId': p['partnerId'],
        'assistanceType': widget.type,
        'latitude': widget.pickup.latitude,
        'longitude': widget.pickup.longitude,
        if (widget.pickupText.isNotEmpty) 'addressText': widget.pickupText,
        if (widget.dropoff != null) ...{'destinationLatitude': widget.dropoff!.latitude, 'destinationLongitude': widget.dropoff!.longitude},
        if (widget.dropoffText.isNotEmpty) 'destinationText': widget.dropoffText,
        if (widget.notes.isNotEmpty) 'notes': widget.notes,
        'expectedPriceEgp': p['priceEgp'],
      });
      ref.invalidate(dataProvider);
      if (mounted) {
        openSent(context, '/roadside/${res['id']}', context.t('Request sent', 'تم إرسال الطلب'), context.t('The page updates when the provider replies.', 'الصفحة هتتحدث لما مقدم الخدمة يرد.'));
      }
    } on ApiException catch (e) {
      if (e.code == 'PRICE_CHANGED') ref.invalidate(dataProvider(_path));
      rethrow;
    }
  }

  @override
  Widget build(BuildContext context) {
    final c = context.c;
    final data = ref.watch(dataProvider(_path));
    final items = (data.valueOrNull?['items'] as List?)?.cast<Map>() ?? const [];
    final tow = data.valueOrNull?['towDirectKm'] as num?;
    final index = items.isEmpty ? 0 : _index.clamp(0, items.length - 1);

    if (items.isEmpty) {
      return SterzoPage(
        title: widget.title,
        icon: serviceIcon(widget.type),
        iconColor: c.roadsideAccent,
        tab: 3,
        children: loaded(
            context,
            data,
            () => ref.invalidate(dataProvider(_path)),
            (_) => [
                  EmptyState(
                    icon: 'access--roadside',
                    title: context.t('No provider is available for this now.', 'لا يوجد مقدم خدمة متاح لهذا الآن.'),
                    text: context.t('In an emergency, call the official numbers.', 'في حالة الطوارئ اتصل بالأرقام الرسمية.'),
                    action: context.t('Emergency numbers', 'أرقام الطوارئ'),
                    onAction: () => context.push('/access/roadside/accident/emergency'),
                  ),
                ]),
      );
    }

    String letter(int i) => String.fromCharCode(65 + i);
    final places = [
      widget.pickup,
      if (widget.dropoff != null) widget.dropoff!,
      for (final p in items)
        if (p['latitude'] != null) LatLng((p['latitude'] as num).toDouble(), (p['longitude'] as num).toDouble()),
    ];
    final map = SterzoMap(
      center: widget.pickup,
      fit: places,
      markers: [
        pin(widget.pickup, const Color(0xFFDCCDE0), icon: LucideIcons.car),
        if (widget.dropoff != null) pin(widget.dropoff!, const Color(0xFF9EF4F1), icon: LucideIcons.flag),
        for (final (i, p) in items.indexed)
          if (p['latitude'] != null)
            pin(LatLng((p['latitude'] as num).toDouble(), (p['longitude'] as num).toDouble()), const Color(0xFFEAC492), label: letter(i), selected: i == index, onTap: () => _select(i)),
      ],
    );

    Widget provider(int i) {
      final p = items[i];
      return Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text('${letter(i)}   ${partnerName(context, p)}', maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 15.5, fontWeight: FontWeight.w600)),
          const Gap(6),
          Text(
            [
              if (p['directKm'] != null) context.t('${p['directKm']} km away in a straight line', 'على بعد ${p['directKm']} كم في خط مستقيم'),
              if (p['city'] != null) '${p['city']}',
            ].join(' · '),
            style: TextStyle(fontSize: 13, color: c.textSecondary, height: 1.4),
          ),
          if ('${p['notes'] ?? ''}'.isNotEmpty) Text('${p['notes']}', maxLines: 2, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 12.5, color: c.textMuted, height: 1.4)),
          const Gap(8),
          Text(
            p['priceEgp'] == null ? context.t('Quote needed', 'يحتاج عرض سعر') : context.egp(p['priceEgp'] as num),
            style: TextStyle(fontSize: 17, fontWeight: FontWeight.w700, color: c.accent),
          ),
        ],
      );
    }

    final chosen = items[index];
    final scale = MediaQuery.textScalerOf(context).scale(1).clamp(1.0, 1.6);
    return Scaffold(
      bottomNavigationBar: const SterzoNav(active: 3),
      body: SafeArea(
        bottom: false,
        child: Column(
          children: [
            SizedBox(
              height: 56,
              child: Row(
                children: [
                  IconButton(tooltip: context.t('Back', 'رجوع'), onPressed: () => Navigator.pop(context), icon: const Chevron(back: true, size: 26)),
                  anyIcon(serviceIcon(widget.type), color: c.roadsideAccent),
                  const SizedBox(width: 10),
                  Expanded(child: Text(widget.title, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600))),
                  TextButton.icon(
                    onPressed: () => setState(() => _list = !_list),
                    icon: Icon(_list ? LucideIcons.map : LucideIcons.list, size: 18),
                    label: Text(_list ? context.t('Map', 'الخريطة') : context.t('${items.length} available', '${items.length} متاح')),
                  ),
                  const SizedBox(width: 8),
                ],
              ),
            ),
            if (_list) SizedBox(height: 170, child: map) else Expanded(child: map),
            if (_list)
              Expanded(
                child: ListView(
                  padding: const EdgeInsets.fromLTRB(gutter, 14, gutter, 0),
                  children: [
                    for (var i = 0; i < items.length; i++)
                      Padding(padding: const EdgeInsets.only(bottom: 10), child: ChoiceCard(tint: c.roadsideAccent, selected: i == index, onTap: () => _select(i), child: provider(i))),
                  ],
                ),
              )
            else ...[
              const Gap(12),
              SizedBox(
                height: 158 * scale,
                child: PageView.builder(
                  controller: _cards,
                  itemCount: items.length,
                  onPageChanged: (i) => setState(() => _index = i),
                  itemBuilder: (_, i) => Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 5),
                    child: ChoiceCard(tint: c.roadsideAccent, selected: i == index, onTap: () => _select(i), child: SingleChildScrollView(child: provider(i))),
                  ),
                ),
              ),
            ],
            Padding(
              padding: const EdgeInsets.fromLTRB(gutter, 12, gutter, 14),
              child: Column(
                children: [
                  Text(
                    [
                      if (tow != null) context.t('Tow distance about $tow km in a straight line', 'مسافة السحب حوالي $tow كم في خط مستقيم'),
                      context.t('Pay the provider directly', 'الدفع لمقدم الخدمة مباشرة'),
                    ].join(' · '),
                    textAlign: TextAlign.center,
                    style: TextStyle(fontSize: 12.5, color: c.textSecondary, height: 1.4),
                  ),
                  const Gap(10),
                  ActionButton(chosen['priceEgp'] == null ? context.t('Request quote', 'اطلب عرض سعر') : context.t('Accept & request', 'موافقة وإرسال الطلب'), onPressed: () => _request(chosen)),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// One roadside request from sending to completion.
class RoadsideJobPage extends ConsumerWidget {
  final String id;
  const RoadsideJobPage({super.key, required this.id});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final path = '/roadside/$id';
    final data = ref.watch(dataProvider(path));
    final r = data.valueOrNull;
    return LiveRefresh(
      path: path,
      active: r?['isOpen'] == true,
      every: const Duration(seconds: 8),
      child: SterzoPage(
        title: context.t('Roadside request', 'طلب المساعدة'),
        icon: serviceIcon(r?['assistanceType'] as String? ?? 'SAFE_TOW'),
        iconColor: context.c.roadsideAccent,
        tab: 3,
        onRefresh: () => ref.refresh(dataProvider(path).future),
        children: loaded(context, data, () => ref.invalidate(dataProvider(path)), (r) => _content(context, ref, r)),
      ),
    );
  }

  List<Widget> _content(BuildContext context, WidgetRef ref, Json r) {
    final c = context.c;
    final status = r['status'] as String;
    final open = r['isOpen'] == true;
    final partner = r['partner'] as Map;
    final (label, tone) = context.roadsideStatus(status);
    final pickup = r['latitude'] == null ? null : LatLng((r['latitude'] as num).toDouble(), (r['longitude'] as num).toDouble());
    final dropoff = r['destinationLatitude'] == null ? null : LatLng((r['destinationLatitude'] as num).toDouble(), (r['destinationLongitude'] as num).toDouble());
    final driver = r['driverLocation'] as Map?;
    final driverAt = driver == null ? null : LatLng((driver['latitude'] as num).toDouble(), (driver['longitude'] as num).toDouble());
    final quoted = status == 'QUOTED';
    final price = (r['finalAmountEgp'] ?? (quoted ? r['quoteEgp'] : r['priceEgp'])) as num?;
    Future<void> send(String action) async {
      await ref.read(apiProvider).post('/roadside/$id/$action');
      ref.invalidate(dataProvider);
    }

    String? driverAge() {
      final at = parseDate(driver?['updatedAt']);
      if (at == null) return null;
      final minutes = DateTime.now().difference(at).inMinutes;
      if (minutes < 1) return context.t('Driver location updated just now', 'تم تحديث موقع السائق الآن');
      return context.t('Driver location from $minutes min ago', 'موقع السائق منذ $minutes دقيقة');
    }

    const steps = ['ACCEPTED', 'ON_THE_WAY', 'ARRIVED', 'COMPLETED'];
    final at = steps.indexOf(status == 'ASSIGNED' ? 'ACCEPTED' : status);

    return [
      VehicleLine(r['vehicle'] as Map),
      Headline(context.pick(r['label'], r['labelAr'])),
      const Gap(12),
      Wrap(
        spacing: 12,
        runSpacing: 8,
        crossAxisAlignment: WrapCrossAlignment.center,
        children: [StatusChip(label, tone: tone), Text(ltr('${r['reference']}'), style: TextStyle(fontSize: 13, color: c.textMuted))],
      ),
      if (open && pickup != null) ...[
        const Gap(16),
        ClipRRect(
          borderRadius: BorderRadius.circular(radius),
          child: SizedBox(
            height: 210,
            child: SterzoMap(
              key: ValueKey(driverAt == null),
              center: pickup,
              zoom: 14,
              fit: [pickup, if (driverAt != null) driverAt, if (dropoff != null && driverAt == null) dropoff],
              markers: [
                pin(pickup, const Color(0xFFDCCDE0), icon: LucideIcons.car),
                if (dropoff != null) pin(dropoff, const Color(0xFF9EF4F1), icon: LucideIcons.flag),
                if (driverAt != null) pin(driverAt, const Color(0xFFEAC492), icon: LucideIcons.truck, selected: true),
              ],
            ),
          ),
        ),
        if (driverAge() case final String age) ...[const Gap(8), Muted(age)],
      ],
      if (at >= 0) ...[
        const Gap(20),
        _Steps(at: at, labels: [context.t('Accepted', 'قُبل'), context.t('On the way', 'في الطريق'), context.t('Arrived', 'وصل'), context.t('Completed', 'اكتمل')])
      ],
      const Gap(12),
      Facts([
        (context.t('Provider', 'مقدم الخدمة'), partnerName(context, partner)),
        (quoted ? context.t('Quote', 'عرض السعر') : context.t('Price', 'السعر'), price == null ? context.t('To be quoted', 'في انتظار السعر') : context.egp(price)),
        (context.t('Driver', 'السائق'), r['driverName'] as String?),
        (context.t('Pickup', 'مكان السيارة'), r['addressText'] as String?),
        (context.t('Destination', 'الوجهة'), r['destinationText'] as String?),
        (context.t('Note from the provider', 'ملاحظة مقدم الخدمة'), (r['quoteNote'] ?? r['declineReason']) as String?),
        (context.t('Work completed', 'ما تم عمله'), r['completionSummary'] as String?),
      ]),
      const Gap(18),
      if (status == 'QUOTE_REQUESTED' || status == 'SUBMITTED') ...[
        NoteStrip(status == 'SUBMITTED'
            ? context.t('Waiting for the provider to accept. This screen updates by itself.', 'في انتظار قبول مقدم الخدمة. الشاشة تتحدث تلقائيًا.')
            : context.t('The provider is preparing a price. Nothing starts before you accept it.', 'مقدم الخدمة يجهز السعر. لا يبدأ شيء قبل موافقتك.')),
        const Gap(14),
      ],
      if (quoted) ...[
        ActionButton(context.t('Accept quote', 'قبول عرض السعر'), onPressed: () => send('quote/accept')),
        const Gap(10),
      ],
      if (open && '${r['driverPhone'] ?? partner['phone'] ?? ''}'.isNotEmpty) ...[
        ActionButton(
          r['driverPhone'] != null ? context.t('Call the driver', 'اتصل بالسائق') : context.t('Contact provider', 'تواصل مع مقدم الخدمة'),
          look: ButtonLook.outline,
          icon: LucideIcons.phone,
          onPressed: () => callNumber(context, '${r['driverPhone'] ?? partner['phone']}'),
        ),
        const Gap(10),
      ],
      if (const ['QUOTE_REQUESTED', 'QUOTED', 'SUBMITTED', 'ACCEPTED', 'ASSIGNED'].contains(status))
        ActionButton(
          context.t('Cancel request', 'إلغاء الطلب'),
          look: ButtonLook.danger,
          onPressed: () async {
            final sure = await confirm(context,
                title: context.t('Cancel this request?', 'إلغاء هذا الطلب؟'), yes: context.t('Cancel request', 'إلغاء الطلب'), no: context.t('Keep it', 'الإبقاء عليه'), danger: true);
            if (sure) await send('cancel');
          },
        ),
      JobCare(jobKey: 'roadside:$id', completed: status == 'COMPLETED'),
      if (!open && status != 'COMPLETED')
        ActionButton(context.t('Choose another provider', 'اختر مقدم خدمة آخر'), onPressed: () async => context.push('/access/roadside/request/${r['assistanceType']}')),
    ];
  }
}

class _Steps extends StatelessWidget {
  final int at;
  final List<String> labels;
  const _Steps({required this.at, required this.labels});

  @override
  Widget build(BuildContext context) {
    final tint = context.c.roadsideAccent;
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        for (final (i, label) in labels.indexed)
          Expanded(
            child: Semantics(
              label: i <= at ? context.t('$label, done', '$label، تم') : label,
              child: ExcludeSemantics(
                child: Column(
                  children: [
                    Row(
                      children: [
                        Expanded(child: Container(height: 1.5, color: i == 0 ? Colors.transparent : (i <= at ? tint : context.c.border))),
                        Container(
                          width: 24,
                          height: 24,
                          decoration: BoxDecoration(shape: BoxShape.circle, color: i <= at ? tint : Colors.transparent, border: Border.all(color: i <= at ? tint : context.c.border, width: 1.5)),
                          child: i <= at ? Icon(LucideIcons.check, size: 14, color: context.c.background) : null,
                        ),
                        Expanded(child: Container(height: 1.5, color: i == labels.length - 1 ? Colors.transparent : (i < at ? tint : context.c.border))),
                      ],
                    ),
                    const Gap(7),
                    Text(label, textAlign: TextAlign.center, style: TextStyle(fontSize: 11.5, color: i == at ? context.c.text : context.c.textSecondary, fontWeight: i == at ? FontWeight.w600 : null)),
                  ],
                ),
              ),
            ),
          ),
      ],
    );
  }
}

// ---------- Accident First Step ----------

class AccidentPage extends StatelessWidget {
  const AccidentPage({super.key});

  @override
  Widget build(BuildContext context) {
    final tint = context.c.roadsideAccent;
    return SterzoPage(
      title: context.t('Accident First Step', 'أول خطوة بعد الحادث'),
      icon: 'roadside--accident-first-step',
      iconColor: tint,
      tab: 3,
      children: [
        Headline(context.t('What do you', 'ماذا'), context.t('need?', 'تحتاج؟')),
        const Gap(14),
        RowItem(
            icon: 'accident--emergency-assistance',
            iconColor: tint,
            title: context.t('Emergency Assistance', 'مساعدة الطوارئ'),
            subtitle: context.t('Official emergency contacts', 'أرقام الطوارئ الرسمية'),
            onTap: () => context.push('/access/roadside/accident/emergency')),
        RowItem(
            icon: 'accident--accident-documentation',
            iconColor: tint,
            title: context.t('Accident Documentation', 'توثيق الحادث'),
            subtitle: context.t('Capture relevant evidence', 'تصوير وتسجيل ما حدث'),
            onTap: () => context.push('/access/roadside/accident/document')),
        RowItem(
            icon: 'accident--insurance-next-steps',
            iconColor: tint,
            title: context.t('Insurance & Next Steps', 'التأمين والخطوات التالية'),
            subtitle: context.t('Provider information and guidance', 'بيانات شركة التأمين والإرشادات'),
            onTap: () => context.push('/access/roadside/accident/insurance')),
        const Gap(24),
        Row(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            Icon(LucideIcons.info, size: 18, color: context.c.textSecondary),
            const SizedBox(width: 10),
            Flexible(child: Muted(context.t('Your safety first. Only document when safe.', 'سلامتك أولًا. وثّق فقط عندما يكون المكان آمنًا.'))),
          ],
        ),
      ],
    );
  }
}

class AccidentSectionPage extends StatelessWidget {
  final String section;
  const AccidentSectionPage({super.key, required this.section});

  @override
  Widget build(BuildContext context) => switch (section) {
        'document' => const _DocumentAccident(),
        'insurance' => const _Insurance(),
        _ => const _Emergency(),
      };
}

class _Emergency extends StatelessWidget {
  const _Emergency();

  @override
  Widget build(BuildContext context) => SterzoPage(
        title: context.t('Emergency Assistance', 'مساعدة الطوارئ'),
        icon: 'accident--emergency-assistance',
        iconColor: context.c.roadsideAccent,
        tab: 3,
        children: [
          Headline(context.t('Call', 'اتصل'), context.t('now.', 'الآن.')),
          const Gap(8),
          Muted(context.t('Egypt’s emergency numbers. Calls go straight to the service.', 'أرقام الطوارئ في مصر، والمكالمة تذهب للجهة مباشرة.')),
          const Gap(10),
          for (final (number, icon, en, ar) in const [
            ('123', LucideIcons.ambulance, 'Ambulance', 'الإسعاف'),
            ('122', LucideIcons.siren, 'Police', 'الشرطة'),
            ('180', LucideIcons.flame, 'Fire service', 'المطافئ'),
          ])
            RowItem(
              icon: icon,
              iconColor: context.c.roadsideAccent,
              title: context.t(en, ar),
              trailing: Text(number, style: TextStyle(fontSize: 22, fontWeight: FontWeight.w600, color: context.c.accent)),
              onTap: () => callNumber(context, number),
            ),
          const Gap(18),
          NoteStrip(context.t('Sterzo is not an emergency authority. Call these numbers first if anyone is hurt.', 'ستيرزو ليست جهة طوارئ. اتصل بهذه الأرقام أولًا لو فيه إصابات.')),
          const Gap(10),
          Text(context.t('Source: UK government travel advice for Egypt, checked December 2026.', 'المصدر: إرشادات السفر لمصر من الحكومة البريطانية، تمت المراجعة في ديسمبر 2026.'),
              style: TextStyle(fontSize: 12, color: context.c.textMuted, height: 1.5)),
        ],
      );
}

class _DocumentAccident extends ConsumerStatefulWidget {
  const _DocumentAccident();
  @override
  ConsumerState<_DocumentAccident> createState() => _DocumentAccidentState();
}

class _DocumentAccidentState extends ConsumerState<_DocumentAccident> {
  final _photos = Attachments(max: 8);
  final _notes = TextEditingController();
  final _other = TextEditingController();
  final _place = TextEditingController();
  LatLng? _at;
  String? _saved;

  @override
  void dispose() {
    for (final c in [_notes, _other, _place]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _save(String vehicleId) async {
    final api = ref.read(apiProvider);
    if (_photos.isEmpty && _notes.text.trim().isEmpty) {
      toast(context, context.t('Add a photo or a note first.', 'أضف صورة أو ملاحظة أولًا.'));
      return;
    }
    final paths = await _photos.upload(api);
    final res = await api.post('/accidents', {
      'vehicleId': vehicleId,
      'occurredAt': DateTime.now().toIso8601String(),
      if (_at != null) ...{'latitude': _at!.latitude, 'longitude': _at!.longitude},
      if (_place.text.trim().isNotEmpty) 'addressText': _place.text.trim(),
      if (_notes.text.trim().isNotEmpty) 'notes': _notes.text.trim(),
      if (_other.text.trim().isNotEmpty) 'otherParty': _other.text.trim(),
      'photos': paths,
    });
    ref.invalidate(dataProvider('/accidents'));
    if (mounted) setState(() => _saved = '${res['reference']}');
  }

  @override
  Widget build(BuildContext context) {
    final vehicle = ref.watch(vehicleProvider);
    final previous = (ref.watch(dataProvider('/accidents')).valueOrNull?['items'] as List?)?.cast<Map>() ?? const [];
    return SterzoPage(
      title: context.t('Accident Documentation', 'توثيق الحادث'),
      icon: 'accident--accident-documentation',
      iconColor: context.c.roadsideAccent,
      tab: 3,
      children: [
        VehicleLine(vehicle),
        if (_saved != null) ...[
          EmptyState(
            icon: LucideIcons.circleCheck,
            title: context.t('Saved privately.', 'تم الحفظ بشكل خاص.'),
            text: '${context.t('Reference', 'الرقم المرجعي')}: ${ltr(_saved!)}',
            action: context.t('Insurance & next steps', 'التأمين والخطوات التالية'),
            onAction: () => context.push('/access/roadside/accident/insurance'),
          ),
        ] else ...[
          Headline(context.t('Record what', 'سجّل ما'), context.t('happened.', 'حدث.')),
          const Gap(12),
          NoteStrip(context.t('Only document when safe. Photograph both vehicles, plates, damage and the road.', 'وثّق فقط عندما يكون المكان آمنًا. صوّر السيارتين واللوحات والأضرار والطريق.')),
          const Gap(18),
          AttachmentPicker(attachments: _photos, label: context.t('Add photos', 'أضف صورًا')),
          const Gap(18),
          ActionButton(
            _at == null ? context.t('Add my location', 'أضف موقعي') : context.t('Location added', 'تمت إضافة الموقع'),
            look: ButtonLook.outline,
            icon: _at == null ? LucideIcons.locateFixed : LucideIcons.check,
            onPressed: () async {
              final here = await currentPosition();
              if (mounted) setState(() => _at = here);
            },
          ),
          const Gap(18),
          LabeledField(label: context.t('Place (optional)', 'المكان (اختياري)'), controller: _place, maxLength: 200),
          LabeledField(label: context.t('Other driver: name, phone, plate (optional)', 'الطرف الآخر: الاسم والهاتف واللوحة (اختياري)'), controller: _other, maxLines: 3, maxLength: 500),
          LabeledField(label: context.t('What happened (optional)', 'ما الذي حدث (اختياري)'), controller: _notes, maxLines: 5, maxLength: 2000),
          ActionButton(context.t('Save privately', 'حفظ بشكل خاص'), onPressed: vehicle == null ? null : () => _save(vehicle['id'] as String)),
          const Gap(14),
          Muted(context.t('This is your own record. It is not a police report or an insurance claim.', 'هذا سجل خاص بك، وليس محضرًا رسميًا ولا مطالبة تأمين.')),
        ],
        if (previous.isNotEmpty) ...[
          SectionTitle(context.t('Saved records', 'السجلات المحفوظة')),
          for (final a in previous)
            RowItem(
              icon: 'logbook--documents',
              title: ltr('${a['reference']}'),
              subtitle: '${context.dateTime(a['occurredAt'])} · ${context.t('${(a['photos'] as List? ?? const []).length} photos', '${(a['photos'] as List? ?? const []).length} صور')}',
            ),
        ],
      ],
    );
  }
}

class _Insurance extends ConsumerWidget {
  const _Insurance();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final vehicle = ref.watch(vehicleProvider);
    final path = vehicle == null ? '/garage' : coveragePath(vehicle);
    return SterzoPage(
      title: context.t('Insurance & Next Steps', 'التأمين والخطوات التالية'),
      icon: 'accident--insurance-next-steps',
      iconColor: context.c.roadsideAccent,
      tab: 3,
      children: [
        VehicleLine(vehicle),
        Headline(context.t('What to do', 'ماذا تفعل'), context.t('next.', 'بعد ذلك.')),
        const Gap(12),
        ...loaded(context, ref.watch(dataProvider(path)), () => ref.invalidate(dataProvider(path)), (d) {
          final policy = (d['items'] as List? ?? const []).cast<Map>().where((i) => i['type'] == 'INSURANCE').firstOrNull;
          if (policy == null) return [NoteStrip(context.t('No insurance policy is recorded for this vehicle.', 'لا توجد وثيقة تأمين مسجلة لهذه السيارة.'))];
          return [
            SterzoCard(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(context.t('Your recorded policy', 'وثيقتك المسجلة'), style: const TextStyle(fontWeight: FontWeight.w600)),
                  Facts([
                    (context.t('Provider', 'الشركة'), policy['provider'] as String?),
                    (context.t('Policy number', 'رقم الوثيقة'), policy['policyNumber'] == null ? null : ltr('${policy['policyNumber']}')),
                    (context.t('Expires on', 'تنتهي في'), policy['expiryDate'] == null ? null : context.date(policy['expiryDate'])),
                  ]),
                  if (policy['documentUrl'] != null) TextButton(onPressed: () => openFile(context, policy['documentUrl'] as String?), child: Text(context.t('Open the policy', 'فتح الوثيقة'))),
                ],
              ),
            ),
          ];
        }),
        SectionTitle(context.t('In order', 'بالترتيب')),
        for (final (i, (en, ar)) in const [
          ('Make sure everyone is safe and call emergency services if needed.', 'تأكد من سلامة الجميع واتصل بالطوارئ لو لزم الأمر.'),
          ('Call your insurer before moving or repairing the vehicle. Use the number printed on your policy.', 'اتصل بشركة التأمين قبل تحريك السيارة أو إصلاحها، على الرقم المكتوب في الوثيقة.'),
          ('Ask whether a police report is required for your claim.', 'اسأل هل المطالبة تحتاج محضر شرطة.'),
          ('Keep the photos, the other driver’s details and every receipt.', 'احتفظ بالصور وبيانات الطرف الآخر وكل الإيصالات.'),
          ('Do not start repairs until the insurer has inspected the damage.', 'لا تبدأ الإصلاح قبل معاينة شركة التأمين.'),
        ].indexed)
          Padding(
            padding: const EdgeInsets.only(bottom: 16),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                SizedBox(width: 28, child: Text('${i + 1}', style: TextStyle(fontSize: 17, color: context.c.accent, fontWeight: FontWeight.w600))),
                Expanded(child: Text(context.t(en, ar), style: const TextStyle(fontSize: 14.5, height: 1.55))),
              ],
            ),
          ),
        NoteStrip(context.t('General guidance. The terms of your policy always come first.', 'إرشادات عامة. شروط وثيقتك هي الأساس دائمًا.')),
      ],
    );
  }
}
