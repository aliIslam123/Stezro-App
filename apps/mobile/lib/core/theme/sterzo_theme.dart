import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';

class SterzoColors {
  static const champagne = Color(0xFFD8B677);
  static const champagneLight = Color(0xFFB9A487);
  static const pulseTeal = Color(0xFF26E3D1);
  static const success = Color(0xFF15803D);
  static const warning = Color(0xFFA16207);
  static const error = Color(0xFFDC2626);

  // Dark
  static const darkSurface = Color(0xFF0A0B0C);
  static const darkSurfaceSecondary = Color(0xFF0F1A1D);
  static const darkSurfaceCard = Color(0xFF171A1D);
  static const darkOutline = Color(0xFF2B3236);
  static const darkOnSurface = Color(0xFFF4F5F2);

  // Light
  static const lightPrimary = Color(0xFF8A6B3F);
  static const lightPulse = Color(0xFF166E67);
  static const lightSurface = Color(0xFFF7F5F0);
  static const lightSurfaceSecondary = Color(0xFFEFECE4);
  static const lightSurfaceCard = Color(0xFFFFFFFF);
  static const lightOutline = Color(0xFFD4CFC4);
  static const lightOnSurface = Color(0xFF141A1C);
}

class SterzoTheme {
  static ThemeData dark(Locale locale) {
    final isAr = locale.languageCode == 'ar';
    final baseText = isAr ? GoogleFonts.ibmPlexSansArabicTextTheme() : GoogleFonts.ralewayTextTheme();
    return ThemeData(
      useMaterial3: true,
      brightness: Brightness.dark,
      scaffoldBackgroundColor: SterzoColors.darkSurface,
      colorScheme: const ColorScheme.dark(
        primary: SterzoColors.champagne,
        onPrimary: SterzoColors.darkSurface,
        secondary: SterzoColors.pulseTeal,
        onSecondary: SterzoColors.darkSurface,
        surface: SterzoColors.darkSurfaceCard,
        onSurface: SterzoColors.darkOnSurface,
        outline: SterzoColors.darkOutline,
        error: SterzoColors.error,
      ),
      textTheme: baseText.apply(
        bodyColor: SterzoColors.darkOnSurface,
        displayColor: SterzoColors.darkOnSurface,
      ),
      cardTheme: CardThemeData(
        color: SterzoColors.darkSurfaceCard,
        elevation: 0,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(18),
          side: const BorderSide(color: SterzoColors.darkOutline, width: 1),
        ),
      ),
      appBarTheme: const AppBarTheme(
        backgroundColor: SterzoColors.darkSurface,
        foregroundColor: SterzoColors.darkOnSurface,
        elevation: 0,
      ),
    );
  }

  static ThemeData light(Locale locale) {
    final isAr = locale.languageCode == 'ar';
    final baseText = isAr ? GoogleFonts.ibmPlexSansArabicTextTheme() : GoogleFonts.ralewayTextTheme();
    return ThemeData(
      useMaterial3: true,
      brightness: Brightness.light,
      scaffoldBackgroundColor: SterzoColors.lightSurface,
      colorScheme: const ColorScheme.light(
        primary: SterzoColors.lightPrimary,
        onPrimary: Colors.white,
        secondary: SterzoColors.lightPulse,
        onSecondary: Colors.white,
        surface: SterzoColors.lightSurfaceCard,
        onSurface: SterzoColors.lightOnSurface,
        outline: SterzoColors.lightOutline,
        error: SterzoColors.error,
      ),
      textTheme: baseText.apply(
        bodyColor: SterzoColors.lightOnSurface,
        displayColor: SterzoColors.lightOnSurface,
      ),
      cardTheme: CardThemeData(
        color: SterzoColors.lightSurfaceCard,
        elevation: 0,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(18),
          side: const BorderSide(color: SterzoColors.lightOutline, width: 1),
        ),
      ),
      appBarTheme: const AppBarTheme(
        backgroundColor: SterzoColors.lightSurface,
        foregroundColor: SterzoColors.lightOnSurface,
        elevation: 0,
      ),
    );
  }
}
