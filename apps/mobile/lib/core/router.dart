import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../features/access/access_pages.dart';
import '../features/access/booking_pages.dart';
import '../features/access/product_pages.dart';
import '../features/access/requests_pages.dart';
import '../features/access/roadside_pages.dart';
import '../features/auth.dart';
import '../features/home.dart';
import '../features/logbook/chapter_pages.dart';
import '../features/logbook/record_pages.dart';
import '../features/media.dart';
import '../features/notifications.dart';
import '../features/job_care.dart';
import '../features/profile.dart';
import '../features/pulse/reminder_pages.dart';
import '../features/pulse/coverage_pages.dart';
import '../features/pulse/event_pages.dart';
import 'state.dart';
import 'theme.dart';

/// Screens anyone may open before signing in.
const _public = ['/sign-in', '/recovery', '/support-info', '/session-ended'];

final routerProvider = Provider<GoRouter>((ref) {
  final changes = ValueNotifier(0);
  ref.onDispose(changes.dispose);
  ref.listen(sessionProvider, (before, after) {
    if (before?.status != after.status) changes.value++;
  });

  String? guard(BuildContext context, GoRouterState state) {
    final at = state.matchedLocation;
    final here = state.uri.toString();
    // Where the owner was heading, such as a notification or the tag in the car.
    final from = state.uri.queryParameters['from'] ?? (at == '/' || _public.contains(at) || at.startsWith('/start') ? null : here);
    String to(String path) => from == null ? path : Uri(path: path, queryParameters: {'from': from}).toString();

    switch (ref.read(sessionProvider).status) {
      case SessionStatus.starting:
      case SessionStatus.unreachable:
        return at == '/start' ? null : to('/start');
      case SessionStatus.signedOut:
        return _public.contains(at) && at != '/session-ended' ? null : to('/sign-in');
      case SessionStatus.expired:
        return _public.contains(at) ? null : to('/session-ended');
      case SessionStatus.mustChangePassword:
        return at == '/first-password' ? null : to('/first-password');
      case SessionStatus.active:
        final done = at == '/' || at == '/start' || at == '/first-password' || (_public.contains(at) && at != '/support-info');
        return done ? (from ?? '/garage') : null;
    }
  }

  GoRoute page(String path, Widget Function(GoRouterState s) build) => GoRoute(
        path: path,
        pageBuilder: (context, state) => CustomTransitionPage(
          key: state.pageKey,
          transitionDuration: const Duration(milliseconds: 240),
          reverseTransitionDuration: const Duration(milliseconds: 200),
          child: build(state),
          transitionsBuilder: (context, animation, _, child) {
            final eased = CurvedAnimation(parent: animation, curve: Curves.easeOutCubic);
            final faded = FadeTransition(opacity: eased, child: child);
            if (context.reduceMotion) return faded;
            return SlideTransition(position: Tween(begin: const Offset(0, .018), end: Offset.zero).animate(eased), child: faded);
          },
        ),
      );
  String id(GoRouterState s) => s.pathParameters['id']!;
  String? q(GoRouterState s, String name) => s.uri.queryParameters[name];

  return GoRouter(
    initialLocation: '/start',
    refreshListenable: changes,
    redirect: guard,
    errorBuilder: (_, __) => const HomeTabs(index: 0),
    routes: [
      GoRoute(path: '/', redirect: (_, __) => '/garage'),
      page('/start', (_) => const StartPage()),
      page('/sign-in', (_) => const SignInPage()),
      page('/recovery', (_) => const RecoveryPage()),
      page('/support-info', (_) => const SupportPage(signedIn: false)),
      page('/session-ended', (_) => const SessionEndedPage()),
      page('/first-password', (_) => const ChangePasswordPage(first: true)),

      // The five tabs share one page, so each keeps its place.
      GoRoute(
        path: '/:tab(garage|logbook|pulse|access|profile)',
        pageBuilder: (_, state) => NoTransitionPage(
          key: const ValueKey('tabs'),
          child: HomeTabs(index: const ['garage', 'logbook', 'pulse', 'access', 'profile'].indexOf(state.pathParameters['tab']!)),
        ),
      ),

      page('/notifications', (_) => const NotificationsPage()),
      page('/film', (_) => const FilmPage()),

      page('/logbook/chapter/:code', (s) => ChapterPage(code: s.pathParameters['code']!)),
      page('/logbook/gallery/:category', (s) => GalleryPage(category: s.pathParameters['category']!)),
      page('/logbook/record/new', (s) => AddRecordPage(type: q(s, 'type'))),
      page('/logbook/record/:id', (s) => RecordPage(id: id(s))),
      page('/logbook/mileage', (_) => const MileagePage()),
      page('/logbook/edition/:id', (s) => EditionPage(id: id(s))),

      page('/pulse/events', (s) => EventsPage(category: q(s, 'category'))),
      page('/pulse/event/:id', (s) => EventPage(id: id(s))),
      page('/pulse/reminder/new', (_) => const ReminderFormPage()),
      page('/pulse/reminder/:id', (s) => ReminderPage(id: id(s))),
      page('/pulse/check-in', (_) => const CheckInPage()),
      page('/pulse/preservation', (_) => const PreservationPage()),
      page('/pulse/coverage', (_) => const WalletPage()),
      page('/pulse/coverage/:id', (s) => CoveragePage(id: id(s))),

      page('/access/services/:category', (s) => ServicesPage(category: s.pathParameters['category']!)),
      page('/access/service/:id', (s) => OffersPage(serviceId: id(s), partnerId: q(s, 'partner'), eventId: q(s, 'event'))),
      page('/access/parts', (_) => const PartsPage()),
      page('/access/parts/request', (s) => RequestPartPage(name: q(s, 'name'))),
      page('/access/accessories', (_) => const AccessoriesPage()),
      page('/access/product/:id', (s) => ProductPage(id: id(s))),
      page('/access/partners', (_) => const PartnersPage()),
      page('/access/partner/:id', (s) => PartnerPage(id: id(s))),
      page('/access/roadside', (_) => const RoadsidePage()),
      page('/access/roadside/accident', (_) => const AccidentPage()),
      page('/access/roadside/accident/:section', (s) => AccidentSectionPage(section: s.pathParameters['section']!)),
      page('/access/roadside/request/:type', (s) => RoadsideRequestPage(type: s.pathParameters['type']!)),
      page('/requests', (_) => const RequestsPage()),
      page('/bookings/:id', (s) => BookingPage(id: id(s))),
      page('/roadside/:id', (s) => RoadsideJobPage(id: id(s))),
      page('/product-requests/:id', (s) => ProductRequestPage(id: id(s))),

      page('/profile/details', (_) => const DetailsPage()),
      page('/profile/vehicles', (_) => const VehiclesPage()),
      page('/profile/settings', (_) => const SettingsPage()),
      page('/profile/password', (_) => const ChangePasswordPage()),
      page('/profile/language', (_) => const LanguagePage()),
      page('/profile/appearance', (_) => const AppearancePage()),
      page('/profile/notifications', (_) => const NotificationPrefsPage()),
      page('/profile/privacy', (_) => const PrivacyPage()),
      page('/profile/privacy/:doc', (s) => LegalPage(terms: s.pathParameters['doc'] == 'terms')),
      page('/profile/account', (_) => const ManageAccountPage()),
      page('/support', (_) => const SupportPage()),
      page('/issues/new', (s) => ReportIssuePage(jobKey: q(s, 'job') ?? '')),
      page('/issues/:id', (s) => IssuePage(id: id(s))),
    ],
  );
});
