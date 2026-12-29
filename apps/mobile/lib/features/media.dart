import 'dart:ui' show ImageFilter;
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:video_player/video_player.dart';
import '../core/api.dart';
import '../core/labels.dart';
import '../core/state.dart';
import '../core/theme.dart';
import '../core/ui.dart';

/// The vehicle's real photographs. Film plays only when the owner asks for it.
class MediaStage extends StatefulWidget {
  final Json vehicle;
  const MediaStage({super.key, required this.vehicle});
  @override
  State<MediaStage> createState() => _MediaStageState();
}

class _MediaStageState extends State<MediaStage> {
  int _index = 0;

  @override
  Widget build(BuildContext context) {
    final photos = (widget.vehicle['photos'] as List).cast<Map>();
    final film = widget.vehicle['film'] as Map?;
    final dark = context.isDark;

    Widget stage;
    if (photos.isEmpty) {
      stage = Semantics(
        label: context.t('No photographs yet', 'لا توجد صور بعد'),
        child: Center(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              AppIcon('garage--vehicle', size: 110, color: context.c.accent.withValues(alpha: .55)),
              Text(context.t('Photographs appear here after delivery', 'تظهر الصور هنا بعد التسليم'), style: TextStyle(fontSize: 12.5, color: context.c.textSecondary)),
            ],
          ),
        ),
      );
    } else {
      stage = PageView.builder(
        itemCount: photos.length,
        onPageChanged: (i) => setState(() => _index = i),
        itemBuilder: (context, i) => GestureDetector(
          onTap: () => openViewer(context, photos, i),
          // The whole vehicle is always in the frame. A photo of another shape rests on its own blur.
          child: Stack(
            fit: StackFit.expand,
            children: [
              ImageFiltered(imageFilter: ImageFilter.blur(sigmaX: 24, sigmaY: 24, tileMode: TileMode.clamp), child: Opacity(opacity: dark ? .5 : .7, child: RemoteImage(photos[i]['url'] as String?, fallback: 'garage--vehicle'))),
              RemoteImage(photos[i]['url'] as String?, fit: BoxFit.contain, fallback: 'garage--vehicle', label: '${vehicleName(widget.vehicle)}, ${context.pick(photos[i]['title'], photos[i]['titleAr'])}'),
            ],
          ),
        ),
      );
      stage = dark
          // Photographs taken in the dark bay melt into it.
          ? ShaderMask(
              blendMode: BlendMode.dstIn,
              shaderCallback: (r) => const LinearGradient(
                begin: Alignment.topCenter,
                end: Alignment.bottomCenter,
                colors: [Colors.transparent, Colors.white, Colors.white, Colors.transparent],
                stops: [0, .14, .86, 1],
              ).createShader(r),
              child: stage,
            )
          : Padding(padding: const EdgeInsets.symmetric(horizontal: gutter), child: ClipRRect(borderRadius: BorderRadius.circular(16), child: stage));
    }

    return Column(
      children: [
        AspectRatio(
          aspectRatio: 1.5,
          child: Stack(
            fit: StackFit.expand,
            children: [
              stage,
              if (film != null)
                PositionedDirectional(
                  end: gutter + 4,
                  bottom: 18,
                  child: Semantics(
                    button: true,
                    label: context.t('Play vehicle film', 'تشغيل فيلم السيارة'),
                    child: ExcludeSemantics(
                      child: Material(
                        color: Colors.black.withValues(alpha: .55),
                        shape: CircleBorder(side: BorderSide(color: SterzoColors.dark.accent)),
                        child: InkWell(
                          customBorder: const CircleBorder(),
                          onTap: () => context.push('/film'),
                          child: SizedBox.square(dimension: 48, child: Icon(LucideIcons.play, size: 19, color: SterzoColors.dark.accent)),
                        ),
                      ),
                    ),
                  ),
                ),
            ],
          ),
        ),
        if (photos.length > 1) ...[const Gap(8), Dots(count: photos.length, index: _index)],
      ],
    );
  }
}

class Dots extends StatelessWidget {
  final int count, index;
  final Color? color;
  const Dots({super.key, required this.count, required this.index, this.color});

  @override
  Widget build(BuildContext context) => Semantics(
        label: context.t('${index + 1} of $count', '${index + 1} من $count'),
        child: Row(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            for (var i = 0; i < count; i++)
              AnimatedContainer(
                duration: const Duration(milliseconds: 200),
                margin: const EdgeInsets.symmetric(horizontal: 3),
                width: i == index ? 18 : 6,
                height: 6,
                decoration: BoxDecoration(color: i == index ? (color ?? context.c.accent) : context.c.border, borderRadius: BorderRadius.circular(3)),
              ),
          ],
        ),
      );
}

void openViewer(BuildContext context, List<Map> photos, int index) => Navigator.of(context, rootNavigator: true).push(
      PageRouteBuilder<void>(
        transitionDuration: const Duration(milliseconds: 300),
        pageBuilder: (_, __, ___) => _Viewer(photos: photos, index: index),
        transitionsBuilder: (_, animation, __, child) => FadeTransition(opacity: animation, child: child),
      ),
    );

/// Full screen photographs: swipe between them, pinch to zoom.
class _Viewer extends StatefulWidget {
  final List<Map> photos;
  final int index;
  const _Viewer({required this.photos, required this.index});
  @override
  State<_Viewer> createState() => _ViewerState();
}

class _ViewerState extends State<_Viewer> {
  late final _pages = PageController(initialPage: widget.index);
  late int _index = widget.index;

  @override
  void dispose() {
    _pages.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final photo = widget.photos[_index];
    return Scaffold(
      backgroundColor: Colors.black,
      body: Stack(
        children: [
          PageView.builder(
            controller: _pages,
            itemCount: widget.photos.length,
            onPageChanged: (i) => setState(() => _index = i),
            itemBuilder: (_, i) => InteractiveViewer(
              maxScale: 4,
              child: RemoteImage(widget.photos[i]['url'] as String?, fit: BoxFit.contain),
            ),
          ),
          SafeArea(
            child: Padding(
              padding: const EdgeInsets.all(8),
              child: Row(
                children: [
                  _CloseButton(onTap: () => Navigator.pop(context)),
                  Expanded(
                    child: Text(
                      '${context.pick(photo['title'], photo['titleAr'])}  ${_index + 1}/${widget.photos.length}',
                      textAlign: TextAlign.center,
                      style: const TextStyle(color: Colors.white, fontSize: 14),
                    ),
                  ),
                  const SizedBox(width: 48),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _CloseButton extends StatelessWidget {
  final VoidCallback onTap;
  const _CloseButton({required this.onTap});
  @override
  Widget build(BuildContext context) =>
      IconButton(onPressed: onTap, tooltip: context.t('Close', 'إغلاق'), icon: const Icon(LucideIcons.x, color: Colors.white));
}

/// The official vehicle film: starts muted, controls stay simple.
class FilmPage extends ConsumerStatefulWidget {
  const FilmPage({super.key});
  @override
  ConsumerState<FilmPage> createState() => _FilmPageState();
}

class _FilmPageState extends ConsumerState<FilmPage> {
  VideoPlayerController? _video;
  bool _failed = false;

  Future<void> _open(String url) async {
    final video = _video = VideoPlayerController.networkUrl(Uri.parse(Api.fileUrl(url)));
    try {
      await video.initialize();
      await video.setVolume(0);
      if (!mounted) return;
      video.addListener(() {
        if (mounted) setState(() {});
      });
      setState(() {});
      await video.play();
    } catch (_) {
      if (mounted) setState(() => _failed = true);
    }
  }

  @override
  void dispose() {
    _video?.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final film = ref.watch(vehicleProvider)?['film'] as Map?;
    if (_video == null && film != null) _open(film['url'] as String);
    final video = _video;
    final ready = video != null && video.value.isInitialized;
    return Theme(
      data: sterzoTheme(Brightness.dark, arabic: context.isAr),
      child: Builder(
        builder: (context) => Scaffold(
          backgroundColor: Colors.black,
          body: SafeArea(
            child: Column(
              children: [
                Row(
                  children: [
                    _CloseButton(onTap: () => goBack(context, 0)),
                    Expanded(
                      child: Text(context.t('Vehicle film', 'فيلم السيارة'), textAlign: TextAlign.center, style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w600)),
                    ),
                    const SizedBox(width: 48),
                  ],
                ),
                Expanded(
                  child: Center(
                    child: _failed || film == null && ref.watch(dataProvider('/garage')).hasValue
                        ? EmptyState(icon: LucideIcons.videoOff, title: context.t('This film cannot be played now.', 'لا يمكن تشغيل الفيلم الآن.'))
                        : ready
                            ? AspectRatio(aspectRatio: video.value.aspectRatio, child: VideoPlayer(video))
                            : Stack(
                                alignment: Alignment.center,
                                children: [
                                  if (film?['posterUrl'] != null) RemoteImage(film!['posterUrl'] as String, fit: BoxFit.contain),
                                  const CircularProgressIndicator(),
                                ],
                              ),
                  ),
                ),
                if (ready)
                  Padding(
                    padding: const EdgeInsets.fromLTRB(12, 0, 12, 16),
                    child: Row(
                      children: [
                        IconButton(
                          tooltip: video.value.isPlaying ? context.t('Pause', 'إيقاف مؤقت') : context.t('Play', 'تشغيل'),
                          onPressed: () => video.value.isPlaying ? video.pause() : video.play(),
                          icon: Icon(video.value.isPlaying ? LucideIcons.pause : LucideIcons.play, color: Colors.white),
                        ),
                        Expanded(
                          child: Directionality(
                            textDirection: TextDirection.ltr,
                            child: VideoProgressIndicator(
                              video,
                              allowScrubbing: true,
                              padding: const EdgeInsets.symmetric(vertical: 20, horizontal: 8),
                              colors: VideoProgressColors(playedColor: SterzoColors.dark.accent, bufferedColor: Colors.white24, backgroundColor: Colors.white12),
                            ),
                          ),
                        ),
                        IconButton(
                          tooltip: video.value.volume == 0 ? context.t('Sound on', 'تشغيل الصوت') : context.t('Mute', 'كتم الصوت'),
                          onPressed: () => video.setVolume(video.value.volume == 0 ? 1 : 0),
                          icon: Icon(video.value.volume == 0 ? LucideIcons.volumeX : LucideIcons.volume2, color: Colors.white),
                        ),
                      ],
                    ),
                  ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// One category of the gallery.
class GalleryPage extends ConsumerWidget {
  final String category;
  const GalleryPage({super.key, required this.category});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final vehicle = ref.watch(vehicleProvider);
    final path = '/vehicles/${vehicle?['id']}/logbook';
    final data = vehicle == null ? const AsyncValue<Json>.loading() : ref.watch(dataProvider(path));
    return SterzoPage(
      title: context.mediaCategory(category),
      tab: 1,
      children: loaded(context, data, () => ref.invalidate(dataProvider(path)), (d) {
        final photos = (d['gallery'] as List).cast<Map>().where((m) => m['category'] == category && m['mediaType'] == 'IMAGE').toList();
        return [
          if (photos.isEmpty) EmptyState(icon: 'logbook--gallery', title: context.t('No photographs here yet.', 'لا توجد صور هنا بعد.')),
          for (final (i, p) in photos.indexed) ...[
            GestureDetector(
              onTap: () => openViewer(context, photos, i),
              child: ClipRRect(
                borderRadius: BorderRadius.circular(radius),
                child: AspectRatio(aspectRatio: 1.5, child: RemoteImage(p['url'] as String?, label: context.pick(p['title'], p['titleAr']))),
              ),
            ),
            const Gap(8),
            Muted(context.pick(p['title'], p['titleAr'])),
            const Gap(18),
          ],
          if (photos.isNotEmpty) NoteStrip(context.t('Tap a photograph to view it full screen. Pinch to zoom.', 'اضغط على الصورة لعرضها بملء الشاشة، وكبّرها بإصبعين.')),
        ];
      }),
    );
  }
}
