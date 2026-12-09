import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:google_fonts/google_fonts.dart';
import '../../../core/l10n/app_strings.dart';
import '../../../core/state/app_providers.dart';
import '../../../core/theme/sterzo_theme.dart';

class LoyaltyScreen extends ConsumerStatefulWidget {
  const LoyaltyScreen({super.key});

  @override
  ConsumerState<LoyaltyScreen> createState() => _LoyaltyScreenState();
}

class _LoyaltyScreenState extends ConsumerState<LoyaltyScreen> {
  Map<String, dynamic>? _summary;
  List<Map<String, dynamic>> _rewards = [];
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
      final res = await Future.wait([dio.get('/loyalty/summary'), dio.get('/rewards')]);
      setState(() {
        _summary = Map<String, dynamic>.from(res[0].data);
        _rewards = List<Map<String, dynamic>>.from(res[1].data['items'] ?? []);
        _loading = false;
      });
    } catch (_) {
      setState(() => _loading = false);
    }
  }

  Future<void> _redeem(Map<String, dynamic> reward) async {
    try {
      final res = await ref.read(apiClientProvider).dio.post('/rewards/${reward['id']}/redeem');
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Redeemed! Voucher Code: ${res.data['code']}')),
        );
      }
      _load();
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Redemption failed: $e')));
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = AppStrings(ref.watch(localeProvider).languageCode);
    if (_loading) return Scaffold(appBar: AppBar(title: Text(s.rewards)), body: const Center(child: CircularProgressIndicator()));

    final balance = _summary?['pointsBalance'] ?? 0;
    final pending = _summary?['pendingPoints'] ?? 0;
    final approved = _summary?['approvedPoints'] ?? 0;
    final ledger = List<Map<String, dynamic>>.from(_summary?['ledger'] ?? []);

    return Scaffold(
      appBar: AppBar(title: Text(s.rewards)),
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          padding: const EdgeInsets.all(20),
          children: [
            Card(
              child: Padding(
                padding: const EdgeInsets.all(20),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text('STERZO ADVANTAGE BALANCE', style: GoogleFonts.sourceCodePro(fontSize: 11, color: SterzoColors.champagne)),
                    const SizedBox(height: 6),
                    Text('$balance PTS', style: GoogleFonts.sourceCodePro(fontSize: 32, fontWeight: FontWeight.bold, color: SterzoColors.champagne)),
                    const SizedBox(height: 8),
                    Text('Approved: $approved · Pending Review: $pending', style: GoogleFonts.sourceCodePro(fontSize: 12, color: SterzoColors.pulseTeal)),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 20),

            Text('REWARDS CATALOG', style: GoogleFonts.sourceCodePro(fontSize: 11, color: SterzoColors.champagneLight)),
            const SizedBox(height: 8),
            ..._rewards.map((r) => Card(
                  margin: const EdgeInsets.only(bottom: 10),
                  child: ListTile(
                    title: Text(s.isAr ? (r['nameAr'] ?? r['name']) : (r['name'] ?? '')),
                    subtitle: Text('${r['pointsRequired']} pts · ${r['description'] ?? ''}'),
                    trailing: FilledButton(
                      style: FilledButton.styleFrom(backgroundColor: SterzoColors.champagne, foregroundColor: SterzoColors.darkSurface),
                      onPressed: balance >= (r['pointsRequired'] ?? 0) ? () => _redeem(r) : null,
                      child: const Text('Redeem'),
                    ),
                  ),
                )),

            const SizedBox(height: 20),
            Text('POINTS LEDGER', style: GoogleFonts.sourceCodePro(fontSize: 11, color: SterzoColors.champagneLight)),
            const SizedBox(height: 8),
            ...ledger.map((tx) => ListTile(
                  title: Text(tx['reason'] ?? tx['transactionType'] ?? ''),
                  subtitle: Text(tx['reference'] ?? '', style: GoogleFonts.sourceCodePro(fontSize: 11)),
                  trailing: Text(
                    '${(tx['points'] ?? 0) > 0 ? '+' : ''}${tx['points']}',
                    style: GoogleFonts.sourceCodePro(
                      fontWeight: FontWeight.bold,
                      color: (tx['points'] ?? 0) > 0 ? SterzoColors.pulseTeal : Colors.redAccent,
                    ),
                  ),
                )),
          ],
        ),
      ),
    );
  }
}
