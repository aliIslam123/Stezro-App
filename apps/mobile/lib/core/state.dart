import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'alerts.dart';
import 'api.dart';
import 'brand.dart';

final apiProvider = Provider<Api>((ref) => Api());

/// Any server screen, keyed by its path. Invalidate it after a change to refetch.
final dataProvider = FutureProvider.autoDispose.family<Json, String>((ref, path) {
  // Keep a screen's data for a while, so going back does not flash a loader.
  final link = ref.keepAlive();
  Timer? timer;
  ref.onCancel(() {
    timer?.cancel();
    timer = Timer(const Duration(minutes: 5), link.close);
  });
  ref.onResume(() => timer?.cancel());
  ref.onDispose(() => timer?.cancel());
  return ref.watch(apiProvider).get(path);
});

// ---------- Session ----------

enum SessionStatus { starting, signedOut, expired, mustChangePassword, active, unreachable }

class Session {
  final SessionStatus status;
  final Json user;
  const Session(this.status, [this.user = const {}]);
}

class SessionNotifier extends StateNotifier<Session> {
  final Ref _ref;
  bool _opened = false;
  Api get _api => _ref.read(apiProvider);

  SessionNotifier(this._ref) : super(const Session(SessionStatus.starting)) {
    _api.onSessionEnded = () {
      if (state.status == SessionStatus.signedOut) return;
      _clear();
      stopAlerts();
      state = const Session(SessionStatus.expired);
    };
    restore();
  }

  Future<void> restore() async {
    final opening = _opened || WidgetsBinding.instance.platformDispatcher.accessibilityFeatures.disableAnimations ? null : Future<void>.delayed(SignatureMark.duration);
    _opened = true;
    state = const Session(SessionStatus.starting);
    await _api.loadToken();
    if (!_api.hasToken) {
      unawaited(stopAlerts());
      await opening;
      state = const Session(SessionStatus.signedOut);
      return;
    }
    try {
      // The Garage loads behind the signature, so the first screen opens with its content.
      final garage = _ref.read(dataProvider('/garage').future).then((_) {}, onError: (_) {});
      await refreshUser(before: () => Future.wait([if (opening != null) opening, garage.timeout(const Duration(seconds: 3), onTimeout: () {})]));
    } catch (_) {
      if (_api.hasToken) state = const Session(SessionStatus.unreachable);
    }
  }

  Future<void> refreshUser({Future<void> Function()? before}) async {
    final me = await _api.get('/auth/me');
    await before?.call();
    if (!mounted) return;
    if (me['accountType'] != 'CUSTOMER') {
      await _api.setToken(null);
      state = const Session(SessionStatus.signedOut);
      return;
    }
    if (!mounted) return;
    state = Session(me['mustChangePassword'] == true ? SessionStatus.mustChangePassword : SessionStatus.active, me);
  }

  Future<void> signIn(String username, String password) async {
    final res = await _api.post('/auth/login', {'username': username, 'password': password, 'portal': 'CUSTOMER'});
    await _api.setToken(res['token'] as String);
    _clear();
    await refreshUser();
  }

  Future<void> changePassword(String current, String next) async {
    final res = await _api.post('/auth/change-password', {'currentPassword': current, 'newPassword': next});
    await _api.setToken(res['token'] as String);
    // The old session, and the alerts that belonged to it, just ended.
    unawaited(linkPhone(_api, _ref.read(localeProvider).languageCode));
    await refreshUser();
  }

  Future<void> update(Json fields) async {
    final res = await _api.patch('/auth/me', fields);
    state = Session(state.status, {...state.user, ...res});
  }

  Future<void> signOut() async {
    await stopAlerts();
    await _api.setToken(null);
    _clear();
    state = const Session(SessionStatus.signedOut);
  }

  /// Nothing private may stay in memory for the next account.
  void _clear() {
    _ref.invalidate(dataProvider);
    _ref.invalidate(selectedVehicleProvider);
  }
}

final sessionProvider = StateNotifierProvider<SessionNotifier, Session>((ref) => SessionNotifier(ref));

// ---------- Preferences ----------

final prefsProvider = Provider<SharedPreferences?>((ref) => null);

class Saved<T> extends StateNotifier<T> {
  final SharedPreferences? _prefs;
  final String _key;
  final String Function(T) _encode;
  Saved(this._prefs, this._key, super.value, this._encode);

  void set(T value) {
    state = value;
    _prefs?.setString(_key, _encode(value));
  }
}

final themeModeProvider = StateNotifierProvider<Saved<ThemeMode>, ThemeMode>((ref) {
  final prefs = ref.watch(prefsProvider);
  return Saved(prefs, 'theme', ThemeMode.values.asNameMap()[prefs?.getString('theme')] ?? ThemeMode.dark, (m) => m.name);
});

final localeProvider = StateNotifierProvider<Saved<Locale>, Locale>((ref) {
  final prefs = ref.watch(prefsProvider);
  return Saved(prefs, 'locale', Locale(prefs?.getString('locale') ?? 'en'), (l) => l.languageCode);
});

// ---------- Vehicle ----------

final selectedVehicleProvider = StateProvider<String?>((ref) => null);

/// The vehicle every tab is about.
final vehicleProvider = Provider.autoDispose<Json?>((ref) {
  final garage = ref.watch(dataProvider('/garage')).valueOrNull;
  final vehicles = (garage?['vehicles'] as List?)?.cast<Map>() ?? const [];
  if (vehicles.isEmpty) return null;
  final id = ref.watch(selectedVehicleProvider);
  return Json.from(vehicles.firstWhere((v) => v['id'] == id, orElse: () => vehicles.first));
});
