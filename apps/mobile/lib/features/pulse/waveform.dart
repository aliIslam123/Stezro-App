import 'package:flutter/material.dart';
import '../../core/theme.dart';

/// The approved Pulse line on its 345 x 160 canvas. It is a brand signal, never live telemetry.
const _data =
    'M0 105 C8 105 13 107 21 105 C25 104 29 101 34 102 C40 102 44 105 50 105 C57 104 61 97 68 97 C76 96 81 105 88 106 C94 106 98 105 101 103 '
    'C105 101 108 96 111 97 C115 98 118 107 121 108 C126 109 128 89 131 89 C134 87 136 102 141 102 C144 103 148 102 151 101 C155 98 158 90 162 90 '
    'C165 88 169 92 171 91 C175 88 179 94 180 100 C184 97 189 58 193 35 C197 61 201 118 204 141 C208 124 211 89 215 88 C219 90 221 102 225 103 '
    'C230 104 232 97 236 96 C241 96 245 105 249 105 C253 106 257 105 261 102 C266 98 269 96 274 97 C281 97 285 105 291 104 C297 103 301 100 307 101 '
    'C313 101 317 104 323 104 C332 104 338 103 345 104';

final Path _wave = () {
  final path = Path();
  for (final part in RegExp(r'([MC])([^MC]+)').allMatches(_data)) {
    final n = part[2]!.trim().split(RegExp(r'\s+')).map(double.parse).toList();
    part[1] == 'M' ? path.moveTo(n[0], n[1]) : path.cubicTo(n[0], n[1], n[2], n[3], n[4], n[5]);
  }
  return path;
}();

/// Glows once for an event that has not been shown before, then rests.
class PulseWaveform extends StatefulWidget {
  final bool glow;
  final VoidCallback onGlowed;
  const PulseWaveform({super.key, required this.glow, required this.onGlowed});
  @override
  State<PulseWaveform> createState() => _PulseWaveformState();
}

class _PulseWaveformState extends State<PulseWaveform> with SingleTickerProviderStateMixin {
  late final _clock = AnimationController(vsync: this, duration: const Duration(milliseconds: 840));
  late final _glow = TweenSequence([
    TweenSequenceItem(tween: Tween(begin: 0.0, end: 1.0).chain(CurveTween(curve: Curves.easeOut)), weight: 220),
    TweenSequenceItem(tween: Tween(begin: 1.0, end: 0.0).chain(CurveTween(curve: Curves.easeInOut)), weight: 620),
  ]).animate(_clock);

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _maybeGlow());
  }

  @override
  void didUpdateWidget(PulseWaveform old) {
    super.didUpdateWidget(old);
    if (widget.glow && !old.glow) WidgetsBinding.instance.addPostFrameCallback((_) => _maybeGlow());
  }

  void _maybeGlow() {
    if (!mounted || !widget.glow) return;
    if (!context.reduceMotion) _clock.forward(from: 0);
    widget.onGlowed();
  }

  @override
  void dispose() {
    _clock.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => ExcludeSemantics(
        child: RepaintBoundary(
          child: AspectRatio(
            aspectRatio: 345 / 160,
            child: AnimatedBuilder(animation: _glow, builder: (context, _) => CustomPaint(painter: _WavePainter(context.c, _glow.value))),
          ),
        ),
      );
}

class _WavePainter extends CustomPainter {
  final SterzoColors c;
  final double glow;
  _WavePainter(this.c, this.glow);

  @override
  void paint(Canvas canvas, Size size) {
    canvas.scale(size.width / 345, size.height / 160);
    const all = Rect.fromLTWH(0, 0, 345, 160);

    // A soft light behind the peak, brighter for a moment when something new arrives.
    canvas.drawRect(
      const Rect.fromLTWH(140, 0, 118, 160),
      Paint()
        ..shader = RadialGradient(
          colors: [c.waveGlow.withValues(alpha: .13 + .25 * glow), c.waveGlow.withValues(alpha: 0)],
        ).createShader(Rect.fromCenter(center: const Offset(199, 88), width: 118, height: 150)),
    );
    Shader around(Color color, double alpha) => LinearGradient(
          colors: [color.withValues(alpha: 0), color.withValues(alpha: alpha), color.withValues(alpha: alpha), color.withValues(alpha: 0)],
          stops: const [.50, .545, .60, .66],
        ).createShader(all);
    Paint stroke(double width) => Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = width
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round;

    canvas.drawPath(
      _wave,
      stroke(5)
        ..shader = around(c.waveGlow, .35 + .5 * glow)
        ..maskFilter = MaskFilter.blur(BlurStyle.normal, 5 + 4 * glow),
    );
    canvas.drawPath(
      _wave,
      stroke(1.1)
        ..shader = LinearGradient(
          colors: [c.waveLine.withValues(alpha: .35), c.waveLine, c.waveLine, c.waveLine.withValues(alpha: .35)],
          stops: const [0, .3, .75, 1],
        ).createShader(all),
    );
    canvas.drawPath(_wave, stroke(1.7 + .6 * glow)..shader = around(c.wavePeak, 1));
  }

  @override
  bool shouldRepaint(_WavePainter old) => old.glow != glow || old.c != c;
}
