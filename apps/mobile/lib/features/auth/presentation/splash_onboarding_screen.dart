import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:google_fonts/google_fonts.dart';
import '../../../core/network/api_client.dart';
import '../../../core/state/app_providers.dart';
import '../../../core/theme/sterzo_theme.dart';

class SplashScreen extends ConsumerStatefulWidget {
  const SplashScreen({super.key});

  @override
  ConsumerState<SplashScreen> createState() => _SplashScreenState();
}

class _SplashScreenState extends ConsumerState<SplashScreen> {
  @override
  void initState() {
    super.initState();
    _bootstrap();
  }

  Future<void> _bootstrap() async {
    await Future.delayed(const Duration(milliseconds: 900));
    final token = await ApiClient.getToken();
    if (!mounted) return;
    if (token != null && token.isNotEmpty) {
      ref.read(authTokenProvider.notifier).state = token;
      context.go('/garage');
    } else {
      context.go('/onboarding');
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: SterzoColors.darkSurface,
      body: Center(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(
              'STERZO AUTOMOBILI',
              style: GoogleFonts.bodoniModa(
                fontSize: 28,
                fontWeight: FontWeight.w600,
                color: SterzoColors.champagne,
                letterSpacing: 2,
              ),
            ),
            const SizedBox(height: 12),
            Text(
              'DIGITAL OWNERSHIP ECOSYSTEM',
              style: GoogleFonts.sourceCodePro(
                fontSize: 11,
                color: SterzoColors.champagneLight,
                letterSpacing: 3,
              ),
            ),
            const SizedBox(height: 32),
            const SizedBox(
              width: 24,
              height: 24,
              child: CircularProgressIndicator(strokeWidth: 2, color: SterzoColors.champagne),
            ),
          ],
        ),
      ),
    );
  }
}

class OnboardingScreen extends StatefulWidget {
  const OnboardingScreen({super.key});

  @override
  State<OnboardingScreen> createState() => _OnboardingScreenState();
}

class _OnboardingScreenState extends State<OnboardingScreen> {
  int _page = 0;
  final _pillars = const [
    ('Your Vehicle', 'Garage', 'A private digital home for your Sterzo vehicle, media, and verified status.'),
    ('Your Record', 'Sterzo Logbook', '12 structured chapters preserving inspection, specs, and ownership continuity.'),
    ('Your Advantage', 'Sterzo Pulse', 'Proactive maintenance calendar, mileage pulse, and warranty tracking.'),
    ('Your Access', 'Sterzo Access', 'Direct booking with certified partners, roadside dispatch, and loyalty rewards.'),
  ];

  @override
  Widget build(BuildContext context) {
    final p = _pillars[_page];
    return Scaffold(
      body: SafeArea(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Text(
                    'STERZO AUTOMOBILI',
                    style: GoogleFonts.bodoniModa(fontSize: 18, color: SterzoColors.champagne),
                  ),
                  TextButton(
                    onPressed: () => context.go('/auth'),
                    child: const Text('Skip'),
                  ),
                ],
              ),
              const Spacer(),
              Text(
                p.$2.toUpperCase(),
                style: GoogleFonts.sourceCodePro(fontSize: 12, color: SterzoColors.pulseTeal, letterSpacing: 2),
              ),
              const SizedBox(height: 8),
              Text(
                p.$1,
                style: GoogleFonts.bodoniModa(fontSize: 36, fontWeight: FontWeight.w600),
              ),
              const SizedBox(height: 16),
              Text(
                p.$3,
                style: Theme.of(context).textTheme.bodyLarge?.copyWith(color: SterzoColors.champagneLight),
              ),
              const Spacer(),
              Row(
                children: List.generate(
                  _pillars.length,
                  (i) => Container(
                    margin: const EdgeInsets.only(right: 8),
                    width: i == _page ? 24 : 8,
                    height: 6,
                    decoration: BoxDecoration(
                      color: i == _page ? SterzoColors.champagne : SterzoColors.darkOutline,
                      borderRadius: BorderRadius.circular(99),
                    ),
                  ),
                ),
              ),
              const SizedBox(height: 24),
              SizedBox(
                width: double.infinity,
                height: 52,
                child: FilledButton(
                  style: FilledButton.styleFrom(
                    backgroundColor: SterzoColors.champagne,
                    foregroundColor: SterzoColors.darkSurface,
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                  ),
                  onPressed: () {
                    if (_page < _pillars.length - 1) {
                      setState(() => _page++);
                    } else {
                      context.go('/auth');
                    }
                  },
                  child: Text(_page < _pillars.length - 1 ? 'Continue' : 'Enter Sterzo'),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class AuthQrScreen extends ConsumerStatefulWidget {
  const AuthQrScreen({super.key});

  @override
  ConsumerState<AuthQrScreen> createState() => _AuthQrScreenState();
}

class _AuthQrScreenState extends ConsumerState<AuthQrScreen> {
  final _phoneCtrl = TextEditingController(text: '+201012345678');
  final _otpCtrl = TextEditingController(text: '123456');
  final _qrCtrl = TextEditingController();
  bool _otpSent = false;
  bool _loading = false;
  String? _error;

  Future<void> _requestOtp() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      await ref.read(apiClientProvider).dio.post('/auth/otp/request', data: {'phone': _phoneCtrl.text.trim()});
      setState(() => _otpSent = true);
    } catch (e) {
      setState(() => _error = e.toString());
    } finally {
      setState(() => _loading = false);
    }
  }

  Future<void> _verifyOtp() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final res = await ref.read(apiClientProvider).dio.post('/auth/otp/verify', data: {
        'phone': _phoneCtrl.text.trim(),
        'code': _otpCtrl.text.trim(),
      });
      final token = res.data['token'] as String;
      await ApiClient.setToken(token);
      ref.read(authTokenProvider.notifier).state = token;

      if (_qrCtrl.text.trim().isNotEmpty) {
        await ref.read(apiClientProvider).dio.post('/vehicle-activation/qr/verify', data: {
          'token': _qrCtrl.text.trim(),
        });
      }
      if (!mounted) return;
      context.go('/garage');
    } catch (e) {
      setState(() => _error = 'Verification failed: $e');
    } finally {
      setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('STERZO ACCESS')),
      body: SingleChildScrollView(
        padding: const EdgeInsets.all(24),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text('Owner Sign In', style: GoogleFonts.bodoniModa(fontSize: 30, fontWeight: FontWeight.w600)),
            const SizedBox(height: 8),
            const Text('Authenticate with your registered Egyptian mobile number and optional delivery QR code.'),
            const SizedBox(height: 24),
            if (_error != null)
              Container(
                padding: const EdgeInsets.all(12),
                margin: const EdgeInsets.only(bottom: 16),
                decoration: BoxDecoration(
                  color: SterzoColors.error.withValues(alpha: 0.12),
                  borderRadius: BorderRadius.circular(12),
                ),
                child: Text(_error!, style: const TextStyle(color: Colors.redAccent)),
              ),
            TextField(
              controller: _phoneCtrl,
              keyboardType: TextInputType.phone,
              decoration: const InputDecoration(labelText: 'Mobile Number (+20...)', border: OutlineInputBorder()),
            ),
            const SizedBox(height: 16),
            if (_otpSent) ...[
              TextField(
                controller: _otpCtrl,
                keyboardType: TextInputType.number,
                decoration: const InputDecoration(labelText: '6-Digit OTP (Dev: 123456)', border: OutlineInputBorder()),
              ),
              const SizedBox(height: 16),
              TextField(
                controller: _qrCtrl,
                decoration: const InputDecoration(
                  labelText: 'Optional Vehicle Activation QR Token (e.g. STZ-QR-DEMO2026)',
                  border: OutlineInputBorder(),
                ),
              ),
              const SizedBox(height: 24),
            ],
            SizedBox(
              width: double.infinity,
              height: 52,
              child: FilledButton(
                style: FilledButton.styleFrom(
                  backgroundColor: SterzoColors.champagne,
                  foregroundColor: SterzoColors.darkSurface,
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                ),
                onPressed: _loading ? null : (_otpSent ? _verifyOtp : _requestOtp),
                child: Text(_loading ? 'Please wait...' : (_otpSent ? 'Verify & Enter Garage' : 'Send OTP Code')),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
