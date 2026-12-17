import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import '../core/api.dart';
import '../core/format.dart';
import '../core/state.dart';
import '../core/theme.dart';
import '../core/ui.dart';

/// Quick mileage update, used wherever the owner may give a reading.
class MileageField extends ConsumerStatefulWidget {
  final String vehicleId;
  final bool pulse;
  const MileageField({super.key, required this.vehicleId, this.pulse = false});
  @override
  ConsumerState<MileageField> createState() => _MileageFieldState();
}

class _MileageFieldState extends ConsumerState<MileageField> {
  final _input = TextEditingController();
  String _key = Api.newKey();
  bool _busy = false;
  (String, bool)? _result;

  @override
  void dispose() {
    _input.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final value = parseWhole(_input.text);
    if (value == null || value < 1 || _busy) return;
    FocusScope.of(context).unfocus();
    setState(() => _busy = true);
    try {
      final res = await ref.read(apiProvider).post('/vehicles/${widget.vehicleId}/mileage', {'mileage': value, 'idempotencyKey': _key});
      _key = Api.newKey();
      _input.clear();
      ref.invalidate(dataProvider);
      if (!mounted) return;
      final accepted = res['status'] == 'ACCEPTED';
      _result = (
        accepted
            ? context.t('Mileage updated', 'تم تحديث العداد')
            : context.t(
                '${context.km(value)} does not match the last recorded reading. Sterzo will review it, and the recorded mileage stays as it is.',
                '${context.km(value)} لا تتفق مع آخر قراءة مسجلة. ستراجعها ستيرزو، وتبقى القراءة المسجلة كما هي.',
              ),
        accepted,
      );
    } catch (e) {
      // What was typed stays, ready to send again.
      if (mounted) showError(context, e);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final c = context.c;
    final tint = widget.pulse ? c.pulseText : c.accent;
    final ready = !_busy && (parseWhole(_input.text) ?? 0) > 0;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(children: [AppIcon('garage--mileage', size: 22, color: tint), const SizedBox(width: 10), Text(context.t('Update mileage', 'تحديث العداد'), style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600))]),
        const Gap(10),
        Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Expanded(
              child: TextField(
                controller: _input,
                keyboardType: TextInputType.number,
                textInputAction: TextInputAction.done,
                onChanged: (_) => setState(() => _result = null),
                onSubmitted: (_) => _submit(),
                decoration: InputDecoration(
                  hintText: context.t('Enter current mileage', 'اكتب قراءة العداد'),
                  suffixText: context.t('km', 'كم'),
                  errorText: _input.text.isNotEmpty && parseWhole(_input.text) == null ? context.t('Numbers only', 'أرقام فقط') : null,
                  focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(10), borderSide: BorderSide(color: tint, width: 1.6)),
                ),
              ),
            ),
            const SizedBox(width: 10),
            OutlinedButton(
              onPressed: ready ? _submit : null,
              style: OutlinedButton.styleFrom(foregroundColor: tint, side: BorderSide(color: ready ? tint : c.border)),
              child: _busy ? SizedBox.square(dimension: 18, child: CircularProgressIndicator(strokeWidth: 2, color: tint)) : Text(context.t('Submit', 'إرسال')),
            ),
          ],
        ),
        if (_result case (final text, final good)) ...[
          const Gap(10),
          Semantics(
            liveRegion: true,
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Icon(good ? LucideIcons.circleCheck : LucideIcons.clock, size: 18, color: good ? c.success : c.warning),
                const SizedBox(width: 8),
                Expanded(child: Text(text, style: TextStyle(fontSize: 13.5, height: 1.45, color: good ? c.success : c.warning))),
              ],
            ),
          ),
        ],
      ],
    );
  }
}

class DateField extends StatelessWidget {
  final String label;
  final DateTime? value;
  final DateTime? first, last;
  final ValueChanged<DateTime> onChanged;
  final VoidCallback? onClear;
  const DateField({super.key, required this.label, required this.value, required this.onChanged, this.first, this.last, this.onClear});

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(bottom: 16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(label, style: TextStyle(fontSize: 13, color: context.c.textSecondary)),
            const Gap(7),
            SterzoCard(
              padding: const EdgeInsetsDirectional.only(start: 14, end: 4),
              onTap: () async {
                final now = DateTime.now();
                final picked = await showDatePicker(
                  context: context,
                  initialDate: value ?? first ?? last ?? now,
                  firstDate: first ?? DateTime(now.year - 20),
                  lastDate: last ?? DateTime(now.year + 1, now.month, now.day),
                );
                if (picked != null) onChanged(picked);
              },
              child: SizedBox(
                height: 50,
                child: Row(
                  children: [
                    Icon(LucideIcons.calendar, size: 19, color: context.c.accent),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Text(value == null ? context.t('Choose a date', 'اختر التاريخ') : context.date(value), style: TextStyle(fontSize: 15, color: value == null ? context.c.textMuted : null)),
                    ),
                    if (value != null && onClear != null) IconButton(tooltip: context.t('Clear', 'مسح'), onPressed: onClear, icon: const Icon(LucideIcons.x, size: 18)),
                  ],
                ),
              ),
            ),
          ],
        ),
      );
}
