import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:google_fonts/google_fonts.dart';
import '../../../core/l10n/app_strings.dart';
import '../../../core/network/api_client.dart';
import '../../../core/state/app_providers.dart';
import '../../../core/theme/sterzo_theme.dart';

class ProfileScreen extends ConsumerStatefulWidget {
  const ProfileScreen({super.key});

  @override
  ConsumerState<ProfileScreen> createState() => _ProfileScreenState();
}

class _ProfileScreenState extends ConsumerState<ProfileScreen> {
  Map<String, dynamic>? _me;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final res = await ref.read(apiClientProvider).dio.get('/auth/me');
      if (mounted) setState(() => _me = Map<String, dynamic>.from(res.data));
    } catch (_) {}
  }

  Future<void> _activateQr() async {
    final ctrl = TextEditingController();
    await showDialog(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Activate Vehicle QR'),
        content: TextField(
          controller: ctrl,
          decoration: const InputDecoration(labelText: 'QR Token (e.g. STZ-QR-DEMO2026)'),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')),
          FilledButton(
            onPressed: () async {
              try {
                await ref.read(apiClientProvider).dio.post('/vehicle-activation/qr/verify', data: {'token': ctrl.text.trim()});
                ref.invalidate(garageDataProvider);
                if (ctx.mounted) Navigator.pop(ctx);
                if (mounted) {
                  ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Vehicle activated in your Garage!')));
                }
              } catch (e) {
                if (mounted) {
                  ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('QR activation failed: $e')));
                }
              }
            },
            child: const Text('Activate'),
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final locale = ref.watch(localeProvider);
    final themeMode = ref.watch(themeModeProvider);
    final s = AppStrings(locale.languageCode);

    return Scaffold(
      appBar: AppBar(title: Text(s.profile)),
      body: ListView(
        padding: const EdgeInsets.all(20),
        children: [
          Card(
            child: ListTile(
              leading: const CircleAvatar(
                backgroundColor: SterzoColors.champagne,
                child: Icon(Icons.person, color: SterzoColors.darkSurface),
              ),
              title: Text(_me?['name'] ?? 'STERZO OWNER', style: const TextStyle(fontWeight: FontWeight.bold)),
              subtitle: Text(_me?['phone'] ?? '', style: GoogleFonts.sourceCodePro(fontSize: 12)),
            ),
          ),
          const SizedBox(height: 16),

          Card(
            child: Column(
              children: [
                ListTile(
                  leading: const Icon(Icons.qr_code_scanner_rounded, color: SterzoColors.champagne),
                  title: Text(s.activateVehicle),
                  trailing: const Icon(Icons.chevron_right),
                  onTap: _activateQr,
                ),
                const Divider(height: 1),
                ListTile(
                  leading: const Icon(Icons.workspace_premium_outlined, color: SterzoColors.champagne),
                  title: Text(s.rewards),
                  trailing: const Icon(Icons.chevron_right),
                  onTap: () => context.push('/loyalty'),
                ),
                const Divider(height: 1),
                ListTile(
                  leading: const Icon(Icons.password_rounded),
                  title: Text(s.changePassword),
                  trailing: const Icon(Icons.chevron_right),
                  onTap: () => context.push('/account/password'),
                ),
                const Divider(height: 1),
                SwitchListTile(
                  secondary: const Icon(Icons.dark_mode_outlined),
                  title: Text('${s.theme} (Dark Mode)'),
                  value: themeMode == ThemeMode.dark,
                  onChanged: (v) async {
                    final next = v ? ThemeMode.dark : ThemeMode.light;
                    ref.read(themeModeProvider.notifier).state = next;
                    await ref.read(apiClientProvider).dio.patch('/auth/me', data: {'preferredTheme': v ? 'dark' : 'light'});
                  },
                ),
                const Divider(height: 1),
                SwitchListTile(
                  secondary: const Icon(Icons.language_rounded),
                  title: Text('${s.language} (العربية RTL)'),
                  value: locale.languageCode == 'ar',
                  onChanged: (v) async {
                    final next = Locale(v ? 'ar' : 'en');
                    ref.read(localeProvider.notifier).state = next;
                    await ref.read(apiClientProvider).dio.patch('/auth/me', data: {'preferredLocale': v ? 'ar' : 'en'});
                  },
                ),
              ],
            ),
          ),
          const SizedBox(height: 24),

          SizedBox(
            height: 48,
            child: OutlinedButton.icon(
              style: OutlinedButton.styleFrom(foregroundColor: Colors.redAccent),
              icon: const Icon(Icons.logout_rounded),
              label: Text(s.signOut),
              onPressed: () async {
                await ApiClient.clearToken();
                ref.read(authTokenProvider.notifier).state = null;
                if (context.mounted) context.go('/auth');
              },
            ),
          ),
        ],
      ),
    );
  }
}

class NotificationsScreen extends ConsumerWidget {
  const NotificationsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final asyncNotifs = ref.watch(notificationsProvider);
    return Scaffold(
      appBar: AppBar(
        title: const Text('Notifications'),
        actions: [
          TextButton(
            onPressed: () async {
              await ref.read(apiClientProvider).dio.post('/notifications/read-all');
              ref.invalidate(notificationsProvider);
            },
            child: const Text('Mark all read'),
          ),
        ],
      ),
      body: asyncNotifs.when(
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (e, _) => Center(child: Text('$e')),
        data: (data) {
          final items = List<Map<String, dynamic>>.from(data['items'] ?? []);
          if (items.isEmpty) return const Center(child: Text('No notifications yet.'));
          return ListView.builder(
            itemCount: items.length,
            itemBuilder: (_, i) {
              final n = items[i];
              return ListTile(
                leading: Icon(
                  n['readAt'] == null ? Icons.circle : Icons.check_circle_outline,
                  size: 14,
                  color: n['readAt'] == null ? SterzoColors.pulseTeal : Colors.grey,
                ),
                title: Text(n['title'] ?? ''),
                subtitle: Text(n['body'] ?? ''),
              );
            },
          );
        },
      ),
    );
  }
}
