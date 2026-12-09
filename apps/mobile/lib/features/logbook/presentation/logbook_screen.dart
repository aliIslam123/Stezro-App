import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:google_fonts/google_fonts.dart';
import '../../../core/l10n/app_strings.dart';
import '../../../core/state/app_providers.dart';
import '../../../core/theme/sterzo_theme.dart';

class LogbookScreen extends ConsumerStatefulWidget {
  const LogbookScreen({super.key});

  @override
  ConsumerState<LogbookScreen> createState() => _LogbookScreenState();
}

class _LogbookScreenState extends ConsumerState<LogbookScreen> {
  Map<String, dynamic>? _logbook;
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final garage = await ref.read(garageDataProvider.future);
      final vehicles = List<Map<String, dynamic>>.from(garage['vehicles'] ?? []);
      if (vehicles.isEmpty) {
        setState(() => _loading = false);
        return;
      }
      final idx = ref.read(selectedVehicleIndexProvider).clamp(0, vehicles.length - 1);
      final vehicleId = vehicles[idx]['id'];
      final res = await ref.read(apiClientProvider).dio.get('/vehicles/$vehicleId/logbook');
      setState(() {
        _logbook = Map<String, dynamic>.from(res.data);
        _loading = false;
      });
    } catch (e) {
      setState(() {
        _error = e.toString();
        _loading = false;
      });
    }
  }

  Future<void> _openAddRecordDialog() async {
    if (_logbook == null) return;
    final vehicleId = _logbook!['vehicle']['id'];
    final typeCtrl = TextEditingController(text: 'Oil Service');
    final mileageCtrl = TextEditingController(text: '${_logbook!['vehicle']['mileage'] ?? 0}');
    final providerCtrl = TextEditingController();
    final notesCtrl = TextEditingController();

    await showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      builder: (ctx) => Padding(
        padding: EdgeInsets.only(
          left: 20,
          right: 20,
          top: 20,
          bottom: MediaQuery.of(ctx).viewInsets.bottom + 20,
        ),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text('Add to Sterzo Logbook', style: Theme.of(ctx).textTheme.titleLarge),
            const SizedBox(height: 12),
            TextField(controller: typeCtrl, decoration: const InputDecoration(labelText: 'Record Type', border: OutlineInputBorder())),
            const SizedBox(height: 10),
            TextField(controller: mileageCtrl, keyboardType: TextInputType.number, decoration: const InputDecoration(labelText: 'Mileage (km)', border: OutlineInputBorder())),
            const SizedBox(height: 10),
            TextField(controller: providerCtrl, decoration: const InputDecoration(labelText: 'Service Provider', border: OutlineInputBorder())),
            const SizedBox(height: 10),
            TextField(controller: notesCtrl, decoration: const InputDecoration(labelText: 'Notes', border: OutlineInputBorder())),
            const SizedBox(height: 16),
            SizedBox(
              width: double.infinity,
              height: 48,
              child: FilledButton(
                style: FilledButton.styleFrom(backgroundColor: SterzoColors.champagne, foregroundColor: SterzoColors.darkSurface),
                onPressed: () async {
                  await ref.read(apiClientProvider).dio.post('/vehicles/$vehicleId/logbook/records', data: {
                    'recordType': typeCtrl.text.trim(),
                    'recordDate': DateTime.now().toIso8601String(),
                    'mileage': int.tryParse(mileageCtrl.text.trim()) ?? 0,
                    'providerName': providerCtrl.text.trim().isEmpty ? 'Self Reported' : providerCtrl.text.trim(),
                    'notes': notesCtrl.text.trim(),
                    'submitNow': true,
                  });
                  if (ctx.mounted) Navigator.pop(ctx);
                  _load();
                },
                child: const Text('Submit Record'),
              ),
            ),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final s = AppStrings(ref.watch(localeProvider).languageCode);
    if (_loading) return const Scaffold(body: Center(child: CircularProgressIndicator()));
    if (_error != null) return Scaffold(body: Center(child: Text(_error!)));
    if (_logbook == null) return const Scaffold(body: Center(child: Text('No active vehicle')));

    final v = _logbook!['vehicle'] as Map<String, dynamic>;
    final chapters = List<Map<String, dynamic>>.from(_logbook!['chapters'] ?? []);
    final records = List<Map<String, dynamic>>.from(_logbook!['records'] ?? []);

    return Scaffold(
      appBar: AppBar(
        title: Text(s.logbook),
        actions: [
          TextButton.icon(
            onPressed: _openAddRecordDialog,
            icon: const Icon(Icons.add_circle_outline, size: 18),
            label: Text(s.addToLogbook),
          ),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          padding: const EdgeInsets.all(20),
          children: [
            // Digital Passport Book Card
            Card(
              child: Padding(
                padding: const EdgeInsets.all(20),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text('STERZO LOGBOOK', style: GoogleFonts.sourceCodePro(fontSize: 11, color: SterzoColors.champagne, letterSpacing: 2)),
                    const SizedBox(height: 6),
                    Text('${v['make']} ${v['model']} · ${v['year']}', style: GoogleFonts.bodoniModa(fontSize: 24, fontWeight: FontWeight.w600)),
                    const SizedBox(height: 6),
                    Text('Sterzo ID: ${v['sterzoId']} · VIN: ${v['vin']}', style: GoogleFonts.sourceCodePro(fontSize: 12, color: SterzoColors.champagneLight)),
                    const SizedBox(height: 10),
                    Text('${_logbook!['chapterCount']} Chapters · ${_logbook!['verifiedRecordsCount']} Verified Records',
                        style: GoogleFonts.sourceCodePro(fontSize: 12, color: SterzoColors.pulseTeal)),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 20),

            Text('CHAPTERS', style: GoogleFonts.sourceCodePro(fontSize: 11, color: SterzoColors.champagneLight, letterSpacing: 1.5)),
            const SizedBox(height: 10),
            ...chapters.map((ch) => Card(
                  margin: const EdgeInsets.only(bottom: 8),
                  child: ExpansionTile(
                    leading: Text(ch['code'] ?? '', style: GoogleFonts.sourceCodePro(color: SterzoColors.champagne, fontWeight: FontWeight.bold)),
                    title: Text(s.isAr ? (ch['titleAr'] ?? ch['title']) : ch['title']),
                    children: [
                      Padding(
                        padding: const EdgeInsets.all(14),
                        child: Text(
                          ch['data'] != null ? ch['data'].toString() : 'Verified baseline chapter.',
                          style: GoogleFonts.sourceCodePro(fontSize: 12),
                        ),
                      ),
                    ],
                  ),
                )),

            const SizedBox(height: 20),
            Text('RECORDS & TIMELINE', style: GoogleFonts.sourceCodePro(fontSize: 11, color: SterzoColors.champagneLight, letterSpacing: 1.5)),
            const SizedBox(height: 10),
            ...records.map((r) => Card(
                  margin: const EdgeInsets.only(bottom: 10),
                  child: ListTile(
                    title: Text('${r['recordType']} · ${r['providerName']}'),
                    subtitle: Text('${r['mileage']} km · ${r['notes'] ?? ''}'),
                    trailing: Chip(label: Text(r['verificationStatus'] ?? '', style: const TextStyle(fontSize: 11))),
                  ),
                )),
          ],
        ),
      ),
    );
  }
}
