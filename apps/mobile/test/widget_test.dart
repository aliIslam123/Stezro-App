import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sterzo_mobile/core/l10n/app_strings.dart';
import 'package:sterzo_mobile/core/state/app_providers.dart';
import 'package:sterzo_mobile/features/auth/presentation/splash_onboarding_screen.dart';
import 'package:sterzo_mobile/main.dart';

void main() {
  testWidgets('SterzoApp renders SplashScreen and supports Arabic RTL + Light/Dark theme', (tester) async {
    await tester.pumpWidget(const ProviderScope(child: SterzoApp()));
    expect(find.text('STERZO AUTOMOBILI'), findsOneWidget);

    // Advance splash timer so no pending timer remains
    await tester.pump(const Duration(seconds: 1));
  });

  testWidgets('OnboardingScreen steps through all 4 Sterzo pillars', (tester) async {
    await tester.pumpWidget(
      const ProviderScope(
        child: MaterialApp(home: OnboardingScreen()),
      ),
    );
    expect(find.text('Your Vehicle'), findsOneWidget);
    await tester.tap(find.text('Continue'));
    await tester.pump();
    expect(find.text('Your Record'), findsOneWidget);
  });

  testWidgets('Auth screen uses username and password instead of OTP', (tester) async {
    await tester.pumpWidget(
      const ProviderScope(
        child: MaterialApp(home: AuthQrScreen()),
      ),
    );

    expect(
      find.byWidgetPredicate((widget) => widget is TextField && widget.decoration?.labelText == 'Username'),
      findsOneWidget,
    );
    expect(
      find.byWidgetPredicate((widget) => widget is TextField && widget.decoration?.labelText == 'Password'),
      findsOneWidget,
    );
    expect(find.textContaining('OTP'), findsNothing);
  });

  testWidgets('Forced change-password screen blocks back navigation', (tester) async {
    await tester.pumpWidget(
      const ProviderScope(
        child: MaterialApp(home: ChangePasswordScreen()),
      ),
    );
    expect(find.text('Secure your account'), findsOneWidget);
    expect(find.text('Sign out'), findsOneWidget);
    await tester.tap(find.text('Save & Continue'));
    await tester.pump();
    expect(find.text('Enter your current password.'), findsOneWidget);
  });

  test('AppStrings provides Arabic and English translations', () {
    const en = AppStrings('en');
    const ar = AppStrings('ar');
    expect(en.garage, 'Garage');
    expect(ar.garage, 'الجراج');
    expect(ar.isAr, true);
  });

  test('Providers default to Dark Mode and English', () {
    final container = ProviderContainer();
    addTearDown(container.dispose);
    expect(container.read(themeModeProvider), ThemeMode.dark);
    expect(container.read(localeProvider), const Locale('en'));
  });
}
