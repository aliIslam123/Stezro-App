import 'dart:ui';
import 'package:flutter/foundation.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:workmanager/workmanager.dart';
import 'api.dart';

/// Phone alerts. While the app is open, new messages show as a banner. While it is closed, Android
/// wakes this every quarter of an hour to ask the server what is new.
final _phone = !kIsWeb && defaultTargetPlatform == TargetPlatform.android;
final _local = FlutterLocalNotificationsPlugin();
const _task = 'sterzo-alerts';

Future<void> _open(void Function(String link)? onTap) => _local.initialize(
      settings: const InitializationSettings(android: AndroidInitializationSettings('ic_notification')),
      onDidReceiveNotificationResponse: (r) {
        if (r.payload != null) onTap?.call(r.payload!);
      },
    );

@pragma('vm:entry-point')
void alertsInBackground() => Workmanager().executeTask((_, __) async {
      WidgetsFlutterBinding.ensureInitialized();
      DartPluginRegistrant.ensureInitialized();
      try {
        final api = Api();
        await api.loadToken();
        if (!api.hasToken) return true;
        final arabic = (await SharedPreferences.getInstance()).getString('locale') == 'ar';
        final items = (await api.post('/notifications/alerts'))['items'] as List;
        await _open(null);
        for (final n in items.cast<Map>()) {
          String pick(String key) {
            final ar = '${n['${key}Ar'] ?? ''}';
            return arabic && ar.isNotEmpty ? ar : '${n[key] ?? ''}';
          }

          await _local.show(
            id: '${n['id']}'.hashCode & 0x7fffffff,
            title: pick('title'),
            body: pick('body'),
            payload: n['deepLink'] as String?,
            notificationDetails: NotificationDetails(
              android: AndroidNotificationDetails(
                'updates',
                arabic ? 'تحديثات ستيرزو' : 'Sterzo updates',
                importance: (n['priority'] as int) <= 2 ? Importance.high : Importance.defaultImportance,
                priority: (n['priority'] as int) <= 2 ? Priority.high : Priority.defaultPriority,
                color: const Color(0xFFEAC492),
                styleInformation: BigTextStyleInformation(pick('body')),
              ),
            ),
          );
        }
      } catch (_) {
        // The next run asks again, and the inbox always has everything.
      }
      return true;
    });

/// Asks for permission once and starts the background check. [onTap] opens the page of a tapped alert.
Future<void> startAlerts(void Function(String link) onTap) async {
  if (!_phone) return;
  try {
    await _open(onTap);
    final launch = await _local.getNotificationAppLaunchDetails();
    final link = launch?.notificationResponse?.payload;
    if (launch?.didNotificationLaunchApp == true && link != null) onTap(link);
    await _local.resolvePlatformSpecificImplementation<AndroidFlutterLocalNotificationsPlugin>()?.requestNotificationsPermission();
    await Workmanager().initialize(alertsInBackground);
    await Workmanager().registerPeriodicTask(
      _task,
      _task,
      frequency: const Duration(minutes: 15),
      existingWorkPolicy: ExistingPeriodicWorkPolicy.keep,
      constraints: Constraints(networkType: NetworkType.connected),
    );
  } catch (_) {
    // Without permission the inbox still works.
  }
}

/// After signing out this phone receives nothing.
Future<void> stopAlerts() async {
  if (!_phone) return;
  try {
    await Workmanager().cancelByUniqueName(_task);
    await _local.cancelAll();
  } catch (_) {}
}
