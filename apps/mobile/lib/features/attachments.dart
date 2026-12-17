import 'package:file_picker/file_picker.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import '../core/api.dart';
import '../core/theme.dart';
import '../core/ui.dart';

class _Attached {
  final String name;
  final Uint8List bytes;
  String? uploadedPath;
  _Attached(this.name, this.bytes);
  bool get isPdf => name.toLowerCase().endsWith('.pdf');
}

/// Files chosen for a form. They upload when the form is sent, and only once each,
/// so a failed request can be repeated without sending them again.
class Attachments extends ChangeNotifier {
  final int max;
  final bool allowPdf;
  final _files = <_Attached>[];
  Attachments({this.max = 1, this.allowPdf = false});

  bool get isEmpty => _files.isEmpty;

  void _add(_Attached file) {
    if (_files.length >= max) _files.removeLast();
    _files.add(file);
    notifyListeners();
  }

  void _remove(_Attached file) {
    _files.remove(file);
    notifyListeners();
  }

  Future<List<String>> upload(Api api) async {
    for (final f in _files) {
      f.uploadedPath ??= await api.upload(f.bytes, f.name);
    }
    return [for (final f in _files) f.uploadedPath!];
  }
}

class AttachmentPicker extends StatelessWidget {
  final Attachments attachments;
  final String label;
  const AttachmentPicker({super.key, required this.attachments, required this.label});

  /// The server takes files up to 4 MB in production, so photographs are reduced first.
  static const _limit = 4 * 1024 * 1024;

  Future<void> _photo(BuildContext context, ImageSource source) async {
    final image = await ImagePicker().pickImage(source: source, maxWidth: 2000, maxHeight: 2000, imageQuality: 82);
    if (image == null) return;
    final bytes = await image.readAsBytes();
    final name = image.name.contains('.') ? image.name : '${image.name}.jpg';
    if (context.mounted) _accept(context, name, bytes);
  }

  Future<void> _pdf(BuildContext context) async {
    final res = await FilePicker.pickFiles(type: FileType.custom, allowedExtensions: const ['pdf'], withData: true);
    final file = res?.files.firstOrNull;
    if (file?.bytes != null && context.mounted) _accept(context, file!.name, file.bytes!);
  }

  void _accept(BuildContext context, String name, Uint8List bytes) {
    if (bytes.length > _limit) {
      toast(context, context.t('Choose a file smaller than 4 MB.', 'اختر ملفًا أصغر من 4 ميجابايت.'));
    } else {
      attachments._add(_Attached(name, bytes));
    }
  }

  Future<void> _choose(BuildContext context) async {
    final choice = await showModalBottomSheet<String>(
      context: context,
      builder: (sheet) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(gutter, 0, gutter, 16),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              if (!kIsWeb) RowItem(icon: LucideIcons.camera, title: context.t('Take a photo', 'التقط صورة'), onTap: () => Navigator.pop(sheet, 'camera')),
              RowItem(icon: LucideIcons.image, title: context.t('Choose a photo', 'اختر صورة'), divider: attachments.allowPdf, onTap: () => Navigator.pop(sheet, 'gallery')),
              if (attachments.allowPdf) RowItem(icon: LucideIcons.fileText, title: context.t('Choose a PDF', 'اختر ملف PDF'), divider: false, onTap: () => Navigator.pop(sheet, 'pdf')),
            ],
          ),
        ),
      ),
    );
    if (choice == null || !context.mounted) return;
    try {
      await switch (choice) { 'camera' => _photo(context, ImageSource.camera), 'gallery' => _photo(context, ImageSource.gallery), _ => _pdf(context) };
    } catch (_) {
      if (context.mounted) toast(context, context.t('The file could not be opened. Check the app permission.', 'تعذر فتح الملف. تأكد من إذن التطبيق.'));
    }
  }

  @override
  Widget build(BuildContext context) => ListenableBuilder(
        listenable: attachments,
        builder: (context, _) => Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (attachments._files.isNotEmpty)
              Padding(
                padding: const EdgeInsets.only(bottom: 12),
                child: Wrap(
                  spacing: 10,
                  runSpacing: 10,
                  children: [
                    for (final f in attachments._files)
                      Stack(
                        children: [
                          ClipRRect(
                            borderRadius: BorderRadius.circular(10),
                            child: SizedBox(
                              width: 92,
                              height: 92,
                              child: f.isPdf
                                  ? ColoredBox(
                                      color: context.c.surface,
                                      child: Padding(
                                        padding: const EdgeInsets.all(8),
                                        child: Column(
                                          mainAxisAlignment: MainAxisAlignment.center,
                                          children: [Icon(LucideIcons.fileText, color: context.c.accent), const Gap(4), Text(f.name, maxLines: 2, overflow: TextOverflow.ellipsis, textAlign: TextAlign.center, style: const TextStyle(fontSize: 10))],
                                        ),
                                      ),
                                    )
                                  : Image.memory(f.bytes, fit: BoxFit.cover, cacheWidth: 280),
                            ),
                          ),
                          PositionedDirectional(
                            end: 0,
                            top: 0,
                            child: IconButton(
                              tooltip: context.t('Remove', 'إزالة'),
                              onPressed: () => attachments._remove(f),
                              icon: const DecoratedBox(
                                decoration: BoxDecoration(color: Colors.black54, shape: BoxShape.circle),
                                child: Padding(padding: EdgeInsets.all(4), child: Icon(LucideIcons.x, size: 14, color: Colors.white)),
                              ),
                            ),
                          ),
                        ],
                      ),
                  ],
                ),
              ),
            if (attachments._files.length < attachments.max)
              OutlinedButton.icon(onPressed: () => _choose(context), icon: const Icon(LucideIcons.paperclip, size: 18), label: Text(label)),
          ],
        ),
      );
}
