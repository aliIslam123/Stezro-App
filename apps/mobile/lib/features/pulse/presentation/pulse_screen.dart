import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:google_fonts/google_fonts.dart';
import '../../../core/l10n/app_strings.dart';
import '../../../core/state/app_providers.dart';
import '../../../core/theme/sterzo_theme.dart';

class PulseScreen extends ConsumerStatefulWidget {
  const PulseScreen({super.key});

  @override
  ConsumerState<PulseScreen> createState() => _PulseScreenState();
}

class _PulseScreenState extends ConsumerState<PulseScreen> with SingleTickerProviderStateMixin {
  late final AnimationController _waveCtrl;
  Map<String, dynamic>? _pulse;
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _waveCtrl = AnimationController(vsync: this, duration: const Duration(seconds: 3))..repeat(reverse: true);
    _load();
  }

  @override
  void dispose() {
    _waveCtrl.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final garage = await ref.read(garageDataProvider.future);
      final vehicles = List<Map<String, dynamic>>.from(garage['vehicles'] ?? []);
      if (vehicles.isEmpty) {
        setState(() => _loading = false);
        return;
      }
      final idx = ref.read(selectedVehicleIndexProvider).clamp(0, vehicles.length - 1);
      final vId = vehicles[idx]['id'];
      final res = await ref.read(apiClientProvider).dio.get('/vehicles/$vId/pulse');
      setState(() {
        _pulse = Map<String, dynamic>.from(res.data);
        _loading = false;
      });
    } catch (_) {
      setState(() => _loading = false);
    }
  }

  Future<void> _updateMileage() async {
    if (_pulse == null) return;
    final ctrl = TextEditingController(text: '${_pulse!['mileage'] ?? 0}');
    await showDialog(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Mileage Pulse Update'),
        content: TextField(
          controller: ctrl,
          keyboardType: TextInputType.number,
          decoration: const InputDecoration(labelText: 'Current Odometer (km)'),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')),
          FilledButton(
            onPressed: () async {
              final val = int.tryParse(ctrl.text.trim());
              if (val != null) {
                await ref.read(apiClientProvider).dio.post('/vehicles/${_pulse!['vehicleId']}/pulse/mileage', data: {'mileage': val});
              }
              if (ctx.mounted) Navigator.pop(ctx);
              ref.invalidate(garageDataProvider);
              _load();
            },
            child: const Text('Update'),
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final s = AppStrings(ref.watch(localeProvider).languageCode);
    if (_loading) return const Scaffold(body: Center(child: CircularProgressIndicator()));
    if (_pulse == null) return const Scaffold(body: Center(child: Text('No active vehicle')));

    final events = List<Map<String, dynamic>>.from(_pulse!['events'] ?? []);
    final latest = _pulse!['latestVerifiedEvent'] as Map<String, dynamic>?;

    return Scaffold(
      appBar: AppBar(
        title: Text(s.pulse),
        actions: [
          TextButton.icon(
            onPressed: _updateMileage,
            icon: const Icon(Icons.speed_rounded, size: 18),
            label: Text('${_pulse!['mileage']} km'),
          ),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          padding: const EdgeInsets.all(20),
          children: [
            // Calm Pulse Waveform Header
            Card(
              child: Padding(
                padding: const EdgeInsets.all(20),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    AnimatedBuilder(
                      animation: _waveCtrl,
                      builder: (_, __) => Container(
                        height: 4,
                        width: double.infinity,
                        decoration: BoxDecoration(
                          borderRadius: BorderRadius.circular(99),
                          gradient: LinearGradient(
                            colors: [
                              SterzoColors.pulseTeal.withValues(alpha: 0.2),
                              SterzoColors.pulseTeal,
                              SterzoColors.pulseTeal.withValues(alpha: 0.2),
                            ],
                            stops: [0, _waveCtrl.value, 1],
                          ),
                        ),
                      ),
                    ),
                    const SizedBox(height: 16),
                    Text(
                      'STERZO PULSE',
                      style: GoogleFonts.sourceCodePro(fontSize: 11, color: SterzoColors.pulseTeal, letterSpacing: 2),
                    ),
                    const SizedBox(height: 6),
                    Text(
                      (_pulse!['stateSummary'] ?? s.nothingNeedsAttention).toString(),
                      style: GoogleFonts.bodoniModa(fontSize: 24, fontWeight: FontWeight.w600),
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 16),

            if (latest != null) ...[
              Text('LATEST VERIFIED EVENT', style: GoogleFonts.sourceCodePro(fontSize: 11, color: SterzoColors.champagneLight)),
              const SizedBox(height: 8),
              Card(
                child: ListTile(
                  leading: const Icon(Icons.verified_rounded, color: SterzoColors.pulseTeal),
                  title: Text('${latest['recordType']}'),
                  subtitle: Text('${latest['providerName']} · ${latest['mileage']} km'),
                ),
              ),
              const SizedBox(height: 16),
            ],

            Text('MAINTENANCE, COVERAGE & PRESERVATION', style: GoogleFonts.sourceCodePro(fontSize: 11, color: SterzoColors.champagneLight)),
            const SizedBox(height: 8),
            ...events.map((e) => Card(
                  margin: const EdgeInsets.only(bottom: 10),
                  child: ListTile(
                    title: Text(s.isAr ? (e['titleAr'] ?? e['title']) : (e['title'] ?? '')),
                    subtitle: Text('${e['category']} · ${e['description'] ?? ''}'),
                    trailing: e['status'] == 'COMPLETED'
                        ? const Icon(Icons.check_circle, color: SterzoColors.pulseTeal)
                        : TextButton(
                            onPressed: () async {
                              await ref.read(apiClientProvider).dio.patch(
                                    '/vehicles/${_pulse!['vehicleId']}/pulse/events/${e['id']}',
                                    data: {'status': 'COMPLETED'},
                                  );
                              _load();
                            },
                            child: const Text('Done'),
                          ),
                  ),
                )),
          ],
        ),
      ),
    );
  }
}
