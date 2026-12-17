import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

/// Approved colour roles from the Sterzo UI design system.
class SterzoColors extends ThemeExtension<SterzoColors> {
  final Color background, surface, navigation, text, textSecondary, textMuted, accent, border;
  final Color pulse, pulseText, pulseSurface, waveLine, wavePeak, waveGlow;
  final Color serviceSurface, serviceAccent, readySurface, readyAccent, roadsideSurface, roadsideAccent;
  final Color error, warning, success;

  const SterzoColors({
    required this.background,
    required this.surface,
    required this.navigation,
    required this.text,
    required this.textSecondary,
    required this.textMuted,
    required this.accent,
    required this.border,
    required this.pulse,
    required this.pulseText,
    required this.pulseSurface,
    required this.waveLine,
    required this.wavePeak,
    required this.waveGlow,
    required this.serviceSurface,
    required this.serviceAccent,
    required this.readySurface,
    required this.readyAccent,
    required this.roadsideSurface,
    required this.roadsideAccent,
    required this.error,
    required this.warning,
    required this.success,
  });

  static const dark = SterzoColors(
    background: Color(0xFF03070A),
    surface: Color(0xFF0F1313),
    navigation: Color(0xFF0C1012),
    text: Color(0xFFF4F5F4),
    textSecondary: Color(0xFFBBBDBF),
    textMuted: Color(0xFF898A8B),
    accent: Color(0xFFEAC492),
    border: Color(0xFF353B3D),
    pulse: Color(0xFF9EF4F1),
    pulseText: Color(0xFF9EF4F1),
    pulseSurface: Color(0xFF01090B),
    waveLine: Color(0xFF47A9A3),
    wavePeak: Color(0xFF9EF4F1),
    waveGlow: Color(0xFF26E3D1),
    serviceSurface: Color(0xFF201F1D),
    serviceAccent: Color(0xFFE5D5B8),
    readySurface: Color(0xFF121D1E),
    readyAccent: Color(0xFFB6DAD1),
    roadsideSurface: Color(0xFF1A1822),
    roadsideAccent: Color(0xFFDCCDE0),
    error: Color(0xFFF7A4A4),
    warning: Color(0xFFF1CE91),
    success: Color(0xFF9EF4F1),
  );

  static const light = SterzoColors(
    background: Color(0xFFF3EFE7),
    surface: Color(0xFFFCF9F3),
    navigation: Color(0xFFF4F0E8),
    text: Color(0xFF181A1A),
    textSecondary: Color(0xFF45494A),
    textMuted: Color(0xFF626667),
    accent: Color(0xFF765028),
    border: Color(0xFFC4BEB4),
    pulse: Color(0xFF087B77),
    pulseText: Color(0xFF087571),
    pulseSurface: Color(0xFFF2F5F3),
    waveLine: Color(0xFF087B77),
    wavePeak: Color(0xFF0B8580),
    waveGlow: Color(0xFF26B2A8),
    serviceSurface: Color(0xFFF3E9D8),
    serviceAccent: Color(0xFF69451F),
    readySurface: Color(0xFFE2EBE3),
    readyAccent: Color(0xFF285A4E),
    roadsideSurface: Color(0xFFEEE4ED),
    roadsideAccent: Color(0xFF644361),
    error: Color(0xFF9B3030),
    warning: Color(0xFF795014),
    success: Color(0xFF087571),
  );

  @override
  SterzoColors copyWith() => this;

  @override
  SterzoColors lerp(SterzoColors? other, double t) => t < .5 ? this : (other ?? this);
}

extension SterzoContext on BuildContext {
  SterzoColors get c => Theme.of(this).extension<SterzoColors>()!;
  bool get isDark => Theme.of(this).brightness == Brightness.dark;
  bool get isAr => Localizations.localeOf(this).languageCode == 'ar';

  /// Both languages live next to each other, so neither can be forgotten.
  String t(String en, String ar) => isAr ? ar : en;

  /// Picks the localized value of a server field, falling back to the other language.
  String pick(dynamic en, dynamic ar) {
    final first = isAr ? ar : en;
    final text = (first is String && first.isNotEmpty) ? first : (en ?? ar ?? '');
    return text.toString();
  }

  bool get reduceMotion => MediaQuery.disableAnimationsOf(this);
}

const radius = 12.0;
const gutter = 20.0;

ThemeData sterzoTheme(Brightness brightness, {required bool arabic}) {
  final dark = brightness == Brightness.dark;
  final c = dark ? SterzoColors.dark : SterzoColors.light;
  final onAccent = dark ? const Color(0xFF1A1206) : const Color(0xFFFCF9F3);
  final scheme = ColorScheme.fromSeed(seedColor: c.accent, brightness: brightness).copyWith(
    primary: c.accent,
    onPrimary: onAccent,
    secondary: c.accent,
    surface: c.surface,
    onSurface: c.text,
    error: c.error,
    outline: c.border,
  );
  final border = OutlineInputBorder(borderRadius: BorderRadius.circular(10), borderSide: BorderSide(color: c.border));
  final buttonShape = RoundedRectangleBorder(borderRadius: BorderRadius.circular(10));
  final family = arabic ? 'IBMPlexSansArabic' : 'Manrope';
  final label = TextStyle(fontFamily: family, fontSize: 15, fontWeight: FontWeight.w600);

  final base = ThemeData(
    useMaterial3: true,
    brightness: brightness,
    colorScheme: scheme,
    scaffoldBackgroundColor: c.background,
    fontFamily: family,
    fontFamilyFallback: const ['Manrope', 'IBMPlexSansArabic'],
    extensions: [c],
    splashFactory: InkSparkle.splashFactory,
  );

  return base.copyWith(
    textTheme: base.textTheme.apply(bodyColor: c.text, displayColor: c.text),
    dividerTheme: DividerThemeData(color: c.border, thickness: .6, space: .6),
    appBarTheme: AppBarTheme(
      backgroundColor: Colors.transparent,
      elevation: 0,
      scrolledUnderElevation: 0,
      systemOverlayStyle: dark ? SystemUiOverlayStyle.light : SystemUiOverlayStyle.dark,
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: c.surface,
      hintStyle: TextStyle(color: c.textMuted, fontSize: 15, fontWeight: FontWeight.w400),
      contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 14),
      border: border,
      enabledBorder: border,
      focusedBorder: border.copyWith(borderSide: BorderSide(color: c.accent, width: 1.6)),
      errorBorder: border.copyWith(borderSide: BorderSide(color: c.error)),
      focusedErrorBorder: border.copyWith(borderSide: BorderSide(color: c.error, width: 1.6)),
      errorMaxLines: 3,
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        backgroundColor: c.accent,
        foregroundColor: onAccent,
        disabledBackgroundColor: c.border,
        disabledForegroundColor: c.textMuted,
        minimumSize: const Size(48, 52),
        shape: buttonShape,
        textStyle: label,
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        foregroundColor: c.accent,
        side: BorderSide(color: c.accent),
        minimumSize: const Size(48, 52),
        shape: buttonShape,
        textStyle: label,
      ),
    ),
    textButtonTheme: TextButtonThemeData(
      style: TextButton.styleFrom(foregroundColor: c.accent, minimumSize: const Size(48, 48), textStyle: label.copyWith(fontSize: 14)),
    ),
    switchTheme: SwitchThemeData(
      thumbColor: WidgetStateProperty.resolveWith((s) => s.contains(WidgetState.selected) ? onAccent : c.textMuted),
      trackColor: WidgetStateProperty.resolveWith((s) => s.contains(WidgetState.selected) ? c.accent : c.surface),
      trackOutlineColor: WidgetStateProperty.resolveWith((s) => s.contains(WidgetState.selected) ? c.accent : c.border),
    ),
    progressIndicatorTheme: ProgressIndicatorThemeData(color: c.accent),
    bottomSheetTheme: BottomSheetThemeData(
      backgroundColor: c.surface,
      showDragHandle: true,
      dragHandleColor: c.border,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(20))),
    ),
    dialogTheme: DialogThemeData(backgroundColor: c.surface, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16))),
    snackBarTheme: SnackBarThemeData(
      behavior: SnackBarBehavior.floating,
      backgroundColor: dark ? const Color(0xFF1C2223) : const Color(0xFF181A1A),
      contentTextStyle: TextStyle(fontFamily: family, color: const Color(0xFFF4F5F4), fontSize: 14),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
    ),
  );
}
