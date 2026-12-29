import 'package:flutter/widgets.dart';
import 'package:url_launcher/url_launcher.dart';
import 'theme.dart';
import 'ui.dart';

Future<void> _open(BuildContext context, Uri uri) async {
  final opened = await launchUrl(uri, mode: LaunchMode.externalApplication).catchError((_) => false);
  if (!opened && context.mounted) toast(context, context.t('No app on this device can open this.', 'لا يوجد تطبيق على الجهاز لفتح هذا.'));
}

Future<void> callNumber(BuildContext context, String number) => _open(context, Uri(scheme: 'tel', path: number.replaceAll(' ', '')));

Future<void> sendEmail(BuildContext context, String address) => _open(context, Uri(scheme: 'mailto', path: address));

Future<void> openWhatsApp(BuildContext context, String number) => _open(context, Uri.https('wa.me', '/${number.replaceAll(RegExp(r'\D'), '')}'));

Future<void> openDirections(BuildContext context, num lat, num lng) => _open(context, Uri.https('www.google.com', '/maps/dir/', {'api': '1', 'destination': '$lat,$lng'}));

/// A filled-in calendar entry the owner saves themself. No calendar permission is needed.
Future<void> addToCalendar(BuildContext context, {required String title, required DateTime from, required DateTime to, required String place}) {
  String stamp(DateTime d) => '${d.toUtc().toIso8601String().substring(0, 19).replaceAll(RegExp('[-:]'), '')}Z';
  return _open(context, Uri.https('calendar.google.com', '/calendar/render', {'action': 'TEMPLATE', 'text': title, 'dates': '${stamp(from)}/${stamp(to)}', 'location': place}));
}

Future<void> openMap(BuildContext context, num lat, num lng) => _open(context, Uri.https('www.google.com', '/maps/search/', {'api': '1', 'query': '$lat,$lng'}));
