import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:google_fonts/google_fonts.dart';
import '../../../core/l10n/app_strings.dart';
import '../../../core/state/app_providers.dart';
import '../../../core/theme/sterzo_theme.dart';

class AccessScreen extends ConsumerStatefulWidget {
  const AccessScreen({super.key});

  @override
  ConsumerState<AccessScreen> createState() => _AccessScreenState();
}

class _AccessScreenState extends ConsumerState<AccessScreen> {
  List<Map<String, dynamic>> _services = [];
  List<Map<String, dynamic>> _partners = [];
  List<Map<String, dynamic>> _bookings = [];
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final dio = ref.read(apiClientProvider).dio;
      final res = await Future.wait([
        dio.get('/services'),
        dio.get('/partners'),
        dio.get('/bookings'),
      ]);
      setState(() {
        _services = List<Map<String, dynamic>>.from(res[0].data['items'] ?? []);
        _partners = List<Map<String, dynamic>>.from(res[1].data['items'] ?? []);
        _bookings = List<Map<String, dynamic>>.from(res[2].data['items'] ?? []);
        _loading = false;
      });
    } catch (_) {
      setState(() => _loading = false);
    }
  }

  Future<void> _openBookingSheet(Map<String, dynamic> partner, Map<String, dynamic> service) async {
    final garage = await ref.read(garageDataProvider.future);
    final vehicles = List<Map<String, dynamic>>.from(garage['vehicles'] ?? []);
    if (vehicles.isEmpty) return;
    final vehicleId = vehicles[0]['id'];
    final branches = List<Map<String, dynamic>>.from(partner['branches'] ?? []);
    if (branches.isEmpty) return;
    final branchId = branches[0]['id'];

    final tomorrow = DateTime.now().add(const Duration(days: 1)).toIso8601String().substring(0, 10);
    final slotsRes = await ref.read(apiClientProvider).dio.get('/availability/slots', queryParameters: {
      'branchId': branchId,
      'date': tomorrow,
    });
    final slots = List<Map<String, dynamic>>.from(slotsRes.data['items'] ?? []);

    if (!mounted) return;
    await showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      builder: (ctx) => Padding(
        padding: const EdgeInsets.all(20),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text('Book ${service['name']}', style: Theme.of(ctx).textTheme.titleLarge),
            Text('${partner['businessName']} · ${branches[0]['name']} · $tomorrow', style: Theme.of(ctx).textTheme.bodySmall),
            const SizedBox(height: 16),
            if (slots.isEmpty)
              const Text('No published slots available for tomorrow. Ask partner to publish slots.')
            else
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: slots.map((slot) {
                  return ActionChip(
                    label: Text('${slot['startTime']} - ${slot['endTime']}'),
                    onPressed: () async {
                      await ref.read(apiClientProvider).dio.post('/bookings', data: {
                        'vehicleId': vehicleId,
                        'partnerId': partner['id'],
                        'branchId': branchId,
                        'serviceId': service['id'],
                        'slotId': slot['id'],
                        'idempotencyKey': 'mob-${DateTime.now().millisecondsSinceEpoch}',
                      });
                      if (ctx.mounted) Navigator.pop(ctx);
                      if (mounted) {
                        ScaffoldMessenger.of(context).showSnackBar(
                          const SnackBar(content: Text('Booking submitted (Pending Partner Confirmation)')),
                        );
                      }
                      _load();
                    },
                  );
                }).toList(),
              ),
          ],
        ),
      ),
    );
  }

  Future<void> _openRoadsideSheet() async {
    final garage = await ref.read(garageDataProvider.future);
    final vehicles = List<Map<String, dynamic>>.from(garage['vehicles'] ?? []);
    if (vehicles.isEmpty) return;
    final vehicleId = vehicles[0]['id'];
    final roadsidePartner = _partners.firstWhere(
      (p) => p['category'] == 'ROADSIDE',
      orElse: () => _partners.first,
    );
    final addrCtrl = TextEditingController(text: 'New Cairo — Ring Road Km 12');
    String type = 'SAFE_TOW';

    if (!mounted) return;
    await showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setModalState) => Padding(
          padding: EdgeInsets.only(left: 20, right: 20, top: 20, bottom: MediaQuery.of(ctx).viewInsets.bottom + 20),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text('Roadside Assistance', style: Theme.of(ctx).textTheme.titleLarge),
              const SizedBox(height: 12),
              DropdownButtonFormField<String>(
                initialValue: type,
                items: const [
                  DropdownMenuItem(value: 'SAFE_TOW', child: Text('Safe Tow (Flatbed)')),
                  DropdownMenuItem(value: 'JUMP_START', child: Text('Jump Start')),
                  DropdownMenuItem(value: 'FLAT_TYRE', child: Text('Flat Tyre')),
                  DropdownMenuItem(value: 'BATTERY_EMERGENCY', child: Text('Battery Emergency')),
                  DropdownMenuItem(value: 'FUEL_SUPPORT', child: Text('Fuel Support')),
                  DropdownMenuItem(value: 'ACCIDENT_FIRST_STEP', child: Text('Accident First Step')),
                ],
                onChanged: (v) => setModalState(() => type = v ?? 'SAFE_TOW'),
              ),
              const SizedBox(height: 12),
              TextField(controller: addrCtrl, decoration: const InputDecoration(labelText: 'Location / Landmark', border: OutlineInputBorder())),
              const SizedBox(height: 16),
              SizedBox(
                width: double.infinity,
                height: 48,
                child: FilledButton(
                  style: FilledButton.styleFrom(backgroundColor: SterzoColors.error, foregroundColor: Colors.white),
                  onPressed: () async {
                    await ref.read(apiClientProvider).dio.post('/roadside', data: {
                      'vehicleId': vehicleId,
                      'partnerId': roadsidePartner['id'],
                      'assistanceType': type,
                      'addressText': addrCtrl.text.trim(),
                    });
                    if (ctx.mounted) Navigator.pop(ctx);
                    if (mounted) {
                      ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Roadside request dispatched')));
                    }
                  },
                  child: const Text('Request Immediate Assistance'),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final s = AppStrings(ref.watch(localeProvider).languageCode);
    if (_loading) return const Scaffold(body: Center(child: CircularProgressIndicator()));

    final defaultPartner = _partners.isNotEmpty ? _partners.first : null;

    return Scaffold(
      appBar: AppBar(title: Text(s.access)),
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          padding: const EdgeInsets.all(20),
          children: [
            Text(s.whatDoesVehicleNeed, style: GoogleFonts.bodoniModa(fontSize: 26, fontWeight: FontWeight.w600)),
            const SizedBox(height: 16),

            // Roadside Emergency Card
            Card(
              color: SterzoColors.error.withValues(alpha: 0.1),
              child: ListTile(
                leading: const Icon(Icons.emergency_outlined, color: SterzoColors.error),
                title: Text(s.roadside, style: const TextStyle(fontWeight: FontWeight.bold)),
                subtitle: const Text('Safe Tow, Jump Start, Flat Tyre, Battery, Fuel'),
                trailing: const Icon(Icons.arrow_forward_ios_rounded, size: 16),
                onTap: _openRoadsideSheet,
              ),
            ),
            const SizedBox(height: 20),

            Text('SERVICES & CERTIFIED PARTNERS', style: GoogleFonts.sourceCodePro(fontSize: 11, color: SterzoColors.champagneLight)),
            const SizedBox(height: 10),
            ..._services.map((srv) => Card(
                  margin: const EdgeInsets.only(bottom: 10),
                  child: ListTile(
                    title: Text(s.isAr ? (srv['nameAr'] ?? srv['name']) : (srv['name'] ?? '')),
                    subtitle: Text('${srv['category']} · ${srv['requiresDiagnosticConfirmation'] == true ? "Request to Confirm" : "Slot Booking"}'),
                    trailing: FilledButton(
                      style: FilledButton.styleFrom(backgroundColor: SterzoColors.champagne, foregroundColor: SterzoColors.darkSurface),
                      onPressed: defaultPartner == null ? null : () => _openBookingSheet(defaultPartner, srv),
                      child: const Text('Book'),
                    ),
                  ),
                )),

            const SizedBox(height: 20),
            Text('BOOKING HISTORY', style: GoogleFonts.sourceCodePro(fontSize: 11, color: SterzoColors.champagneLight)),
            const SizedBox(height: 10),
            ..._bookings.map((b) {
              final quote = b['quotation'] as Map<String, dynamic>?;
              return Card(
                margin: const EdgeInsets.only(bottom: 10),
                child: Padding(
                  padding: const EdgeInsets.all(14),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Text(b['reference'] ?? '', style: GoogleFonts.sourceCodePro(fontSize: 12, color: SterzoColors.champagne)),
                          Chip(label: Text(b['status'] ?? '', style: const TextStyle(fontSize: 10))),
                        ],
                      ),
                      Text('${b['service']?['name'] ?? ''} · ${b['partner']?['businessName'] ?? ''}'),
                      Text('${b['preferredDate']} ${b['preferredTime']}', style: GoogleFonts.sourceCodePro(fontSize: 12)),
                      if (quote != null && quote['status'] == 'PROVIDED') ...[
                        const SizedBox(height: 10),
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            Text('Quotation: ${quote['amountEgp']} EGP', style: const TextStyle(fontWeight: FontWeight.bold, color: SterzoColors.pulseTeal)),
                            Row(
                              children: [
                                TextButton(
                                  onPressed: () async {
                                    await ref.read(apiClientProvider).dio.patch('/bookings/${b['id']}/quotation/respond', data: {'decision': 'CUSTOMER_APPROVED'});
                                    _load();
                                  },
                                  child: const Text('Approve'),
                                ),
                                TextButton(
                                  onPressed: () async {
                                    await ref.read(apiClientProvider).dio.patch('/bookings/${b['id']}/quotation/respond', data: {'decision': 'CUSTOMER_REJECTED'});
                                    _load();
                                  },
                                  child: const Text('Decline'),
                                ),
                              ],
                            ),
                          ],
                        ),
                      ],
                    ],
                  ),
                ),
              );
            }),
          ],
        ),
      ),
    );
  }
}
