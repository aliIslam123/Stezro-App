import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:url_launcher/url_launcher.dart';
import '../core/api.dart';
import '../core/brand.dart';
import '../core/state.dart';
import '../core/theme.dart';
import '../core/ui.dart';

Future<void> _outside(BuildContext context, String url) async {
  final opened = await launchUrl(Uri.parse(url), mode: LaunchMode.externalApplication).catchError((_) => false);
  if (!opened && context.mounted) toast(context, context.t('This file could not be opened.', 'تعذر فتح الملف.'));
}

/// Documents and photos open inside the app. Links to other sites go to the browser.
Future<void> openFile(BuildContext context, String? url, {String? title}) async {
  if (url == null) return;
  final full = Api.fileUrl(url);
  if (!url.startsWith('/') || kIsWeb && url.toLowerCase().endsWith('.pdf')) return _outside(context, full);
  await Navigator.of(context, rootNavigator: true).push(MaterialPageRoute<void>(builder: (_) => _FilePage(url: full, title: title)));
}

/// Draws the pages of a document with Android's own reader.
const _pdf = MethodChannel('sterzo/pdf');

class _FilePage extends ConsumerStatefulWidget {
  final String url;
  final String? title;
  const _FilePage({required this.url, this.title});
  @override
  ConsumerState<_FilePage> createState() => _FilePageState();
}

class _FilePageState extends ConsumerState<_FilePage> {
  late Future<List<Uint8List>> _pages = _load();

  Future<List<Uint8List>> _load() async {
    final screen = WidgetsBinding.instance.platformDispatcher.views.first.physicalSize.width;
    final Uint8List bytes;
    try {
      final res = await Dio().get<List<int>>(widget.url, options: Options(responseType: ResponseType.bytes, receiveTimeout: const Duration(seconds: 40)));
      bytes = Uint8List.fromList(res.data!);
    } on DioException catch (e) {
      // Private links expire. Fresh data brings a fresh link the next time the page opens.
      if (e.response != null) ref.invalidate(dataProvider);
      rethrow;
    }
    if (bytes.length < 5 || String.fromCharCodes(bytes.take(5)) != '%PDF-') return [bytes];
    try {
      final width = (screen * 1.5).clamp(900, 2000).round();
      final pages = await _pdf.invokeListMethod<Uint8List>('render', {'bytes': bytes, 'width': width});
      if (pages == null || pages.isEmpty) throw StateError('empty');
      return pages;
    } catch (_) {
      if (mounted) {
        await _outside(context, widget.url);
        if (mounted) Navigator.pop(context);
      }
      return const [];
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(
          backgroundColor: context.c.background,
          surfaceTintColor: Colors.transparent,
          leading: IconButton(tooltip: context.t('Close', 'إغلاق'), icon: const Icon(LucideIcons.x), onPressed: () => Navigator.pop(context)),
          title: Text(widget.title ?? context.t('Document', 'المستند'), style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600)),
          actions: [IconButton(tooltip: context.t('Open outside the app', 'فتح خارج التطبيق'), icon: const Icon(LucideIcons.externalLink, size: 20), onPressed: () => _outside(context, widget.url))],
        ),
        body: FutureBuilder<List<Uint8List>>(
          future: _pages,
          builder: (context, snap) {
            if (snap.hasError) {
              return Center(
                child: Padding(
                  padding: const EdgeInsets.all(gutter),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Text(context.t('This file did not open.', 'الملف لم يُفتح.'), style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600)),
                      const Gap(6),
                      Muted(context.t('Check the connection, or go back and open it again.', 'تأكد من الاتصال، أو ارجع وافتحه مرة أخرى.')),
                      const Gap(18),
                      ActionButton(context.t('Try again', 'حاول مرة أخرى'), onPressed: () async => setState(() => _pages = _load())),
                    ],
                  ),
                ),
              );
            }
            if (!snap.hasData) return const Center(child: SterzoLoader(size: 64));
            return InteractiveViewer(
              maxScale: 5,
              child: ListView(
                children: [
                  for (final page in snap.requireData)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 8),
                      child: Image.memory(page, fit: BoxFit.fitWidth, errorBuilder: (_, __, ___) => Padding(padding: const EdgeInsets.all(40), child: Center(child: Muted(context.t('This file cannot be shown.', 'لا يمكن عرض هذا الملف.'))))),
                    ),
                ],
              ),
            );
          },
        ),
      );
}
