import 'package:dio/dio.dart';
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
      var next = '/garage';
      try {
        final me = await ref.read(apiClientProvider).dio.get('/auth/me');
        if (me.data['mustChangePassword'] == true) next = '/change-password';
      } on DioException catch (e) {
        if (e.response?.statusCode == 401) {
          await ApiClient.clearToken();
          ref.read(authTokenProvider.notifier).state = null;
          next = '/auth';
        }
      } catch (_) {}
      if (!mounted) return;
      context.go(next);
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

String describeApiError(Object error, {String fallback = 'Something went wrong. Please try again.'}) {
  if (error is DioException) {
    final data = error.response?.data;
    if (data is Map && data['message'] is String) return data['message'] as String;
    if (error.type == DioExceptionType.connectionError ||
        error.type == DioExceptionType.connectionTimeout ||
        error.type == DioExceptionType.receiveTimeout) {
      return 'Cannot reach the STERZO server. Check your internet connection.';
    }
  }
  return fallback;
}

class AuthQrScreen extends ConsumerStatefulWidget {
  const AuthQrScreen({super.key});

  @override
  ConsumerState<AuthQrScreen> createState() => _AuthQrScreenState();
}

class _AuthQrScreenState extends ConsumerState<AuthQrScreen> {
  final _usernameCtrl = TextEditingController();
  final _passwordCtrl = TextEditingController();
  final _qrCtrl = TextEditingController();
  bool _loading = false;
  bool _obscure = true;
  String? _error;

  @override
  void dispose() {
    _usernameCtrl.dispose();
    _passwordCtrl.dispose();
    _qrCtrl.dispose();
    super.dispose();
  }

  Future<void> _signIn() async {
    final username = _usernameCtrl.text.trim();
    if (username.isEmpty || _passwordCtrl.text.isEmpty) {
      setState(() => _error = 'Enter your username and password.');
      return;
    }
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final dio = ref.read(apiClientProvider).dio;
      final res = await dio.post('/auth/login', data: {
        'username': username,
        'password': _passwordCtrl.text,
        'portal': 'CUSTOMER',
      });
      final token = res.data['token'] as String;
      await ApiClient.setToken(token);
      ref.read(authTokenProvider.notifier).state = token;

      if (_qrCtrl.text.trim().isNotEmpty) {
        await dio.post('/vehicle-activation/qr/verify', data: {
          'token': _qrCtrl.text.trim(),
        });
      }
      if (!mounted) return;
      if (res.data['mustChangePassword'] == true) {
        context.go('/change-password');
      } else {
        context.go('/garage');
      }
    } catch (e) {
      if (mounted) {
        setState(() => _error = describeApiError(e, fallback: 'Sign in failed. Check your username and password.'));
      }
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('STERZO ACCESS')),
      body: SingleChildScrollView(
        padding: const EdgeInsets.all(24),
        child: AutofillGroup(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text('Owner Sign In',
                  style: GoogleFonts.bodoniModa(
                      fontSize: 30, fontWeight: FontWeight.w600)),
              const SizedBox(height: 8),
              const Text('Sign in with the username and password provided by STERZO.'),
              const SizedBox(height: 24),
              if (_error != null)
                Container(
                  padding: const EdgeInsets.all(12),
                  margin: const EdgeInsets.only(bottom: 16),
                  decoration: BoxDecoration(
                    color: SterzoColors.error.withValues(alpha: 0.12),
                    borderRadius: BorderRadius.circular(12),
                  ),
                  child: Text(_error!,
                      style: const TextStyle(color: Colors.redAccent)),
                ),
              TextField(
                controller: _usernameCtrl,
                autocorrect: false,
                enableSuggestions: false,
                textInputAction: TextInputAction.next,
                autofillHints: const [AutofillHints.username],
                decoration: const InputDecoration(
                    labelText: 'Username',
                    prefixIcon: Icon(Icons.person_outline_rounded),
                    border: OutlineInputBorder()),
              ),
              const SizedBox(height: 16),
              TextField(
                controller: _passwordCtrl,
                obscureText: _obscure,
                textInputAction: TextInputAction.done,
                autofillHints: const [AutofillHints.password],
                onSubmitted: (_) => _loading ? null : _signIn(),
                decoration: InputDecoration(
                  labelText: 'Password',
                  prefixIcon: const Icon(Icons.lock_outline_rounded),
                  border: const OutlineInputBorder(),
                  suffixIcon: IconButton(
                    icon: Icon(_obscure ? Icons.visibility_outlined : Icons.visibility_off_outlined),
                    onPressed: () => setState(() => _obscure = !_obscure),
                  ),
                ),
              ),
              const SizedBox(height: 16),
              TextField(
                controller: _qrCtrl,
                decoration: const InputDecoration(
                  labelText: 'Optional Vehicle Activation QR Token',
                  border: OutlineInputBorder(),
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
                    shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(14)),
                  ),
                  onPressed: _loading ? null : _signIn,
                  child: Text(
                      _loading ? 'Please wait...' : 'Sign In & Enter Garage'),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// Shown right after the first sign-in with an admin-issued password (forced),
/// and from the Profile screen (optional).
class ChangePasswordScreen extends ConsumerStatefulWidget {
  final bool forced;
  const ChangePasswordScreen({super.key, this.forced = true});

  @override
  ConsumerState<ChangePasswordScreen> createState() => _ChangePasswordScreenState();
}

class _ChangePasswordScreenState extends ConsumerState<ChangePasswordScreen> {
  final _currentCtrl = TextEditingController();
  final _newCtrl = TextEditingController();
  final _confirmCtrl = TextEditingController();
  final _usernameCtrl = TextEditingController();
  bool _loading = false;
  String? _error;

  @override
  void dispose() {
    _currentCtrl.dispose();
    _newCtrl.dispose();
    _confirmCtrl.dispose();
    _usernameCtrl.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final newPass = _newCtrl.text;
    final newUsername = _usernameCtrl.text.trim();
    String? problem;
    if (_currentCtrl.text.isEmpty) {
      problem = 'Enter your current password.';
    } else if (newPass.length < 8) {
      problem = 'The new password must be at least 8 characters.';
    } else if (newPass != _confirmCtrl.text) {
      problem = 'The new passwords do not match.';
    } else if (newUsername.isNotEmpty && !RegExp(r'^[a-zA-Z0-9._-]{3,32}$').hasMatch(newUsername)) {
      problem = 'Username: 3-32 letters, numbers, dots, dashes or underscores.';
    }
    if (problem != null) {
      setState(() => _error = problem);
      return;
    }

    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      await ref.read(apiClientProvider).dio.post('/auth/change-password', data: {
        'currentPassword': _currentCtrl.text,
        'newPassword': newPass,
        if (newUsername.isNotEmpty) 'newUsername': newUsername,
      });
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Your login details were updated.')),
      );
      if (widget.forced || !context.canPop()) {
        context.go('/garage');
      } else {
        context.pop();
      }
    } catch (e) {
      if (mounted) setState(() => _error = describeApiError(e));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _signOut() async {
    await ApiClient.clearToken();
    ref.read(authTokenProvider.notifier).state = null;
    if (mounted) context.go('/auth');
  }

  @override
  Widget build(BuildContext context) {
    return PopScope(
      canPop: !widget.forced,
      child: Scaffold(
        appBar: AppBar(
          title: const Text('Change Password'),
          automaticallyImplyLeading: !widget.forced,
          actions: [
            if (widget.forced) TextButton(onPressed: _signOut, child: const Text('Sign out')),
          ],
        ),
        body: SingleChildScrollView(
          padding: const EdgeInsets.all(24),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(widget.forced ? 'Secure your account' : 'Update your login',
                  style: GoogleFonts.bodoniModa(fontSize: 28, fontWeight: FontWeight.w600)),
              const SizedBox(height: 8),
              Text(widget.forced
                  ? 'You signed in with a temporary password. Choose your own password to continue. You can also pick a new username.'
                  : 'Choose a new password. Leave the username empty to keep your current one.'),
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
                controller: _currentCtrl,
                obscureText: true,
                decoration: InputDecoration(
                  labelText: widget.forced ? 'Temporary password' : 'Current password',
                  border: const OutlineInputBorder(),
                ),
              ),
              const SizedBox(height: 16),
              TextField(
                controller: _newCtrl,
                obscureText: true,
                autofillHints: const [AutofillHints.newPassword],
                decoration: const InputDecoration(
                    labelText: 'New password (min. 8 characters)', border: OutlineInputBorder()),
              ),
              const SizedBox(height: 16),
              TextField(
                controller: _confirmCtrl,
                obscureText: true,
                decoration: const InputDecoration(
                    labelText: 'Confirm new password', border: OutlineInputBorder()),
              ),
              const SizedBox(height: 16),
              TextField(
                controller: _usernameCtrl,
                autocorrect: false,
                enableSuggestions: false,
                decoration: const InputDecoration(
                    labelText: 'New username (optional)', border: OutlineInputBorder()),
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
                  onPressed: _loading ? null : _submit,
                  child: Text(_loading ? 'Please wait...' : 'Save & Continue'),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
