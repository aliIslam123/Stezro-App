import 'dart:ui' as ui;
import 'package:flutter/material.dart';
import 'theme.dart';

/// The two pen strokes of the Sterzo signature, on the 765 x 915 canvas of the artwork.
final Path _letter = Path()
  ..moveTo(360, 676)
  ..cubicTo(372, 560, 379, 440, 385, 345)
  ..cubicTo(394, 205, 408, 60, 428, 4)
  ..cubicTo(470, 90, 545, 235, 594, 360)
  ..cubicTo(640, 470, 655, 590, 618, 665)
  ..cubicTo(570, 775, 440, 846, 300, 862)
  ..cubicTo(250, 867, 200, 863, 152, 857);
final Path _bar = Path()
  ..moveTo(-4, 410)
  ..cubicTo(90, 384, 250, 379, 383, 374)
  ..cubicTo(500, 371, 680, 370, 770, 346);
const _canvas = Size(765, 915);

Path _trim(Path path, double from, double to) {
  final metric = path.computeMetrics().first;
  return metric.extractPath(metric.length * from.clamp(0, 1), metric.length * to.clamp(0, 1));
}

/// The real artwork, signed on screen: the letter, the bar, then the name appears.
class SignatureMark extends StatefulWidget {
  final double height;
  const SignatureMark({super.key, this.height = 190});

  /// How long the opening holds, so the signature is never cut in half.
  static const duration = Duration(milliseconds: 1500);

  @override
  State<SignatureMark> createState() => _SignatureMarkState();
}

class _SignatureMarkState extends State<SignatureMark> with TickerProviderStateMixin {
  late final _draw = AnimationController(vsync: this, duration: const Duration(milliseconds: 1350));
  late final _shine = AnimationController(vsync: this, duration: const Duration(milliseconds: 1700));
  ui.Image? _image;
  ImageStream? _stream;
  late final _listener = ImageStreamListener((info, _) {
    if (!mounted) return;
    setState(() => _image = info.image);
    if (context.reduceMotion) {
      _draw.value = 1;
    } else {
      // A slow connection keeps the light moving over the finished signature.
      _draw.forward().whenComplete(() => mounted ? _shine.repeat() : null);
    }
  });

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_stream != null) return;
    _stream = const AssetImage('assets/images/mark-gold.png').resolve(createLocalImageConfiguration(context))..addListener(_listener);
  }

  @override
  void dispose() {
    _stream?.removeListener(_listener);
    _draw.dispose();
    _shine.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Semantics(
        label: 'Sterzo Automobili',
        image: true,
        child: SizedBox(
          height: widget.height,
          width: widget.height * _canvas.width / _canvas.height,
          child: _image == null
              ? null
              : RepaintBoundary(
                  child: AnimatedBuilder(
                    animation: Listenable.merge([_draw, _shine]),
                    builder: (_, __) => CustomPaint(painter: _SignaturePainter(_image!, _draw.value, _shine.isAnimating ? _shine.value : null)),
                  ),
                ),
        ),
      );
}

class _SignaturePainter extends CustomPainter {
  final ui.Image image;
  final double t;
  final double? shine;
  _SignaturePainter(this.image, this.t, this.shine);

  double _part(double from, double to, Curve curve) => curve.transform(((t - from) / (to - from)).clamp(0, 1).toDouble());

  @override
  void paint(Canvas canvas, Size size) {
    canvas.scale(size.width / _canvas.width, size.height / _canvas.height);
    final all = Offset.zero & _canvas;
    void art() => canvas.drawImageRect(image, Offset.zero & Size(image.width.toDouble(), image.height.toDouble()), all, Paint()..filterQuality = FilterQuality.medium);

    if (t < 1) {
      final pen = Paint()
        ..style = PaintingStyle.stroke
        ..strokeCap = StrokeCap.round
        ..strokeWidth = 30;
      canvas.saveLayer(all, Paint());
      art();
      canvas.saveLayer(all, Paint()..blendMode = BlendMode.dstIn);
      canvas.drawPath(_trim(_letter, 0, _part(0, .62, Curves.easeInOutCubic)), pen);
      final bar = _part(.55, .82, Curves.easeOutCubic);
      if (bar > 0) canvas.drawPath(_trim(_bar, 0, bar), pen);
      canvas.restore();
      canvas.restore();
      final name = _part(.74, 1, Curves.easeOut);
      if (name > 0) {
        canvas.saveLayer(all, Paint()..color = Colors.white.withValues(alpha: name));
        art();
        canvas.restore();
      }
      return;
    }
    art();
    if (shine case final double s) {
      final x = -300 + 1400 * Curves.easeInOut.transform(s);
      canvas.saveLayer(all, Paint());
      art();
      canvas.drawRect(
        all,
        Paint()
          ..blendMode = BlendMode.srcIn
          ..shader = LinearGradient(colors: [Colors.white.withValues(alpha: 0), Colors.white.withValues(alpha: .75), Colors.white.withValues(alpha: 0)])
              .createShader(Rect.fromLTWH(x, 0, 220, _canvas.height)),
      );
      canvas.restore();
    }
  }

  @override
  bool shouldRepaint(_SignaturePainter old) => old.t != t || old.shine != shine || old.image != image;
}

/// The signature as a loading sign: one line of light keeps writing the letter.
class SterzoLoader extends StatefulWidget {
  final double size;
  final Color? color;
  const SterzoLoader({super.key, this.size = 54, this.color});
  @override
  State<SterzoLoader> createState() => _SterzoLoaderState();
}

class _SterzoLoaderState extends State<SterzoLoader> with SingleTickerProviderStateMixin {
  late final _clock = AnimationController(vsync: this, duration: const Duration(milliseconds: 1500));

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    context.reduceMotion ? _clock.value = .5 : _clock.repeat();
  }

  @override
  void dispose() {
    _clock.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final color = widget.color ?? context.c.accent;
    return Semantics(
      label: context.t('Loading', 'جارٍ التحميل'),
      child: SizedBox(
        height: widget.size,
        width: widget.size * _canvas.width / _canvas.height,
        child: RepaintBoundary(child: AnimatedBuilder(animation: _clock, builder: (_, __) => CustomPaint(painter: _LoaderPainter(_clock.value, color, widget.size)))),
      ),
    );
  }
}

class _LoaderPainter extends CustomPainter {
  final double t;
  final Color color;
  final double height;
  _LoaderPainter(this.t, this.color, this.height);

  @override
  void paint(Canvas canvas, Size size) {
    canvas.scale(size.width / _canvas.width, size.height / _canvas.height);
    // The line keeps the same weight at every size.
    Paint pen(Color c) => Paint()
      ..style = PaintingStyle.stroke
      ..strokeCap = StrokeCap.round
      ..strokeWidth = (height < 30 ? 1.8 : 2.2) * _canvas.height / height
      ..color = c;
    final rest = pen(color.withValues(alpha: .2));
    canvas.drawPath(_letter, rest);
    canvas.drawPath(_bar, rest);
    final head = Curves.easeInOutSine.transform((t / .8).clamp(0, 1).toDouble());
    final tail = Curves.easeInOutSine.transform(((t - .25) / .75).clamp(0, 1).toDouble());
    if (head > tail) canvas.drawPath(_trim(_letter, tail, head), pen(color));
    final bar = ((t - .45) / .5).clamp(0.0, 1.0);
    if (bar > 0 && bar < 1) canvas.drawPath(_trim(_bar, (bar * 1.6 - .6).clamp(0, 1).toDouble(), (bar * 1.6).clamp(0, 1).toDouble()), pen(color));
  }

  @override
  bool shouldRepaint(_LoaderPainter old) => old.t != t || old.color != color;
}

/// A tick that draws itself inside a ring, for the moment something is done.
class DoneMark extends StatelessWidget {
  final double size;
  final Color? color;
  const DoneMark({super.key, this.size = 72, this.color});

  @override
  Widget build(BuildContext context) => ExcludeSemantics(
        child: TweenAnimationBuilder<double>(
          tween: Tween(begin: context.reduceMotion ? 1 : 0, end: 1),
          duration: const Duration(milliseconds: 720),
          builder: (_, t, __) => CustomPaint(size: Size.square(size), painter: _DonePainter(t, color ?? context.c.success)),
        ),
      );
}

class _DonePainter extends CustomPainter {
  final double t;
  final Color color;
  _DonePainter(this.t, this.color);

  @override
  void paint(Canvas canvas, Size size) {
    final s = size.width;
    final pen = Paint()
      ..style = PaintingStyle.stroke
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round
      ..strokeWidth = s * .035
      ..color = color;
    final ring = Curves.easeOutCubic.transform((t / .65).clamp(0, 1).toDouble());
    canvas.drawCircle(Offset(s / 2, s / 2), s * .47, Paint()..color = color.withValues(alpha: .08 * ring));
    canvas.drawArc(Rect.fromCircle(center: Offset(s / 2, s / 2), radius: s * .47), -1.57, 6.284 * ring, false, pen);
    final tick = Curves.easeOutCubic.transform(((t - .5) / .5).clamp(0, 1).toDouble());
    if (tick == 0) return;
    final path = Path()
      ..moveTo(s * .31, s * .52)
      ..lineTo(s * .45, s * .65)
      ..lineTo(s * .70, s * .37);
    canvas.drawPath(_trim(path, 0, tick), pen..strokeWidth = s * .05);
  }

  @override
  bool shouldRepaint(_DonePainter old) => old.t != t || old.color != color;
}

/// Confirms one finished step over the page, then leaves by itself.
Future<void> celebrate(BuildContext context, String title, [String? text]) => showGeneralDialog<void>(
      context: context,
      barrierDismissible: true,
      barrierLabel: title,
      barrierColor: Colors.black54,
      transitionDuration: const Duration(milliseconds: 220),
      transitionBuilder: (context, animation, _, child) => FadeTransition(
        opacity: animation,
        child: context.reduceMotion ? child : ScaleTransition(scale: Tween(begin: .94, end: 1.0).animate(CurvedAnimation(parent: animation, curve: Curves.easeOutCubic)), child: child),
      ),
      pageBuilder: (context, _, __) => _Celebration(title: title, text: text),
    );

class _Celebration extends StatefulWidget {
  final String title;
  final String? text;
  const _Celebration({required this.title, this.text});
  @override
  State<_Celebration> createState() => _CelebrationState();
}

class _CelebrationState extends State<_Celebration> {
  @override
  void initState() {
    super.initState();
    Future.delayed(const Duration(milliseconds: 1900), () {
      if (mounted && (ModalRoute.of(context)?.isCurrent ?? false)) Navigator.pop(context);
    });
  }

  @override
  Widget build(BuildContext context) => Center(
        child: Semantics(
          liveRegion: true,
          child: Material(
            color: context.c.surface,
            borderRadius: BorderRadius.circular(20),
            child: Container(
              width: 280,
              padding: const EdgeInsets.fromLTRB(24, 30, 24, 26),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  const DoneMark(),
                  const SizedBox(height: 20),
                  Text(widget.title, textAlign: TextAlign.center, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w600, height: 1.4)),
                  if (widget.text != null) ...[
                    const SizedBox(height: 6),
                    Text(widget.text!, textAlign: TextAlign.center, style: TextStyle(color: context.c.textSecondary, height: 1.5)),
                  ],
                ],
              ),
            ),
          ),
        ),
      );
}
