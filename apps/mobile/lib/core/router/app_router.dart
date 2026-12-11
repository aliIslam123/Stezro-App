import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../l10n/app_strings.dart';
import '../state/app_providers.dart';
import '../../features/auth/presentation/splash_onboarding_screen.dart';
import '../../features/garage/presentation/garage_screen.dart';
import '../../features/logbook/presentation/logbook_screen.dart';
import '../../features/pulse/presentation/pulse_screen.dart';
import '../../features/access/presentation/access_screen.dart';
import '../../features/loyalty/presentation/loyalty_screen.dart';
import '../../features/profile/presentation/profile_screen.dart';

final appRouterProvider = Provider<GoRouter>((ref) {
  return GoRouter(
    initialLocation: '/splash',
    routes: [
      GoRoute(path: '/splash', builder: (_, __) => const SplashScreen()),
      GoRoute(path: '/onboarding', builder: (_, __) => const OnboardingScreen()),
      GoRoute(path: '/auth', builder: (_, __) => const AuthQrScreen()),
      GoRoute(path: '/change-password', builder: (_, __) => const ChangePasswordScreen()),
      GoRoute(path: '/account/password', builder: (_, __) => const ChangePasswordScreen(forced: false)),
      GoRoute(path: '/loyalty', builder: (_, __) => const LoyaltyScreen()),
      GoRoute(path: '/notifications', builder: (_, __) => const NotificationsScreen()),
      ShellRoute(
        builder: (context, state, child) => _MainScaffold(location: state.uri.path, child: child),
        routes: [
          GoRoute(path: '/garage', builder: (_, __) => const GarageScreen()),
          GoRoute(path: '/logbook', builder: (_, __) => const LogbookScreen()),
          GoRoute(path: '/pulse', builder: (_, __) => const PulseScreen()),
          GoRoute(path: '/access', builder: (_, __) => const AccessScreen()),
          GoRoute(path: '/profile', builder: (_, __) => const ProfileScreen()),
        ],
      ),
    ],
  );
});

class _MainScaffold extends ConsumerWidget {
  final String location;
  final Widget child;
  const _MainScaffold({required this.location, required this.child});

  static const _tabs = ['/garage', '/logbook', '/pulse', '/access', '/profile'];

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = AppStrings(ref.watch(localeProvider).languageCode);
    final currentIndex = _tabs.indexWhere((t) => location.startsWith(t)).clamp(0, 4);

    return Scaffold(
      body: child,
      bottomNavigationBar: NavigationBar(
        selectedIndex: currentIndex,
        onDestinationSelected: (i) => context.go(_tabs[i]),
        destinations: [
          NavigationDestination(icon: const Icon(Icons.garage_outlined), label: s.garage),
          NavigationDestination(icon: const Icon(Icons.menu_book_outlined), label: s.logbook),
          NavigationDestination(icon: const Icon(Icons.monitor_heart_outlined), label: s.pulse),
          NavigationDestination(icon: const Icon(Icons.handyman_outlined), label: s.access),
          NavigationDestination(icon: const Icon(Icons.person_outline_rounded), label: s.profile),
        ],
      ),
    );
  }
}
