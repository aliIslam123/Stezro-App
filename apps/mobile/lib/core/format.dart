import 'package:flutter/widgets.dart';
import 'package:intl/intl.dart' as intl;
import 'theme.dart';

/// Western digits in both languages: they match plates, invoices and the odometer.
extension Format on BuildContext {
  String _date(String pattern, DateTime d) {
    final text = intl.DateFormat(pattern, isAr ? 'ar_EG' : 'en').format(d);
    const arabic = '٠١٢٣٤٥٦٧٨٩';
    return text.split('').map((ch) => arabic.contains(ch) ? '${arabic.indexOf(ch)}' : ch).join();
  }

  String date(dynamic value) {
    final d = parseDate(value);
    return d == null ? t('Not recorded', 'غير مسجل') : _date('d MMM yyyy', d);
  }

  String dayMonth(DateTime d) => _date('d MMM', d);
  String weekday(DateTime d) => _date(isAr ? 'EEEE' : 'EEE', d);
  String month(DateTime d) => _date('MMM', d);

  String dateTime(dynamic value) {
    final d = parseDate(value);
    return d == null ? '' : '${_date('d MMM', d)} · ${ltr(_date('HH:mm', d))}';
  }

  String km(num value) => '${number(value)} ${t('km', 'كم')}';
  String egp(num value) => t('EGP ${number(value)}', '${number(value)} جنيه');

  String days(int n) {
    if (!isAr) return n == 1 ? '1 day' : '$n days';
    if (n == 1) return 'يوم واحد';
    if (n == 2) return 'يومين';
    return n <= 10 ? '$n أيام' : '$n يوم';
  }
}

String number(num value) => intl.NumberFormat.decimalPattern('en').format(value is double && value == value.roundToDouble() ? value.round() : value);

DateTime? parseDate(dynamic value) => value is DateTime ? value : DateTime.tryParse('${value ?? ''}')?.toLocal();

String isoDay(DateTime d) => '${d.year}-${'${d.month}'.padLeft(2, '0')}-${'${d.day}'.padLeft(2, '0')}';

/// Keeps IDs, times, plates and phone numbers in order inside Arabic text.
String ltr(String text) => '\u2066$text\u2069';

/// Keeps a name or value in its own reading order, whatever surrounds it.
String isolate(String text) => '\u2068$text\u2069';

/// Accepts Arabic and Persian digits and separators typed by the owner.
int? parseWhole(String input) {
  final buffer = StringBuffer();
  for (final r in input.runes) {
    if (r >= 0x30 && r <= 0x39) {
      buffer.writeCharCode(r);
    } else if (r >= 0x660 && r <= 0x669) {
      buffer.write(r - 0x660);
    } else if (r >= 0x6F0 && r <= 0x6F9) {
      buffer.write(r - 0x6F0);
    } else if (!' ,.٬،'.contains(String.fromCharCode(r))) {
      return null;
    }
  }
  return int.tryParse(buffer.toString());
}
