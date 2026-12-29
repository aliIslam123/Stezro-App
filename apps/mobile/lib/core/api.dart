import 'dart:math';
import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

typedef Json = Map<String, dynamic>;

/// A failure the owner can read, in both languages.
class ApiException implements Exception {
  final String code, message, messageAr;
  const ApiException(this.code, this.message, this.messageAr);

  static const offline = ApiException(
    'OFFLINE',
    'No connection to Sterzo. Check your internet and try again.',
    'تعذر الاتصال بستيرزو. تأكد من الإنترنت وحاول مرة أخرى.',
  );

  factory ApiException.from(Object error) {
    if (error is ApiException) return error;
    if (error is DioException) {
      final data = error.response?.data;
      if (data is Map) {
        final message = '${data['message'] ?? 'Something went wrong. Try again.'}';
        return ApiException('${data['error']}', message, '${data['messageAr'] ?? 'حدث خطأ. حاول مرة أخرى.'}');
      }
      if (error.response == null) return offline;
    }
    return const ApiException('UNKNOWN', 'Something went wrong. Try again.', 'حدث خطأ. حاول مرة أخرى.');
  }
}

class Api {
  static const _storage = FlutterSecureStorage();
  static const _tokenKey = 'sterzo_customer_jwt';

  static String get baseUrl {
    const fromBuild = String.fromEnvironment('API_URL');
    if (fromBuild.isNotEmpty) return fromBuild;
    if (!kIsWeb && defaultTargetPlatform == TargetPlatform.android) return 'http://10.0.2.2:4000/api/v1';
    return 'http://localhost:4000/api/v1';
  }

  /// Files come back as "/api/v1/files/...", relative to the server.
  static String fileUrl(String path) => path.startsWith('http') ? path : Uri.parse(baseUrl).resolve(path).toString();

  /// Sent with requests that must not be created twice when a tap or the network repeats.
  static String newKey() {
    final random = Random.secure();
    return List.generate(16, (_) => random.nextInt(256).toRadixString(16).padLeft(2, '0')).join();
  }

  final Dio _dio;
  String? _token;

  /// Called when the server says this session is over.
  void Function()? onSessionEnded;

  Api({Dio? dio})
      : _dio = dio ??
            Dio(BaseOptions(baseUrl: baseUrl, connectTimeout: const Duration(seconds: 12), receiveTimeout: const Duration(seconds: 25)));

  bool get hasToken => _token != null;

  Future<void> loadToken() async {
    try {
      _token = await _storage.read(key: _tokenKey);
    } catch (_) {
      _token = null;
    }
  }

  Future<void> setToken(String? token) async {
    _token = token;
    try {
      token == null ? await _storage.delete(key: _tokenKey) : await _storage.write(key: _tokenKey, value: token);
    } catch (_) {
      // The session still works until the app closes.
    }
  }

  Future<Json> _send(String method, String path, {Object? data, Duration? timeout}) async {
    final sentToken = _token;
    try {
      final res = await _dio.request<dynamic>(
        path,
        data: data,
        options: Options(method: method, sendTimeout: timeout, receiveTimeout: timeout, headers: {if (sentToken != null) 'Authorization': 'Bearer $sentToken'}),
      );
      return Json.from(res.data as Map);
    } catch (e) {
      final status = e is DioException ? e.response?.statusCode : null;
      if (status == 401 && sentToken != null && sentToken == _token) {
        await setToken(null);
        onSessionEnded?.call();
      }
      throw ApiException.from(e);
    }
  }

  Future<Json> get(String path) => _send('GET', path);
  Future<Json> post(String path, [Json? body]) => _send('POST', path, data: body ?? const {});
  Future<Json> put(String path, Json body) => _send('PUT', path, data: body);
  Future<Json> patch(String path, Json body) => _send('PATCH', path, data: body);

  /// Uploads a private file and returns the path to attach to a record.
  Future<String> upload(List<int> bytes, String name) async {
    final ext = name.split('.').last.toLowerCase();
    final type = switch (ext) { 'pdf' => 'application/pdf', 'png' => 'image/png', 'webp' => 'image/webp', _ => 'image/jpeg' };
    final form = FormData.fromMap({
      'file': MultipartFile.fromBytes(bytes, filename: name, contentType: DioMediaType.parse(type)),
    });
    final res = await _send('POST', '/files/upload', data: form, timeout: const Duration(seconds: 90));
    return res['filePath'] as String;
  }
}
