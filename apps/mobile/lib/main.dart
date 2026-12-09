import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'core/router/app_router.dart';
import 'core/state/app_providers.dart';
import 'core/theme/sterzo_theme.dart';

void main() {
  runApp(const ProviderScope(child: SterzoApp()));
}

class SterzoApp extends ConsumerWidget {
  const SterzoApp({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final themeMode = ref.watch(themeModeProvider);
    final locale = ref.watch(localeProvider);
    final router = ref.watch(appRouterProvider);

    return MaterialApp.router(
      title: 'STERZO AUTOMOBILI',
      debugShowCheckedModeBanner: false,
      theme: SterzoTheme.light(locale),
      darkTheme: SterzoTheme.dark(locale),
      themeMode: themeMode,
      locale: locale,
      supportedLocales: const [Locale('en'), Locale('ar')],
      localizationsDelegates: const [
        GlobalMaterialLocalizations.delegate,
        GlobalWidgetsLocalizations.delegate,
        GlobalCupertinoLocalizations.delegate,
      ],
      routerConfig: router,
    );
  }
}
