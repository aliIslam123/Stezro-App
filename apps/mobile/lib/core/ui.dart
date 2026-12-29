import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_svg/flutter_svg.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'api.dart';
import 'brand.dart';
import 'format.dart';
import 'theme.dart';

// ---------- Icons and brand ----------

/// Icons from the approved Sterzo pack, named "group--name".
class AppIcon extends StatelessWidget {
  final String name;
  final double size;
  final Color? color;
  const AppIcon(this.name, {super.key, this.size = 24, this.color});

  @override
  Widget build(BuildContext context) => SvgPicture.asset(
        'assets/icons/$name.svg',
        width: size,
        height: size,
        colorFilter: ColorFilter.mode(color ?? context.c.accent, BlendMode.srcIn),
      );
}

/// Draws a pack icon (String) or a Material or Lucide icon (IconData).
Widget anyIcon(Object icon, {double size = 24, Color? color}) =>
    icon is String ? AppIcon(icon, size: size, color: color) : Builder(builder: (context) => Icon(icon as IconData, size: size, color: color ?? context.c.accent));

class Wordmark extends StatelessWidget {
  final double height;
  const Wordmark({super.key, this.height = 34});

  @override
  Widget build(BuildContext context) => Semantics(
        label: 'Sterzo Automobili',
        image: true,
        child: ExcludeSemantics(
          child: Image.asset('assets/images/05_wordmark_${context.isDark ? 'gold' : 'black'}_transparent.png', height: height),
        ),
      );
}

class BrandMark extends StatelessWidget {
  final double height;
  const BrandMark({super.key, this.height = 110});

  @override
  Widget build(BuildContext context) => ExcludeSemantics(child: Image.asset('assets/images/mark-${context.isDark ? 'gold' : 'black'}.png', height: height));
}

class Chevron extends StatelessWidget {
  final bool back;
  final double size;
  final Color? color;
  const Chevron({super.key, this.back = false, this.size = 20, this.color});

  @override
  Widget build(BuildContext context) {
    final left = back != (Directionality.of(context) == TextDirection.rtl);
    return Icon(left ? LucideIcons.chevronLeft : LucideIcons.chevronRight, size: size, color: color ?? context.c.accent);
  }
}

// ---------- Page shell ----------

const tabs = ['/garage', '/logbook', '/pulse', '/access', '/profile'];

class SterzoNav extends StatelessWidget {
  final int active;
  const SterzoNav({super.key, required this.active});

  @override
  Widget build(BuildContext context) {
    final c = context.c;
    final items = [
      ('navigation--garage', context.t('Garage', 'الجراج')),
      ('navigation--logbook', context.t('Logbook', 'السجل')),
      ('navigation--pulse', context.t('Pulse', 'النبض')),
      ('navigation--access', context.t('Access', 'الخدمات')),
      ('navigation--profile', context.t('Profile', 'حسابي')),
    ];
    return DecoratedBox(
      decoration: BoxDecoration(color: c.navigation, border: Border(top: BorderSide(color: c.border, width: .6))),
      child: SafeArea(
        top: false,
        child: MediaQuery.withClampedTextScaling(
          maxScaleFactor: 1.3,
          child: LayoutBuilder(
            builder: (context, box) => Stack(
              children: [
                // A fine line travels to the chosen tab.
                AnimatedPositionedDirectional(
                  duration: Duration(milliseconds: context.reduceMotion ? 0 : 320),
                  curve: Curves.easeOutCubic,
                  top: 0,
                  start: box.maxWidth / 5 * active + box.maxWidth / 10 - 14,
                  child: Container(width: 28, height: 2, decoration: BoxDecoration(color: active == 2 ? c.pulse : c.accent, borderRadius: BorderRadius.circular(2))),
                ),
                Row(
                  children: [
                    for (final (i, (icon, label)) in items.indexed)
                      Expanded(
                        child: Semantics(
                          button: true,
                          selected: i == active,
                          child: InkResponse(
                            onTap: () => context.go(tabs[i]),
                            radius: 40,
                            child: Padding(
                              padding: const EdgeInsets.only(top: 10, bottom: 8),
                              child: Builder(builder: (context) {
                                final color = i != active ? c.textSecondary : (i == 2 ? c.pulse : c.accent);
                                return Column(
                                  mainAxisSize: MainAxisSize.min,
                                  children: [
                                    AppIcon(icon, color: color),
                                    const SizedBox(height: 4),
                                    Text(
                                      label,
                                      maxLines: 1,
                                      style: TextStyle(fontSize: 11, color: color, fontWeight: i == active ? FontWeight.w600 : FontWeight.w500),
                                    ),
                                  ],
                                );
                              }),
                            ),
                          ),
                        ),
                      ),
                  ],
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

void goBack(BuildContext context, int tab) => context.canPop() ? context.pop() : context.go(tabs[tab]);

/// Every screen below a tab: back, optional icon, title, a fine divider, then scrolling content.
class SterzoPage extends StatelessWidget {
  final String title;
  final Object? icon;
  final int? tab;
  final List<Widget> children;
  final Future<void> Function()? onRefresh;
  final Widget? action;
  final Widget? bottom;
  final bool back;
  final Color? iconColor;

  const SterzoPage({
    super.key,
    required this.title,
    required this.children,
    this.icon,
    this.tab,
    this.onRefresh,
    this.action,
    this.bottom,
    this.back = true,
    this.iconColor,
  });

  @override
  Widget build(BuildContext context) {
    final c = context.c;
    final pulse = tab == 2;
    final tint = iconColor ?? (pulse ? c.pulse : c.accent);
    Widget list = ListView(
      keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
      physics: const AlwaysScrollableScrollPhysics(),
      padding: const EdgeInsets.fromLTRB(gutter, 20, gutter, 32),
      children: children,
    );
    if (onRefresh != null) {
      list = RefreshIndicator(onRefresh: () => onRefresh!().catchError((_) {}), color: tint, backgroundColor: c.surface, child: list);
    }
    return Scaffold(
      backgroundColor: pulse ? c.pulseSurface : c.background,
      body: SafeArea(
        bottom: tab == null && bottom == null,
        child: Column(
          children: [
            SizedBox(
              height: 56,
              child: Row(
                children: [
                  SizedBox(
                    width: 56,
                    child: back
                        ? IconButton(
                            tooltip: context.t('Back', 'رجوع'),
                            onPressed: () => goBack(context, tab ?? 0),
                            icon: Chevron(back: true, size: 26, color: pulse ? c.text : c.accent),
                          )
                        : null,
                  ),
                  Expanded(
                    child: Row(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        if (icon != null) ...[anyIcon(icon!, color: tint), const SizedBox(width: 10)],
                        Flexible(
                          child: Semantics(
                            header: true,
                            child: Text(title, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600)),
                          ),
                        ),
                      ],
                    ),
                  ),
                  SizedBox(width: 56, child: action),
                ],
              ),
            ),
            Container(
              height: .8,
              margin: const EdgeInsets.symmetric(horizontal: gutter),
              decoration: BoxDecoration(
                gradient: LinearGradient(colors: [tint.withValues(alpha: 0), tint.withValues(alpha: .5), tint.withValues(alpha: 0)]),
              ),
            ),
            Expanded(child: list),
            if (bottom != null)
              SafeArea(
                top: false,
                bottom: tab == null,
                child: Padding(padding: const EdgeInsets.fromLTRB(gutter, 10, gutter, 12), child: bottom),
              ),
          ],
        ),
      ),
      bottomNavigationBar: tab == null ? null : SterzoNav(active: tab!),
    );
  }
}

// ---------- Data states ----------

/// Content once loaded, a placeholder before that, and a plain message with retry on failure.
/// When a refresh fails, the last data stays on screen and says so.
List<Widget> loaded(BuildContext context, AsyncValue<Json> value, VoidCallback retry, List<Widget> Function(Json data) build) {
  if (value.hasValue) {
    return [
      if (value.hasError) ...[NoteStrip(context.t('Showing the last saved information. Pull down to update.', 'هذه آخر بيانات محفوظة. اسحب لأسفل للتحديث.')), const Gap(16)],
      ...build(value.requireValue),
    ];
  }
  if (value.hasError) {
    final e = ApiException.from(value.error!);
    return [
      EmptyState(icon: LucideIcons.cloudOff, title: context.t(e.message, e.messageAr), action: context.t('Try again', 'حاول مرة أخرى'), onAction: retry),
    ];
  }
  return const [Skeleton()];
}

class Skeleton extends StatefulWidget {
  const Skeleton({super.key});
  @override
  State<Skeleton> createState() => _SkeletonState();
}

class _SkeletonState extends State<Skeleton> with SingleTickerProviderStateMixin {
  // A quick answer shows no placeholder at all, so pages do not flicker.
  bool _late = false;
  late final Timer _wait = Timer(const Duration(milliseconds: 220), () => mounted ? setState(() => _late = true) : null);

  @override
  void initState() {
    super.initState();
    _wait;
  }

  late final _pulse = AnimationController(vsync: this, duration: const Duration(milliseconds: 900), lowerBound: .45);

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    context.reduceMotion ? _pulse.value = .8 : _pulse.repeat(reverse: true);
  }

  @override
  void dispose() {
    _wait.cancel();
    _pulse.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    Widget bar(double height, [double factor = 1]) => FractionallySizedBox(
          widthFactor: factor,
          alignment: AlignmentDirectional.centerStart,
          child: Container(
            height: height,
            margin: const EdgeInsets.only(bottom: 14),
            decoration: BoxDecoration(color: context.c.border.withValues(alpha: .45), borderRadius: BorderRadius.circular(8)),
          ),
        );
    if (!_late) return const SizedBox(height: 300);
    return Semantics(
      label: context.t('Loading', 'جارٍ التحميل'),
      child: FadeTransition(
        opacity: _pulse,
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [bar(14, .35), bar(30, .75), bar(130), bar(56), bar(56), bar(56)]),
      ),
    );
  }
}

class EmptyState extends StatelessWidget {
  final Object icon;
  final String title;
  final String? text;
  final String? action;
  final VoidCallback? onAction;
  const EmptyState({super.key, required this.icon, required this.title, this.text, this.action, this.onAction});

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 48, horizontal: 12),
        child: Column(
          children: [
            anyIcon(icon, size: 34, color: context.c.textMuted),
            const Gap(16),
            Text(title, textAlign: TextAlign.center, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600, height: 1.4)),
            if (text != null) ...[const Gap(6), Text(text!, textAlign: TextAlign.center, style: TextStyle(color: context.c.textSecondary, height: 1.5))],
            if (action != null) ...[const Gap(18), OutlinedButton(onPressed: onAction, child: Text(action!))],
          ],
        ),
      );
}

void toast(BuildContext context, String text) {
  ScaffoldMessenger.of(context)
    ..hideCurrentSnackBar()
    ..showSnackBar(SnackBar(content: Text(text)));
}

void showError(BuildContext context, Object error) {
  final e = ApiException.from(error);
  toast(context, context.t(e.message, e.messageAr));
}

// ---------- Text ----------

class Gap extends StatelessWidget {
  final double size;
  const Gap(this.size, {super.key});
  @override
  Widget build(BuildContext context) => SizedBox(height: size);
}

class Eyebrow extends StatelessWidget {
  final String text;
  final Color? color;
  const Eyebrow(this.text, {super.key, this.color});

  @override
  Widget build(BuildContext context) => Text(
        context.isAr ? text : text.toUpperCase(),
        style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: color ?? context.c.accent, letterSpacing: context.isAr ? 0 : .4),
      );
}

/// Large heading whose last words take the accent colour.
class Headline extends StatelessWidget {
  final String plain;
  final String accent;
  final Color? color;
  const Headline(this.plain, [this.accent = '', this.color]) : super(key: null);

  @override
  Widget build(BuildContext context) => Semantics(
        header: true,
        child: Text.rich(
          TextSpan(text: plain, children: [
            if (accent.isNotEmpty) TextSpan(text: ' $accent', style: TextStyle(color: color ?? context.c.accent)),
          ]),
          style: const TextStyle(fontSize: 27, height: 1.25, fontWeight: FontWeight.w500, letterSpacing: -.3),
        ),
      );
}

class SectionTitle extends StatelessWidget {
  final String text;
  const SectionTitle(this.text, {super.key});
  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(top: 26, bottom: 10),
        child: Semantics(header: true, child: Text(text, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600))),
      );
}

class Muted extends StatelessWidget {
  final String text;
  const Muted(this.text, {super.key});
  @override
  Widget build(BuildContext context) => Text(text, style: TextStyle(color: context.c.textSecondary, height: 1.5, fontSize: 14));
}

/// Quiet note with a gold edge.
class NoteStrip extends StatelessWidget {
  final String text;
  const NoteStrip(this.text, {super.key});

  @override
  Widget build(BuildContext context) => Container(
        width: double.infinity,
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
        decoration: BoxDecoration(
          color: context.c.readySurface,
          border: BorderDirectional(start: BorderSide(color: context.c.accent, width: 2)),
        ),
        child: Text(text, style: TextStyle(color: context.c.textSecondary, fontSize: 13, height: 1.5)),
      );
}

// ---------- Surfaces and rows ----------

class SterzoCard extends StatelessWidget {
  final Widget child;
  final VoidCallback? onTap;
  final EdgeInsetsGeometry padding;
  final Color? color;
  final Color? border;
  const SterzoCard({super.key, required this.child, this.onTap, this.padding = const EdgeInsets.all(16), this.color, this.border});

  @override
  Widget build(BuildContext context) {
    final shape = RoundedRectangleBorder(
      borderRadius: BorderRadius.circular(radius),
      side: BorderSide(color: border ?? context.c.border.withValues(alpha: .8), width: border == null ? .8 : 1.2),
    );
    return Material(
      color: color ?? context.c.surface,
      shape: shape,
      clipBehavior: Clip.antiAlias,
      child: InkWell(onTap: onTap, child: Padding(padding: padding, child: child)),
    );
  }
}

/// Icon, title, detail and a chevron, with a divider below.
class RowItem extends StatelessWidget {
  final Object? icon;
  final String title;
  final String? subtitle;
  final Widget? trailing;
  final VoidCallback? onTap;
  final Color? iconColor;
  final bool divider;
  const RowItem({super.key, this.icon, required this.title, this.subtitle, this.trailing, this.onTap, this.iconColor, this.divider = true});

  @override
  Widget build(BuildContext context) {
    final c = context.c;
    return Material(
      type: MaterialType.transparency,
      child: InkWell(
        onTap: onTap,
        child: Container(
          constraints: const BoxConstraints(minHeight: 60),
          padding: const EdgeInsets.symmetric(vertical: 12),
          decoration: BoxDecoration(border: divider ? Border(bottom: BorderSide(color: c.border, width: .6)) : null),
          child: Row(
            children: [
              if (icon != null) ...[SizedBox(width: 30, child: Center(child: anyIcon(icon!, color: iconColor ?? c.accent))), const SizedBox(width: 14)],
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(title, style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600, height: 1.35)),
                    if (subtitle != null && subtitle!.isNotEmpty)
                      Padding(padding: const EdgeInsets.only(top: 2), child: Text(subtitle!, style: TextStyle(fontSize: 13, color: c.textSecondary, height: 1.4))),
                  ],
                ),
              ),
              if (trailing != null) ...[const SizedBox(width: 10), trailing!],
              if (onTap != null) ...[const SizedBox(width: 8), Chevron(color: iconColor ?? c.accent)],
            ],
          ),
        ),
      ),
    );
  }
}

/// Label on one side, value on the other. Rows without a value are left out.
class Facts extends StatelessWidget {
  final List<(String, String?)> rows;
  const Facts(this.rows, {super.key});

  @override
  Widget build(BuildContext context) {
    final c = context.c;
    return Column(
      children: [
        for (final (label, value) in rows)
          if (value != null && value.isNotEmpty)
            Container(
              padding: const EdgeInsets.symmetric(vertical: 13),
              decoration: BoxDecoration(border: Border(bottom: BorderSide(color: c.border, width: .6))),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Expanded(flex: 4, child: Text(label, style: TextStyle(color: c.textSecondary, fontSize: 14, height: 1.4))),
                  const SizedBox(width: 16),
                  Expanded(
                    flex: 6,
                    child: Text(isolate(value), textAlign: TextAlign.end, style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w600, height: 1.4)),
                  ),
                ],
              ),
            ),
      ],
    );
  }
}

enum Tone { good, wait, bad, calm }

class StatusChip extends StatelessWidget {
  final String text;
  final Tone tone;
  const StatusChip(this.text, {super.key, this.tone = Tone.calm});

  @override
  Widget build(BuildContext context) {
    final c = context.c;
    final (color, icon) = switch (tone) {
      Tone.good => (c.success, LucideIcons.check),
      Tone.wait => (c.warning, LucideIcons.clock),
      Tone.bad => (c.error, LucideIcons.circleAlert),
      Tone.calm => (c.textSecondary, LucideIcons.circleDot),
    };
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
      decoration: BoxDecoration(
        color: color.withValues(alpha: .08),
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: color.withValues(alpha: .55), width: .9),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icon, size: 13, color: color),
          const SizedBox(width: 5),
          Flexible(child: Text(text, style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: color, height: 1.2))),
        ],
      ),
    );
  }
}

/// One horizontal strip of choices.
class FilterStrip<T> extends StatelessWidget {
  final List<(T, String)> options;
  final T selected;
  final ValueChanged<T> onChanged;
  final bool pulse;
  const FilterStrip({super.key, required this.options, required this.selected, required this.onChanged, this.pulse = false});

  @override
  Widget build(BuildContext context) {
    final c = context.c;
    final tint = pulse ? c.pulseText : c.accent;
    return SingleChildScrollView(
      scrollDirection: Axis.horizontal,
      clipBehavior: Clip.none,
      child: Row(
        children: [
          for (final (value, label) in options)
            Padding(
              padding: const EdgeInsetsDirectional.only(end: 8),
              child: Semantics(
                selected: value == selected,
                button: true,
                child: InkWell(
                  borderRadius: BorderRadius.circular(24),
                  onTap: () => onChanged(value),
                  child: Padding(
                    padding: const EdgeInsets.symmetric(vertical: 5),
                    child: AnimatedContainer(
                      duration: const Duration(milliseconds: 160),
                      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 9),
                      decoration: BoxDecoration(
                        color: value == selected ? (pulse ? tint.withValues(alpha: .14) : c.accent) : Colors.transparent,
                        borderRadius: BorderRadius.circular(20),
                        border: Border.all(color: value == selected ? tint : c.border),
                      ),
                      child: Text(
                        label,
                        style: TextStyle(
                          fontSize: 13,
                          fontWeight: FontWeight.w600,
                          color: value != selected ? c.text : (pulse ? tint : Theme.of(context).colorScheme.onPrimary),
                        ),
                      ),
                    ),
                  ),
                ),
              ),
            ),
        ],
      ),
    );
  }
}

/// One large choice in a short list, with its own radio mark.
class ChoiceCard extends StatelessWidget {
  final Widget child;
  final bool selected;
  final VoidCallback onTap;
  final Color? tint;
  const ChoiceCard({super.key, required this.child, required this.selected, required this.onTap, this.tint});

  @override
  Widget build(BuildContext context) {
    final color = tint ?? context.c.accent;
    return Semantics(
      inMutuallyExclusiveGroup: true,
      checked: selected,
      child: SterzoCard(
        onTap: onTap,
        border: selected ? color : null,
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
        child: Row(
          children: [
            Expanded(child: child),
            const SizedBox(width: 12),
            Icon(selected ? LucideIcons.circleDot : LucideIcons.circle, size: 22, color: selected ? color : context.c.textMuted),
          ],
        ),
      ),
    );
  }
}

// ---------- Input ----------

class LabeledField extends StatelessWidget {
  final String label;
  final TextEditingController controller;
  final String? hint;
  final String? Function(String value)? validate;
  final TextInputType? keyboard;
  final int maxLines;
  final int? maxLength;
  final bool readOnly;
  final VoidCallback? onTap;
  final Widget? suffix;
  final bool obscure;
  final Iterable<String>? autofill;
  final TextInputAction? action;
  final ValueChanged<String>? onSubmitted;
  final bool forceLtr;

  const LabeledField({
    super.key,
    required this.label,
    required this.controller,
    this.hint,
    this.validate,
    this.keyboard,
    this.maxLines = 1,
    this.maxLength,
    this.readOnly = false,
    this.onTap,
    this.suffix,
    this.obscure = false,
    this.autofill,
    this.action,
    this.onSubmitted,
    this.forceLtr = false,
  });

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(bottom: 16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            ExcludeSemantics(child: Text(label, style: TextStyle(fontSize: 13, color: context.c.textSecondary))),
            const Gap(7),
            Semantics(
              label: label,
              child: TextFormField(
                controller: controller,
                validator: validate == null ? null : (v) => validate!(v ?? ''),
                autovalidateMode: AutovalidateMode.onUserInteraction,
                keyboardType: keyboard,
                maxLines: maxLines,
                minLines: maxLines > 1 ? 3 : 1,
                maxLength: maxLength,
                readOnly: readOnly,
                onTap: onTap,
                obscureText: obscure,
                autocorrect: !obscure && !forceLtr,
                enableSuggestions: !obscure,
                autofillHints: autofill,
                textInputAction: action,
                onFieldSubmitted: onSubmitted,
                textDirection: forceLtr ? TextDirection.ltr : null,
                textAlign: forceLtr && context.isAr ? TextAlign.right : TextAlign.start,
                style: const TextStyle(fontSize: 15),
                decoration: InputDecoration(hintText: hint, suffixIcon: suffix),
              ),
            ),
          ],
        ),
      );
}

enum ButtonLook { primary, outline, pulse, danger }

/// Runs one action at a time: shows progress, blocks repeat taps and reports failures.
class ActionButton extends StatefulWidget {
  final String label;
  final Future<void> Function()? onPressed;
  final ButtonLook look;
  final IconData? icon;
  const ActionButton(this.label, {super.key, required this.onPressed, this.look = ButtonLook.primary, this.icon});

  @override
  State<ActionButton> createState() => _ActionButtonState();
}

class _ActionButtonState extends State<ActionButton> {
  bool _busy = false;

  Future<void> _run() async {
    if (_busy) return;
    FocusManager.instance.primaryFocus?.unfocus();
    setState(() => _busy = true);
    try {
      await widget.onPressed!();
    } catch (e) {
      if (mounted) showError(context, e);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final c = context.c;
    final onPressed = widget.onPressed == null ? null : _run;
    final child = Row(
      mainAxisSize: MainAxisSize.min,
      mainAxisAlignment: MainAxisAlignment.center,
      children: [
        if (_busy) SterzoLoader(size: 24, color: widget.look == ButtonLook.primary ? Theme.of(context).colorScheme.onPrimary : null) else if (widget.icon != null) Icon(widget.icon, size: 19),
        if (_busy || widget.icon != null) const SizedBox(width: 10),
        Flexible(child: Text(widget.label, textAlign: TextAlign.center)),
      ],
    );
    OutlinedButton outlined(Color color) => OutlinedButton(
          onPressed: onPressed,
          style: OutlinedButton.styleFrom(foregroundColor: color, side: BorderSide(color: onPressed == null ? c.border : color)),
          child: child,
        );
    return Semantics(
      liveRegion: _busy,
      child: SizedBox(
        width: double.infinity,
        child: switch (widget.look) {
          ButtonLook.primary => FilledButton(onPressed: onPressed, child: child),
          ButtonLook.outline => outlined(c.accent),
          ButtonLook.pulse => outlined(c.pulseText),
          ButtonLook.danger => outlined(c.error),
        },
      ),
    );
  }
}

Future<bool> confirm(BuildContext context, {required String title, String? text, required String yes, required String no, bool danger = false}) async {
  final answer = await showDialog<bool>(
    context: context,
    builder: (context) => AlertDialog(
      title: Text(title, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w600)),
      content: text == null ? null : Text(text, style: TextStyle(color: context.c.textSecondary, height: 1.5)),
      actions: [
        TextButton(onPressed: () => Navigator.pop(context, false), child: Text(no)),
        TextButton(
          onPressed: () => Navigator.pop(context, true),
          child: Text(yes, style: TextStyle(color: danger ? context.c.error : null)),
        ),
      ],
    ),
  );
  return answer ?? false;
}

// ---------- Images ----------

class RemoteImage extends StatelessWidget {
  final String? url;
  final BoxFit fit;
  final Object fallback;
  final String? label;
  const RemoteImage(this.url, {super.key, this.fit = BoxFit.cover, this.fallback = LucideIcons.image, this.label});

  @override
  Widget build(BuildContext context) {
    final empty = ColoredBox(
      color: context.c.border.withValues(alpha: .25),
      child: Center(child: anyIcon(fallback, size: 28, color: context.c.textMuted)),
    );
    if (url == null) return empty;
    return Image.network(
      Api.fileUrl(url!),
      fit: fit,
      gaplessPlayback: true,
      semanticLabel: label,
      excludeFromSemantics: label == null,
      errorBuilder: (_, __, ___) => empty,
      frameBuilder: (_, child, frame, sync) => sync ? child : AnimatedOpacity(opacity: frame == null ? 0 : 1, duration: const Duration(milliseconds: 300), curve: Curves.easeOut, child: child),
    );
  }
}

String vehicleName(Map v) => '${v['make']} ${v['model']}';

/// "BMW M340i · 2024", kept left to right in Arabic.
String vehicleLine(Map? v) => v == null ? '' : ltr('${vehicleName(v)} · ${v['year']}');

class VehicleLine extends StatelessWidget {
  final Map? vehicle;
  const VehicleLine(this.vehicle, {super.key});

  @override
  Widget build(BuildContext context) =>
      vehicle == null ? const SizedBox.shrink() : Padding(padding: const EdgeInsets.only(bottom: 6), child: Text(vehicleLine(vehicle), style: TextStyle(fontSize: 14, color: context.c.textSecondary)));
}
