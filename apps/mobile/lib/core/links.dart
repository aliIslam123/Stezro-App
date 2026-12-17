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

Future<void> openMap(BuildContext context, num lat, num lng) => _open(context, Uri.https('www.google.com', '/maps/search/', {'api': '1', 'query': '$lat,$lng'}));
