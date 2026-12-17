import 'dart:math' as math;
import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import '../../core/api.dart';
import '../../core/format.dart';
import '../../core/theme.dart';
import '../../core/ui.dart';

const _closed = AssetImage('assets/images/obsidian-leather-closed-cover.webp');
const _paper = AssetImage('assets/images/ivory-paper-block.webp');
const _signature = AssetImage('assets/images/passport-signature.webp');

/// The artwork canvas is 600 x 700. The front face starts right of the spine.
const _ratio = 600 / 700;
const _face = Rect.fromLTWH(.12, .027, .84, .944);
const _hinge = .12;

/// Places a child by fractions of the space it is given.
Widget _at(Rect r, Size s, Widget child) =>
    Positioned(left: r.left * s.width, top: r.top * s.height, width: r.width * s.width, height: r.height * s.height, child: child);

Widget _fit(Widget text, [Alignment align = Alignment.center]) => FittedBox(fit: BoxFit.scaleDown, alignment: align, child: text);

/// The closed book on the Logbook tab. Tapping it plays the opening once and returns here.
class BookCover extends StatefulWidget {
  final Json data;
  const BookCover({super.key, required this.data});
  @override
  State<BookCover> createState() => _BookCoverState();
}

class _BookCoverState extends State<BookCover> {
  bool _open = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    for (final image in [_closed, _paper, _signature]) {
      precacheImage(image, context);
    }
  }

  Future<void> _play() async {
    if (_open) return;
    final box = context.findRenderObject()! as RenderBox;
    setState(() => _open = true);
    await Navigator.of(context, rootNavigator: true).push(
      PageRouteBuilder<void>(
        opaque: false,
        transitionDuration: Duration.zero,
        reverseTransitionDuration: const Duration(milliseconds: 160),
        pageBuilder: (_, __, ___) => _Opening(data: widget.data, from: box.localToGlobal(Offset.zero) & box.size),
        transitionsBuilder: (_, animation, __, child) => FadeTransition(opacity: animation, child: child),
      ),
    );
    if (mounted) setState(() => _open = false);
  }

  @override
  Widget build(BuildContext context) => Semantics(
        button: true,
        label: context.t('Play opening animation', 'تشغيل حركة فتح السجل'),
        child: ExcludeSemantics(
          child: GestureDetector(
            onTap: _play,
            child: AspectRatio(aspectRatio: _ratio, child: _Closed(data: widget.data)),
          ),
        ),
      );
}

class _Closed extends StatelessWidget {
  final Json data;
  const _Closed({required this.data});

  @override
  Widget build(BuildContext context) => Stack(
        fit: StackFit.expand,
        children: [
          const Image(image: _closed, fit: BoxFit.fill),
          LayoutBuilder(builder: (_, box) => Stack(children: [_at(_face, box.biggest, _Labels(data: data))])),
        ],
      );
}

/// Live text over the leather: nothing about the vehicle is baked into the artwork.
class _Labels extends StatelessWidget {
  final Json data;
  const _Labels({required this.data});

  @override
  Widget build(BuildContext context) {
    final vehicle = data['vehicle'] as Map;
    final summary = data['summary'] as Map;
    final records = summary['records'] as int;
    final verified = summary['verified'] as int;
    final state = summary['allVerified'] == true && records > 0
        ? context.t('All Verified', 'كلها موثقة')
        : context.t('$verified of $records records verified', '$verified من $records موثقة');
    const gold = Color(0xFFD9B982);
    const pale = Color(0xFFEDE8DF);
    TextStyle style(double size, Color color) => TextStyle(fontSize: size, color: color, fontWeight: FontWeight.w400);
    return LayoutBuilder(
      builder: (context, box) {
        final s = box.biggest;
        return Stack(
          children: [
            _at(const Rect.fromLTWH(.239, .088, .475, .474), s, const Image(image: _signature, fit: BoxFit.contain)),
            _at(const Rect.fromLTWH(.1, .61, .8, .07), s, _fit(Text(vehicleName(vehicle), textDirection: TextDirection.ltr, style: style(22, pale)))),
            _at(const Rect.fromLTWH(.15, .7, .7, .048), s, _fit(Text('${vehicle['year']}', style: style(14, pale)))),
            _at(const Rect.fromLTWH(.12, .775, .76, .048), s, _fit(Text(context.t('The record starts here', 'من هنا يبدأ السجل'), style: style(12.5, const Color(0xFFB9B3A7))))),
            _at(const Rect.fromLTWH(.135, .873, .73, .003), s, const ColoredBox(color: gold)),
            _at(
              const Rect.fromLTWH(.135, .893, .655, .05),
              s,
              _fit(
                Text(
                  '${context.t('${(data['chapters'] as List).length} Chapters', '${(data['chapters'] as List).length} فصلًا')}  •  $state',
                  textDirection: context.isAr ? TextDirection.rtl : TextDirection.ltr,
                  style: style(12, pale),
                ),
                Alignment.centerLeft,
              ),
            ),
            _at(const Rect.fromLTWH(.82, .893, .06, .05), s, _fit(const Icon(LucideIcons.bookOpen, color: gold, size: 16))),
          ],
        );
      },
    );
  }
}

// ---------- Opening ----------

/// Grow to the centre, open on the spine, riffle from the last chapter to the first, close and return.
/// It never changes the selected chapter, and Skip, Close or Back end it at once.
class _Opening extends StatefulWidget {
  final Json data;
  final Rect from;
  const _Opening({required this.data, required this.from});
  @override
  State<_Opening> createState() => _OpeningState();
}

class _OpeningState extends State<_Opening> with SingleTickerProviderStateMixin, WidgetsBindingObserver {
  static const _expand = 300, _openCover = 400, _hold = 180, _riffle = 1450, _first = 320, _close = 620;
  static const _total = _expand + _openCover + _hold + _riffle + _first + _close;

  late final _clock = AnimationController(vsync: this, duration: const Duration(milliseconds: _total));
  bool _done = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      if (context.reduceMotion) {
        // No turning pages: show the first page still, then return.
        _clock.value = (_expand + _openCover + _hold + _riffle) / _total;
        Future<void>.delayed(const Duration(milliseconds: 1400), _end);
      } else {
        _clock.forward().whenComplete(_end);
      }
    });
  }

  void _end() {
    if (_done || !mounted) return;
    _done = true;
    _clock.stop();
    Navigator.of(context).pop();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.paused || state == AppLifecycleState.hidden) _end();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _clock.dispose();
    super.dispose();
  }

  /// 0 to 1 over one part of the timeline, eased.
  double _part(int start, int length, [Curve curve = Curves.easeInOutCubic]) =>
      curve.transform(((_clock.value * _total - start) / length).clamp(0.0, 1.0));

  @override
  Widget build(BuildContext context) {
    final chapters = (widget.data['chapters'] as List).cast<Map>();
    return Material(
      type: MaterialType.transparency,
      child: LayoutBuilder(
        builder: (context, box) {
          final overlay = context.findRenderObject() as RenderBox?;
          final origin = overlay != null && overlay.attached && overlay.hasSize ? overlay.localToGlobal(Offset.zero) : Offset.zero;
          final from = widget.from.shift(-origin);
          final width = math.min(box.maxWidth - 64, (box.maxHeight - 260) * _ratio);
          final to = Rect.fromCenter(center: Offset(box.maxWidth / 2 + width * .02, box.maxHeight / 2), width: width, height: width / _ratio);

          return AnimatedBuilder(
            animation: _clock,
            builder: (context, _) {
              const riffleAt = _expand + _openCover + _hold;
              const closeAt = riffleAt + _riffle + _first;
              final grow = _part(0, _expand, Curves.easeOutCubic);
              final shrink = _part(closeAt + 160, _close - 160);
              final open = _part(_expand, _openCover) - _part(closeAt, 420);
              final rect = Rect.lerp(from, to, grow - shrink)!;
              final veil = (grow - shrink).clamp(0.0, 1.0);
              return Stack(
                children: [
                  Positioned.fill(child: ColoredBox(color: const Color(0xFF010406).withValues(alpha: veil))),
                  Positioned.fromRect(
                    rect: rect,
                    child: Directionality(
                      textDirection: TextDirection.ltr,
                      child: _Book(data: widget.data, chapters: chapters, open: open.clamp(0.0, 1.0), turned: _part(riffleAt, _riffle, Curves.easeInOutSine)),
                    ),
                  ),
                  Opacity(
                    opacity: veil,
                    child: SafeArea(
                      child: Column(
                        children: [
                          Padding(
                            padding: const EdgeInsetsDirectional.only(start: gutter, end: 8, top: 4),
                            child: Row(
                              children: [
                                Text(context.t('LOGBOOK', 'السجل'), style: const TextStyle(color: Color(0xFFEAC492), fontSize: 13, fontWeight: FontWeight.w600)),
                                const Spacer(),
                                IconButton(tooltip: context.t('Close', 'إغلاق'), onPressed: _end, icon: const Icon(LucideIcons.x, color: Colors.white)),
                              ],
                            ),
                          ),
                          const Spacer(),
                          TextButton(onPressed: _end, child: Text(context.t('Skip', 'تخطي'), style: const TextStyle(color: Color(0xFFBBBDBF)))),
                          const Gap(24),
                        ],
                      ),
                    ),
                  ),
                ],
              );
            },
          );
        },
      ),
    );
  }
}

class _Book extends StatelessWidget {
  final Json data;
  final List<Map> chapters;
  final double open, turned;
  const _Book({required this.data, required this.chapters, required this.open, required this.turned});

  @override
  Widget build(BuildContext context) => LayoutBuilder(
        builder: (context, box) {
          final size = box.biggest;
          if (open <= 0) return _Closed(data: data);

          // Leaves start one after another and overlap, so several are in the air at once.
          final leaves = chapters.length - 1;
          final clock = turned * (leaves + 2.4);
          double angle(int i) => ((clock - i) / 2.4).clamp(0.0, 1.0);
          final resting = leaves == 0 ? 0 : clock.ceil().clamp(0, leaves);

          return Stack(
            clipBehavior: Clip.none,
            children: [
              const Positioned.fill(child: Image(image: _paper, fit: BoxFit.fill)),
              _page(size, _PageText(data: data, chapter: chapters[leaves - resting])),
              for (var i = resting - 1; i >= 0; i--)
                if (angle(i) < 1) _turning(size, angle(i), chapters[leaves - i]),
              _spine(size),
              _cover(size),
            ],
          );
        },
      );

  static Widget _page(Size size, Widget child) => Positioned(
        left: size.width * .13,
        top: size.height * .04,
        width: size.width * .81,
        height: size.height * .9,
        child: child,
      );

  Widget _turning(Size size, double t, Map chapter) {
    final eased = Curves.easeInOut.transform(t);
    final front = eased < .5;
    return _page(
      size,
      Opacity(
        opacity: eased > .85 ? (1 - eased) / .15 : 1,
        child: Transform(
          alignment: Alignment.centerLeft,
          transform: Matrix4.identity()
            ..setEntry(3, 2, .0011)
            ..rotateY(math.pi * eased * .96)
            // A touch of twist reads as paper rather than card.
            ..rotateZ(-.03 * math.sin(math.pi * eased)),
          child: DecoratedBox(
            decoration: BoxDecoration(
              color: const Color(0xFFEFE6D9),
              borderRadius: const BorderRadius.horizontal(right: Radius.circular(8)),
              boxShadow: [BoxShadow(color: Colors.black.withValues(alpha: .22 * math.sin(math.pi * eased)), blurRadius: 14)],
            ),
            child: DecoratedBox(
              position: DecorationPosition.foreground,
              decoration: BoxDecoration(
                gradient: LinearGradient(
                  colors: [Colors.black.withValues(alpha: .22 * eased), Colors.white.withValues(alpha: .10), Colors.black.withValues(alpha: .10 * eased)],
                  stops: const [0, .55, 1],
                ),
              ),
              child: front ? _PageText(data: data, chapter: chapter) : const SizedBox.expand(),
            ),
          ),
        ),
      ),
    );
  }

  static Widget _spine(Size size) => Positioned.fill(
        child: ClipRect(clipper: const _Slice(0, _hinge), child: const Image(image: _closed, fit: BoxFit.fill)),
      );

  Widget _cover(Size size) {
    final turn = open * math.pi * .56;
    final outside = turn < math.pi / 2;
    return Positioned.fill(
      child: Transform(
        origin: Offset(size.width * _hinge, size.height / 2),
        transform: Matrix4.identity()
          ..setEntry(3, 2, .0009)
          ..rotateY(turn),
        child: Stack(
          fit: StackFit.expand,
          children: [
            ClipRect(
              clipper: const _Slice(_hinge, 1),
              child: Stack(
                fit: StackFit.expand,
                children: [
                  const Image(image: _closed, fit: BoxFit.fill),
                  if (outside) Stack(children: [_at(_face, size, _Labels(data: data))]),
                  ColoredBox(color: Colors.black.withValues(alpha: .45 * open)),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _Slice extends CustomClipper<Rect> {
  final double from, to;
  const _Slice(this.from, this.to);
  @override
  Rect getClip(Size size) => Rect.fromLTRB(size.width * from, 0, size.width * to, size.height);
  @override
  bool shouldReclip(_Slice old) => old.from != from || old.to != to;
}

/// Ink on ivory. Only facts from the record are printed.
class _PageText extends StatelessWidget {
  final Json data;
  final Map chapter;
  const _PageText({required this.data, required this.chapter});

  @override
  Widget build(BuildContext context) {
    const ink = Color(0xFF2A2621);
    const soft = Color(0xFF85796A);
    final vehicle = data['vehicle'] as Map;
    final first = chapter['code'] == '01';
    final title = context.pick(chapter['title'], chapter['titleAr']);
    Widget rule() => Container(height: .7, color: soft.withValues(alpha: .5));
    Widget row(String a, String b) => Padding(
          padding: const EdgeInsets.symmetric(vertical: 8),
          child: Row(
            children: [
              Text(a, style: const TextStyle(fontSize: 10, color: soft)),
              const Spacer(),
              Text(b, textDirection: TextDirection.ltr, style: const TextStyle(fontSize: 10.5, color: ink, fontWeight: FontWeight.w600)),
            ],
          ),
        );
    return FittedBox(
      child: SizedBox(
        width: 243,
        height: 315,
        child: Directionality(
          textDirection: context.isAr ? TextDirection.rtl : TextDirection.ltr,
          child: Padding(
            padding: const EdgeInsets.fromLTRB(22, 18, 18, 12),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Text(
                      first ? (context.isAr ? title : title.toUpperCase()) : context.t('CHAPTER ${chapter['code']}', 'الفصل ${chapter['code']}'),
                      style: const TextStyle(fontSize: 10, color: soft, fontWeight: FontWeight.w600),
                    ),
                    const Spacer(),
                    Text('${chapter['code']}', style: const TextStyle(fontSize: 10, color: soft)),
                  ],
                ),
                const Gap(8),
                rule(),
                const Gap(18),
                if (!first) Padding(padding: const EdgeInsets.only(bottom: 10), child: Text(title, style: const TextStyle(fontSize: 13, color: ink, fontWeight: FontWeight.w600))),
                Text(vehicleName(vehicle), textDirection: TextDirection.ltr, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 21, color: ink)),
                Text('${vehicle['year']}', style: const TextStyle(fontSize: 12, color: soft)),
                const Gap(22),
                if (first) ...[
                  rule(),
                  row(context.t('Vehicle', 'السيارة'), vehicleName(vehicle)),
                  rule(),
                  row(context.t('Model year', 'سنة الموديل'), '${vehicle['year']}'),
                  rule(),
                  row(context.t('Record', 'السجل'), ltr('${vehicle['sterzoId']}')),
                  rule(),
                ] else
                  for (var i = 0; i < 4; i++) ...[rule(), const Gap(22)],
              ],
            ),
          ),
        ),
      ),
    );
  }
}
