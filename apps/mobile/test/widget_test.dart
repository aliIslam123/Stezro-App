import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sterzo_mobile/core/api.dart';
import 'package:sterzo_mobile/core/format.dart';
import 'package:sterzo_mobile/core/router.dart';
import 'package:sterzo_mobile/core/state.dart';
import 'package:sterzo_mobile/features/notifications.dart';
import 'package:sterzo_mobile/main.dart';

/// Answers like the server, from memory.
class FakeApi extends Api {
  final Map<String, Json> data;
  final List<(String, Json)> sent = [];
  bool signedIn;
  FakeApi(this.data, {this.signedIn = false});

  @override
  bool get hasToken => signedIn;
  @override
  Future<void> loadToken() async {}
  @override
  Future<void> setToken(String? token) async => signedIn = token != null;
  @override
  Future<Json> get(String path) async => data[path] ?? (throw const ApiException('NOT_FOUND', 'Not found', 'غير موجود'));
  @override
  Future<Json> patch(String path, Json body) async {
    sent.add((path, body));
    return body;
  }

  @override
  Future<Json> post(String path, [Json? body]) async {
    sent.add((path, body ?? const {}));
    if (path == '/auth/login') {
      if (body!['password'] != 'right') throw const ApiException('INVALID_CREDENTIALS', 'Wrong username or password', 'بيانات الدخول غير صحيحة');
      return {'token': 't'};
    }
    return {};
  }
}

Json owner({bool mustChange = false}) => {
      'accountType': 'CUSTOMER',
      'name': 'Test Owner',
      'username': 'owner',
      'mustChangePassword': mustChange,
      'vehicleCount': 0,
      'privilegesEnabled': false,
      'notificationPrefs': <String, dynamic>{},
    };

Map<String, Json> server({bool mustChange = false}) => {
      '/auth/me': owner(mustChange: mustChange),
      '/garage': {'vehicles': <Map>[]},
      '/notifications': {'items': <Map>[], 'unreadCount': 0},
    };

Future<ProviderContainer> open(WidgetTester tester, FakeApi api, {Locale? locale}) async {
  tester.view.physicalSize = const Size(390 * 2, 844 * 2);
  tester.view.devicePixelRatio = 2;
  addTearDown(tester.view.reset);
  final container = ProviderContainer(overrides: [apiProvider.overrideWithValue(api)]);
  if (locale != null) container.read(localeProvider.notifier).set(locale);
  await tester.pumpWidget(UncontrolledProviderScope(container: container, child: const SterzoApp()));
  // The signature is written before the first screen.
  await settle(tester);
  await settle(tester);
  return container;
}

/// Closes the app, with the timers that keep visited screens in memory.
Future<void> close(WidgetTester tester, ProviderContainer container) async {
  await tester.pumpWidget(const SizedBox());
  container.dispose();
}

/// Skeletons pulse forever, so wait a fixed time instead of for stillness.
Future<void> settle(WidgetTester tester) async {
  for (var i = 0; i < 12; i++) {
    await tester.pump(const Duration(milliseconds: 100));
  }
}

Future<void> signIn(WidgetTester tester, String password) async {
  await tester.enterText(find.byType(TextField).at(0), 'owner');
  await tester.enterText(find.byType(TextField).at(1), password);
  await tester.tap(find.widgetWithText(FilledButton, 'Sign in'));
  await settle(tester);
}

void main() {
  testWidgets('starts dark and in English, with a username and password only', (tester) async {
    final c = await open(tester, FakeApi(server()));
    expect(find.text('Welcome to Sterzo.'), findsOneWidget);
    expect(find.byType(TextField), findsNWidgets(2));
    expect(find.textContaining('OTP'), findsNothing);
    expect(find.text('Garage'), findsNothing, reason: 'tabs stay hidden before sign-in');
    expect(c.read(themeModeProvider), ThemeMode.dark);
    await close(tester, c);
  });

  testWidgets('a wrong password keeps the owner on the sign-in screen', (tester) async {
    final c = await open(tester, FakeApi(server()));
    await signIn(tester, 'wrong');
    expect(find.text('Wrong username or password'), findsOneWidget);
    expect(find.text('Welcome to Sterzo.'), findsOneWidget);
    await tester.pump(const Duration(seconds: 6));
    await close(tester, c);
  });

  testWidgets('signing in opens the five tabs', (tester) async {
    final c = await open(tester, FakeApi(server()));
    await signIn(tester, 'right');
    for (final tab in ['Garage', 'Logbook', 'Pulse', 'Access', 'Profile']) {
      expect(find.text(tab), findsWidgets);
    }
    await tester.tap(find.text('Profile').last);
    await settle(tester);
    expect(find.text('Test Owner'), findsOneWidget);
    expect(find.text('Owner Privileges'), findsNothing, reason: 'the points programme is switched off on this server');
    await close(tester, c);
  });

  testWidgets('a temporary password must be changed before anything else', (tester) async {
    final c = await open(tester, FakeApi(server(mustChange: true)));
    await signIn(tester, 'right');
    expect(find.text('Garage'), findsNothing);
    expect(find.byType(TextField), findsAtLeastNWidgets(2));
    await close(tester, c);
  });

  testWidgets('Arabic is right to left', (tester) async {
    final c = await open(tester, FakeApi(server()), locale: const Locale('ar'));
    final heading = find.text('أهلًا بك في ستيرزو.');
    expect(heading, findsOneWidget);
    expect(Directionality.of(tester.element(heading)), TextDirection.rtl);
    await close(tester, c);
  });

  testWidgets('logging out asks first', (tester) async {
    final api = FakeApi(server(), signedIn: true);
    final c = await open(tester, api);
    await tester.tap(find.text('Profile').last);
    await settle(tester);
    await tester.drag(find.text('Support'), const Offset(0, -600));
    await settle(tester);
    await tester.tap(find.text('Log out'));
    await settle(tester);
    await tester.tap(find.text('Stay signed in'));
    await settle(tester);
    expect(api.signedIn, isTrue);
    await close(tester, c);
  });

  testWidgets('the garage greets the owner by name and shows no points', (tester) async {
    final car = {'id': 'v1', 'sterzoId': 'STZ-0001', 'make': 'BMW', 'model': '540i', 'year': 2024, 'mileage': 21000, 'status': {'code': 'OK', 'count': 0}, 'photos': <Map>[], 'film': null, 'nextEvent': null, 'firstChapter': null};
    final c = await open(tester, FakeApi({...server(), '/garage': {'vehicles': [car]}}, signedIn: true));
    expect(find.textContaining('Test Owner'), findsOneWidget);
    expect(find.textContaining('STZ-0001'), findsNothing);
    expect(find.textContaining('points'), findsNothing);
    await close(tester, c);
  });

  testWidgets('extra work shows the full price and waits for a clear answer', (tester) async {
    final api = FakeApi({
      ...server(),
      '/bookings/b1': {
        'id': 'b1', 'reference': 'BK-1', 'status': 'IN_PROGRESS', 'priceEgp': 4500, 'preferredDate': '2026-12-01', 'preferredTime': '10:00',
        'service': {'name': 'Brakes', 'nameAr': 'فرامل', 'routeKey': 'BRAKES'},
        'partner': {'id': 'p1', 'businessName': 'Garage A'},
        'branch': {'id': 'br', 'name': 'Main', 'nameAr': 'الرئيسي', 'city': 'Cairo'},
        'vehicle': {'make': 'BMW', 'model': '540i', 'year': 2024},
        'workQuotes': [
          {'id': 'q1', 'status': 'PENDING', 'reason': 'Discs are worn', 'originalEgp': 4500, 'additionalEgp': 3200, 'totalEgp': 7700, 'expiresAt': '2026-12-03T10:00:00Z'},
        ],
      },
    }, signedIn: true);
    final c = await open(tester, api);
    c.read(routerProvider).push('/bookings/b1');
    await settle(tester);
    expect(find.textContaining('7,700'), findsOneWidget);
    expect(api.sent.where((s) => s.$1.contains('respond')), isEmpty);
    await tester.ensureVisible(find.text('Approve'));
    await settle(tester);
    await tester.tap(find.text('Approve'));
    await settle(tester);
    final (path, body) = api.sent.lastWhere((s) => s.$1.contains('respond'));
    expect(path, '/bookings/b1/work-quotes/q1/respond');
    expect(body, {'approve': true});
    await close(tester, c);
  });

  test('numbers typed in Arabic are understood', () {
    expect(parseWhole('١٨٬٥٠٠'), 18500);
    expect(parseWhole('18,500'), 18500);
    expect(parseWhole('abc'), isNull);
    expect(isoDay(DateTime(2026, 3, 7)), '2026-03-07');
  });

  test('a notification never leads outside the app', () {
    expect(safeLink('/bookings/abc'), '/bookings/abc');
    expect(safeLink('/issues/abc'), '/issues/abc');
    expect(safeLink('/privileges'), '/garage');
    expect(safeLink('/something-new'), '/garage');
    expect(safeLink('https://example.com'), isNull);
    expect(safeLink(null), isNull);
  });
}
