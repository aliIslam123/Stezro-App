import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import '../core/api.dart';
import '../core/format.dart';
import '../core/labels.dart';
import '../core/state.dart';
import '../core/theme.dart';
import '../core/ui.dart';
import 'attachments.dart';
import 'mileage_field.dart';

/// Points from verified invoices, and what they can be exchanged for.
class PrivilegesPage extends ConsumerStatefulWidget {
  const PrivilegesPage({super.key});
  @override
  ConsumerState<PrivilegesPage> createState() => _PrivilegesPageState();
}

class _PrivilegesPageState extends ConsumerState<PrivilegesPage> {
  String _tab = 'REWARDS';

  @override
  Widget build(BuildContext context) {
    const path = '/loyalty/summary';
    return SterzoPage(
      title: context.t('Owner Privileges', 'مزايا المالك'),
      icon: LucideIcons.gem,
      tab: 4,
      onRefresh: () async {
        ref.invalidate(dataProvider('/rewards'));
        ref.invalidate(dataProvider('/invoices'));
        ref.invalidate(dataProvider(path));
        await ref.read(dataProvider(path).future);
      },
      children: loaded(context, ref.watch(dataProvider(path)), () => ref.invalidate(dataProvider(path)), _content),
    );
  }

  List<Widget> _content(Json d) {
    final balance = d['pointsBalance'] as num;
    final pending = d['pendingPoints'] as num;
    final rate = d['pointsPer100Egp'] as num;
    return [
      Container(
        padding: const EdgeInsets.all(20),
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(16),
          border: Border.all(color: context.c.accent.withValues(alpha: .7)),
          gradient: LinearGradient(
            begin: Alignment.topLeft,
            end: Alignment.bottomRight,
            colors: context.isDark ? const [Color(0xFF201D17), Color(0xFF0B0E0F)] : const [Color(0xFFFFFDF8), Color(0xFFEFE4D0)],
          ),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Eyebrow(context.t('Your balance', 'رصيدك')),
            const Gap(4),
            Row(
              crossAxisAlignment: CrossAxisAlignment.baseline,
              textBaseline: TextBaseline.alphabetic,
              children: [Text(number(balance), style: const TextStyle(fontSize: 40, height: 1.1)), const SizedBox(width: 8), Text(context.t('points', 'نقطة'), style: TextStyle(color: context.c.textSecondary))],
            ),
            const Gap(8),
            Muted(context.t('Worth ${context.egp(balance)} with Sterzo partners.', 'تساوي ${context.egp(balance)} لدى شركاء ستيرزو.')),
            if (pending > 0) ...[const Gap(4), Muted(context.t('${number(pending)} more waiting for invoice review.', '${number(pending)} نقطة إضافية في انتظار مراجعة الفواتير.'))],
          ],
        ),
      ),
      const Gap(12),
      Muted(context.t('You earn $rate points for every EGP 100 on a verified invoice. One point equals one pound.', 'تكسب $rate نقطة عن كل 100 جنيه في فاتورة تم التحقق منها. النقطة بجنيه.')),
      const Gap(16),
      ActionButton(context.t('Add an invoice', 'أضف فاتورة'), look: ButtonLook.outline, icon: LucideIcons.receipt, onPressed: () async => context.push('/privileges/invoice')),
      const Gap(16),
      FilterStrip(
        options: [
          ('REWARDS', context.t('Rewards', 'المكافآت')),
          ('VOUCHERS', context.t('My vouchers', 'قسائمي')),
          ('HISTORY', context.t('History', 'الحركات')),
          ('INVOICES', context.t('Invoices', 'الفواتير')),
        ],
        selected: _tab,
        onChanged: (v) => setState(() => _tab = v),
      ),
      const Gap(12),
      ...switch (_tab) {
        'VOUCHERS' => _vouchers(d),
        'HISTORY' => _history(d),
        'INVOICES' => _invoices(),
        _ => _rewards(balance),
      },
    ];
  }

  List<Widget> _rewards(num balance) => loaded(context, ref.watch(dataProvider('/rewards')), () => ref.invalidate(dataProvider('/rewards')), (d) {
        final items = (d['items'] as List).cast<Map>();
        return [
          if (items.isEmpty) EmptyState(icon: LucideIcons.gift, title: context.t('No rewards are available now.', 'لا توجد مكافآت متاحة الآن.')),
          for (final r in items)
            Padding(
              padding: const EdgeInsets.only(bottom: 12),
              child: SterzoCard(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Expanded(child: Text(context.pick(r['name'], r['nameAr']), style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600))),
                        const SizedBox(width: 12),
                        Text('${number(r['pointsRequired'] as num)} ${context.t('pts', 'نقطة')}', style: TextStyle(color: context.c.accent, fontWeight: FontWeight.w700)),
                      ],
                    ),
                    const Gap(6),
                    Muted(context.pick(r['description'], r['descriptionAr'])),
                    const Gap(12),
                    ActionButton(
                      (r['pointsRequired'] as num) > balance
                          ? context.t('${number((r['pointsRequired'] as num) - balance)} points to go', 'باقي ${number((r['pointsRequired'] as num) - balance)} نقطة')
                          : context.t('Redeem', 'استبدال'),
                      onPressed: (r['pointsRequired'] as num) > balance || r['stockCount'] == 0 ? null : () => _redeem(r),
                    ),
                  ],
                ),
              ),
            ),
        ];
      });

  Future<void> _redeem(Map r) async {
    final sure = await confirm(
      context,
      title: context.t('Redeem this reward?', 'استبدال هذه المكافأة؟'),
      text: context.t(
        '${number(r['pointsRequired'] as num)} points will be used. The voucher is valid for ${r['validDays']} days.',
        'سيتم خصم ${number(r['pointsRequired'] as num)} نقطة. القسيمة صالحة لمدة ${context.days((r['validDays'] as num).toInt())}.',
      ),
      yes: context.t('Redeem', 'استبدال'),
      no: context.t('Not now', 'ليس الآن'),
    );
    if (!sure) return;
    await ref.read(apiProvider).post('/rewards/${r['id']}/redeem');
    ref.invalidate(dataProvider);
    if (mounted) setState(() => _tab = 'VOUCHERS');
  }

  List<Widget> _vouchers(Json d) {
    final items = (d['redemptions'] as List).cast<Map>();
    return [
      if (items.isEmpty) EmptyState(icon: LucideIcons.ticket, title: context.t('No vouchers yet.', 'لا توجد قسائم بعد.')),
      for (final v in items)
        Padding(
          padding: const EdgeInsets.only(bottom: 12),
          child: SterzoCard(
            border: v['code'] == null ? null : context.c.accent.withValues(alpha: .6),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Expanded(child: Text(context.pick(v['name'], v['nameAr']), style: const TextStyle(fontSize: 15.5, fontWeight: FontWeight.w600))),
                    switch (v['status']) {
                      'PENDING' => StatusChip(context.t('Ready to use', 'جاهزة للاستخدام'), tone: Tone.good),
                      'EXPIRED' => StatusChip(context.t('Expired', 'منتهية')),
                      'CANCELLED' => StatusChip(context.t('Cancelled', 'ملغاة')),
                      _ => StatusChip(context.t('Used', 'مستخدمة')),
                    },
                  ],
                ),
                if (v['code'] != null) ...[
                  const Gap(12),
                  InkWell(
                    onTap: () async {
                      await Clipboard.setData(ClipboardData(text: '${v['code']}'));
                      if (mounted) toast(context, context.t('Code copied', 'تم نسخ الكود'));
                    },
                    child: Row(
                      children: [
                        Expanded(
                          child: FittedBox(
                            fit: BoxFit.scaleDown,
                            alignment: AlignmentDirectional.centerStart,
                            child: Text(ltr('${v['code']}'), style: TextStyle(fontSize: 23, letterSpacing: 2, color: context.c.accent, fontWeight: FontWeight.w600)),
                          ),
                        ),
                        const SizedBox(width: 10),
                        Icon(LucideIcons.copy, size: 18, color: context.c.textSecondary, semanticLabel: context.t('Copy', 'نسخ')),
                      ],
                    ),
                  ),
                  const Gap(6),
                  Muted('${context.t('Show this code to the partner. Valid until', 'اعرض هذا الكود على الشريك. صالحة حتى')} ${context.date(v['expiresAt'])}'),
                ],
              ],
            ),
          ),
        ),
    ];
  }

  List<Widget> _history(Json d) {
    final items = (d['ledger'] as List).cast<Map>();
    return [
      if (items.isEmpty) EmptyState(icon: LucideIcons.history, title: context.t('No movements yet.', 'لا توجد حركات بعد.')),
      for (final l in items)
        RowItem(
          title: '${l['reason'] ?? context.t('Points', 'نقاط')}',
          subtitle: context.date(l['createdAt']),
          trailing: Text(
            ltr('${(l['points'] as num) > 0 ? '+' : ''}${number(l['points'] as num)}'),
            style: TextStyle(fontSize: 16, fontWeight: FontWeight.w600, color: (l['points'] as num) > 0 ? context.c.success : context.c.textSecondary),
          ),
        ),
    ];
  }

  List<Widget> _invoices() => loaded(context, ref.watch(dataProvider('/invoices')), () => ref.invalidate(dataProvider('/invoices')), (d) {
        final items = (d['items'] as List).cast<Map>();
        return [
          if (items.isEmpty) EmptyState(icon: LucideIcons.receipt, title: context.t('No invoices yet.', 'لا توجد فواتير بعد.')),
          for (final i in items)
            Builder(builder: (context) {
              final (label, tone) = context.invoiceState(i['verificationStatus'] as String);
              final reason = (i['reviews'] as List? ?? const []).whereType<Map>().map((r) => r['reason']).whereType<String>().where((r) => r.isNotEmpty).firstOrNull;
              return Container(
                padding: const EdgeInsets.symmetric(vertical: 14),
                decoration: BoxDecoration(border: Border(bottom: BorderSide(color: context.c.border, width: .6))),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Expanded(child: Text('${i['providerName']}', style: const TextStyle(fontWeight: FontWeight.w600))),
                        Text(context.egp(i['amountEgp'] as num), style: const TextStyle(fontWeight: FontWeight.w600)),
                      ],
                    ),
                    const Gap(3),
                    Text('${ltr('${i['invoiceNumber']}')} · ${context.date(i['invoiceDate'])}', style: TextStyle(fontSize: 13, color: context.c.textSecondary)),
                    const Gap(8),
                    StatusChip(label, tone: tone),
                    if (reason != null && tone == Tone.bad) ...[const Gap(6), Muted(reason)],
                  ],
                ),
              );
            }),
        ];
      });
}

class AddInvoicePage extends ConsumerStatefulWidget {
  const AddInvoicePage({super.key});
  @override
  ConsumerState<AddInvoicePage> createState() => _AddInvoicePageState();
}

class _AddInvoicePageState extends ConsumerState<AddInvoicePage> {
  final _form = GlobalKey<FormState>();
  final _provider = TextEditingController();
  final _numberField = TextEditingController();
  final _amount = TextEditingController();
  final _file = Attachments(allowPdf: true);
  DateTime _date = DateTime.now();
  String _category = 'SERVICE_BAY';

  @override
  void dispose() {
    for (final c in [_provider, _numberField, _amount]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _send(String vehicleId) async {
    if (!_form.currentState!.validate()) return;
    if (_file.isEmpty) {
      toast(context, context.t('Attach the invoice first.', 'أرفق الفاتورة أولًا.'));
      return;
    }
    final api = ref.read(apiProvider);
    final paths = await _file.upload(api);
    await api.post('/invoices', {
      'vehicleId': vehicleId,
      'providerName': _provider.text.trim(),
      'invoiceNumber': _numberField.text.trim(),
      'invoiceDate': _date.toIso8601String(),
      'amountEgp': parseWhole(_amount.text),
      'serviceCategory': _category,
      'filePath': paths.first,
    });
    ref.invalidate(dataProvider);
    if (!mounted) return;
    toast(context, context.t('Sent. Points are added after review.', 'تم الإرسال. تُضاف النقاط بعد المراجعة.'));
    goBack(context, 4);
  }

  @override
  Widget build(BuildContext context) {
    final vehicle = ref.watch(vehicleProvider);
    String? required(String v) => v.trim().isEmpty ? context.t('Required', 'مطلوب') : null;
    return SterzoPage(
      title: context.t('Add an invoice', 'أضف فاتورة'),
      icon: LucideIcons.receipt,
      tab: 4,
      children: [
        VehicleLine(vehicle),
        Headline(context.t('Add your', 'أضف'), context.t('invoice.', 'فاتورتك.')),
        const Gap(18),
        AttachmentPicker(attachments: _file, label: context.t('Attach the invoice', 'أرفق الفاتورة')),
        const Gap(18),
        Form(
          key: _form,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(context.t('Type', 'النوع'), style: TextStyle(fontSize: 13, color: context.c.textSecondary)),
              FilterStrip(
                options: [
                  ('SERVICE_BAY', context.t('Service', 'صيانة')),
                  ('DETAIL_BAY', context.t('Detailing', 'عناية وتلميع')),
                  ('PARTS_DESK', context.t('Parts', 'قطع غيار')),
                  ('ROADSIDE', context.t('Roadside', 'مساعدة طريق')),
                  ('ROAD_READY', context.t('Road Ready', 'تجهيز للطريق')),
                ],
                selected: _category,
                onChanged: (v) => setState(() => _category = v),
              ),
              const Gap(14),
              LabeledField(label: context.t('Provider', 'مقدم الخدمة'), controller: _provider, validate: (v) => v.trim().length < 2 ? context.t('Required', 'مطلوب') : null),
              LabeledField(label: context.t('Invoice number', 'رقم الفاتورة'), controller: _numberField, validate: required, forceLtr: true),
              LabeledField(
                label: context.t('Total (EGP)', 'الإجمالي (جنيه)'),
                controller: _amount,
                keyboard: TextInputType.number,
                forceLtr: true,
                validate: (v) => (parseWhole(v) ?? 0) > 0 ? null : context.t('Enter the total in whole pounds', 'اكتب الإجمالي بالجنيه بدون كسور'),
              ),
              DateField(label: context.t('Invoice date', 'تاريخ الفاتورة'), value: _date, last: DateTime.now(), onChanged: (d) => setState(() => _date = d)),
            ],
          ),
        ),
        ActionButton(context.t('Send for review', 'إرسال للمراجعة'), onPressed: vehicle == null ? null : () => _send(vehicle['id'] as String)),
        const Gap(14),
        NoteStrip(context.t('Each invoice counts once, after Sterzo verifies it.', 'تُحتسب كل فاتورة مرة واحدة بعد تحقق ستيرزو منها.')),
      ],
    );
  }
}
