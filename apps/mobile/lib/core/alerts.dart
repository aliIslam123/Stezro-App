// Firebase now prefers installation ids, off by default on Android. Tokens stay fully supported, and the
// server's `token` field accepts both.
// ignore_for_file: deprecated_member_use
import 'dart:async';
import 'dart:ui';
import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:workmanager/workmanager.dart';
import 'api.dart';

/// Phone alerts. Firebase delivers them at once and Android shows them, even when the app is closed.
/// While the app is open they show as a banner instead. A phone without Google services, or one Firebase
/// cannot reach, still asks the server every quarter of an hour; the server hands each message over once.
final _phone = !kIsWeb && defaultTargetPlatform == TargetPlatform.android;
final _local = FlutterLocalNotificationsPlugin();
const _task = 'sterzo-alerts';
const _linked = 'push_linked';
final _listening = <StreamSubscription<Object?>>[];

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

/// Tells the server which phone to alert, and in which language. Safe to call again at any time.
Future<void> linkPhone(Api api, String locale) async {
  if (!_phone) return;
  try {
    await Firebase.initializeApp();
    final token = await FirebaseMessaging.instance.getToken();
    if (token == null || !api.hasToken) return;
    await (await SharedPreferences.getInstance()).setBool(_linked, true);
    await api.post('/auth/device-token', {'token': token, 'platform': 'android', 'locale': locale});
  } catch (_) {
    // No Google services or no connection. The quarter-hour check still runs.
  }
}

/// Listens to Firebase. [onMessage] gets a message that arrives while the app is open.
Future<void> _listen(void Function(String link) onTap, void Function(Map message) onMessage, void Function() onNewToken) async {
  try {
    await Firebase.initializeApp();
    for (final s in _listening) {
      await s.cancel();
    }
    void opened(RemoteMessage m) => onTap('${m.data['deepLink'] ?? '/notifications'}');
    _listening
      ..clear()
      ..add(FirebaseMessaging.onMessage.listen((m) => onMessage({...m.data, 'priority': int.tryParse('${m.data['priority']}') ?? 3})))
      ..add(FirebaseMessaging.onMessageOpenedApp.listen(opened))
      ..add(FirebaseMessaging.instance.onTokenRefresh.listen((_) => onNewToken()));
    final launch = await FirebaseMessaging.instance.getInitialMessage();
    if (launch != null) opened(launch);
  } catch (_) {}
}

/// Asks for permission once and starts listening. [onTap] opens the page of a tapped alert.
Future<void> startAlerts({
  required void Function(String link) onTap,
  required void Function(Map message) onMessage,
  required void Function() onNewToken,
}) async {
  if (!_phone) return;
  await _listen(onTap, onMessage, onNewToken);
  try {
    await _open(onTap);
    final launch = await _local.getNotificationAppLaunchDetails();
    final link = launch?.notificationResponse?.payload;
    if (launch?.didNotificationLaunchApp == true && link != null) onTap(link);
    final android = _local.resolvePlatformSpecificImplementation<AndroidFlutterLocalNotificationsPlugin>();
    final arabic = (await SharedPreferences.getInstance()).getString('locale') == 'ar';
    // Android shows Firebase messages on this channel, so it must exist before the first one.
    await android?.createNotificationChannel(
      AndroidNotificationChannel('updates', arabic ? 'تحديثات ستيرزو' : 'Sterzo updates', importance: Importance.high),
    );
    await android?.requestNotificationsPermission();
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
  try {
    final prefs = await SharedPreferences.getInstance();
    if (prefs.getBool(_linked) != true) return;
    await Firebase.initializeApp();
    // Without a connection this is tried again the next time the app opens signed out.
    await FirebaseMessaging.instance.deleteToken().timeout(const Duration(seconds: 4));
    await prefs.remove(_linked);
  } catch (_) {}
}
