import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'core/router.dart';
import 'core/state.dart';
import 'core/theme.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  final prefs = await SharedPreferences.getInstance();
  runApp(ProviderScope(overrides: [prefsProvider.overrideWithValue(prefs)], child: const SterzoApp()));
}

class SterzoApp extends ConsumerWidget {
  const SterzoApp({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final locale = ref.watch(localeProvider);
    final arabic = locale.languageCode == 'ar';
    return MaterialApp.router(
      title: 'Sterzo Automobili',
      debugShowCheckedModeBanner: false,
      theme: sterzoTheme(Brightness.light, arabic: arabic),
      darkTheme: sterzoTheme(Brightness.dark, arabic: arabic),
      themeMode: ref.watch(themeModeProvider),
      locale: locale,
      supportedLocales: const [Locale('en'), Locale('ar')],
      localizationsDelegates: GlobalMaterialLocalizations.delegates,
      routerConfig: ref.watch(routerProvider),
      builder: (context, child) {
        // Phone layout, centred on tablets and in a browser.
        final size = MediaQuery.sizeOf(context);
        if (size.width <= 600) return child!;
        return ColoredBox(
          color: context.c.background,
          child: Center(
            child: SizedBox(
              width: 480,
              child: MediaQuery(data: MediaQuery.of(context).copyWith(size: Size(480, size.height)), child: child!),
            ),
          ),
        );
      },
    );
  }
}
