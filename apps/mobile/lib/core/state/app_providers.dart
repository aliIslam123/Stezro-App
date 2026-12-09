import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../network/api_client.dart';

final apiClientProvider = Provider<ApiClient>((ref) => ApiClient());

final themeModeProvider = StateProvider<ThemeMode>((ref) => ThemeMode.dark);
final localeProvider = StateProvider<Locale>((ref) => const Locale('en'));

final authTokenProvider = StateProvider<String?>((ref) => null);
final selectedVehicleIndexProvider = StateProvider<int>((ref) => 0);

final garageDataProvider = FutureProvider<Map<String, dynamic>>((ref) async {
  final client = ref.watch(apiClientProvider);
  final res = await client.dio.get('/garage');
  return Map<String, dynamic>.from(res.data);
});

final notificationsProvider = FutureProvider<Map<String, dynamic>>((ref) async {
  final client = ref.watch(apiClientProvider);
  final res = await client.dio.get('/notifications');
  return Map<String, dynamic>.from(res.data);
});
