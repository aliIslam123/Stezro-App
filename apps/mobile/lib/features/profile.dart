import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import '../core/api.dart';
import '../core/format.dart';
import '../core/links.dart';
import '../core/state.dart';
import '../core/theme.dart';
import '../core/ui.dart';

class ProfileTab extends ConsumerWidget {
  const ProfileTab({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final user = ref.watch(sessionProvider).user;
    final count = user['vehicleCount'] as int? ?? 0;
    return SafeArea(
      bottom: false,
      child: ListView(
        padding: const EdgeInsets.fromLTRB(gutter, 18, gutter, 28),
        children: [
          Text(context.t('Profile', 'حسابي'), textAlign: TextAlign.center, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600)),
          const Gap(16),
          const Divider(),
          const Gap(22),
          Eyebrow(context.t('Your account', 'حسابك')),
          const Gap(4),
          Headline('${user['name'] ?? ''}'),
          const Gap(12),
          RowItem(icon: 'profile--user-details', title: context.t('Owner details', 'بيانات المالك'), subtitle: context.t('Personal and contact information', 'البيانات الشخصية والتواصل'), onTap: () => context.push('/profile/details')),
          RowItem(
            icon: 'profile--vehicles',
            title: context.t('My vehicles', 'سياراتي'),
            subtitle: context.t(count == 1 ? '1 authorized vehicle' : '$count authorized vehicles', count == 1 ? 'سيارة واحدة' : '$count سيارات'),
            onTap: () => context.push('/profile/vehicles'),
          ),
          RowItem(icon: 'booking--calendar', title: context.t('My requests & bookings', 'طلباتي وحجوزاتي'), subtitle: context.t('View active and past requests', 'النشطة والسابقة'), onTap: () => context.push('/requests')),
          if (user['privilegesEnabled'] == true)
            RowItem(icon: LucideIcons.gem, title: context.t('Owner Privileges', 'مزايا المالك'), subtitle: context.t('Points, rewards and vouchers', 'النقاط والمكافآت والقسائم'), onTap: () => context.push('/privileges')),
          RowItem(icon: 'profile--settings', title: context.t('Account settings', 'إعدادات الحساب'), subtitle: context.t('Security, language and appearance', 'الأمان واللغة والمظهر'), onTap: () => context.push('/profile/settings')),
          RowItem(icon: 'profile--notification-preferences', title: context.t('Notification preferences', 'تفضيلات الإشعارات'), subtitle: context.t('Choose what you receive', 'اختر ما يصلك'), onTap: () => context.push('/profile/notifications')),
          RowItem(icon: 'profile--support', title: context.t('Support', 'الدعم'), subtitle: context.t('Contact Sterzo', 'تواصل مع ستيرزو'), onTap: () => context.push('/support')),
          RowItem(icon: 'profile--privacy', title: context.t('Privacy & terms', 'الخصوصية والشروط'), subtitle: context.t('Account and privacy information', 'بيانات الحساب والخصوصية'), onTap: () => context.push('/profile/privacy')),
          const Gap(20),
          ActionButton(
            context.t('Log out', 'تسجيل الخروج'),
            look: ButtonLook.outline,
            onPressed: () async {
              final sure = await confirm(
                context,
                title: context.t('Log out of Sterzo?', 'تسجيل الخروج من ستيرزو؟'),
                text: context.t('You can sign in again with your username and password.', 'يمكنك الدخول مرة أخرى باسم المستخدم وكلمة المرور.'),
                yes: context.t('Log out', 'تسجيل الخروج'),
                no: context.t('Stay signed in', 'البقاء'),
              );
              if (sure) await ref.read(sessionProvider.notifier).signOut();
            },
          ),
        ],
      ),
    );
  }
}

class DetailsPage extends ConsumerStatefulWidget {
  const DetailsPage({super.key});
  @override
  ConsumerState<DetailsPage> createState() => _DetailsPageState();
}

class _DetailsPageState extends ConsumerState<DetailsPage> {
  final _form = GlobalKey<FormState>();
  late final Json _user = ref.read(sessionProvider).user;
  late final _name = TextEditingController(text: '${_user['name'] ?? ''}');
  late final _phone = TextEditingController(text: '${_user['phone'] ?? ''}');
  late final _email = TextEditingController(text: '${_user['email'] ?? ''}');

  @override
  void dispose() {
    for (final c in [_name, _phone, _email]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _save() async {
    if (!_form.currentState!.validate()) return;
    await ref.read(sessionProvider.notifier).update({
      'name': _name.text.trim(),
      if (_phone.text.trim().isNotEmpty) 'phone': _phone.text.trim(),
      if (_email.text.trim().isNotEmpty) 'email': _email.text.trim(),
    });
    if (mounted) toast(context, context.t('Saved.', 'تم الحفظ.'));
  }

  @override
  Widget build(BuildContext context) => SterzoPage(
        title: context.t('Owner details', 'بيانات المالك'),
        tab: 4,
        children: [
          Headline(context.t('Your details.', 'بياناتك.')),
          const Gap(18),
          Form(
            key: _form,
            child: Column(
              children: [
                LabeledField(label: context.t('Full name', 'الاسم بالكامل'), controller: _name, autofill: const [AutofillHints.name], validate: (v) => v.trim().length < 2 ? context.t('Required', 'مطلوب') : null),
                LabeledField(label: context.t('Username (managed by Sterzo)', 'اسم المستخدم (تديره ستيرزو)'), controller: TextEditingController(text: '${_user['username'] ?? ''}'), readOnly: true, forceLtr: true),
                LabeledField(label: context.t('Mobile number', 'رقم الموبايل'), hint: '+20', controller: _phone, keyboard: TextInputType.phone, autofill: const [AutofillHints.telephoneNumber], forceLtr: true),
                LabeledField(
                  label: context.t('Email address', 'البريد الإلكتروني'),
                  controller: _email,
                  keyboard: TextInputType.emailAddress,
                  autofill: const [AutofillHints.email],
                  forceLtr: true,
                  validate: (v) => v.trim().isEmpty || RegExp(r'^\S+@\S+\.\S+$').hasMatch(v.trim()) ? null : context.t('Check the email address', 'تأكد من البريد الإلكتروني'),
                ),
              ],
            ),
          ),
          ActionButton(context.t('Save changes', 'حفظ التغييرات'), onPressed: _save),
          const Gap(16),
          NoteStrip(context.t('Partners see your name and number only for a request you send them.', 'يرى الشركاء اسمك ورقمك فقط عند إرسال طلب لهم.')),
        ],
      );
}

class VehiclesPage extends ConsumerWidget {
  const VehiclesPage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final selected = ref.watch(vehicleProvider)?['id'];
    return SterzoPage(
      title: context.t('My vehicles', 'سياراتي'),
      tab: 4,
      onRefresh: () => ref.refresh(dataProvider('/garage').future),
      children: [
        Headline(context.t('Your vehicles.', 'سياراتك.')),
        const Gap(6),
        Muted(context.t('Only vehicles linked to your authorized ownership appear here.', 'تظهر هنا السيارات المرتبطة بملكيتك المعتمدة فقط.')),
        const Gap(18),
        ...loaded(context, ref.watch(dataProvider('/garage')), () => ref.invalidate(dataProvider('/garage')), (d) {
          final vehicles = (d['vehicles'] as List).cast<Map>();
          return [
            if (vehicles.isEmpty) EmptyState(icon: 'profile--vehicles', title: context.t('No vehicle is linked yet.', 'لا توجد سيارة مرتبطة بعد.'), action: context.t('Contact support', 'تواصل مع الدعم'), onAction: () => context.push('/support')),
            for (final v in vehicles)
              Padding(
                padding: const EdgeInsets.only(bottom: 16),
                child: SterzoCard(
                  padding: EdgeInsets.zero,
                  border: v['id'] == selected && vehicles.length > 1 ? context.c.accent : null,
                  onTap: () {
                    ref.read(selectedVehicleProvider.notifier).state = v['id'] as String;
                    context.go('/garage');
                  },
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      AspectRatio(aspectRatio: 1.9, child: RemoteImage((v['photos'] as List).cast<Map>().firstOrNull?['url'] as String?, fallback: 'garage--vehicle')),
                      Padding(
                        padding: const EdgeInsets.all(16),
                        child: Row(
                          children: [
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(vehicleLine(v), style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600)),
                                  const Gap(3),
                                  Text(ltr('${v['sterzoId']}'), style: TextStyle(color: context.c.accent, fontSize: 13)),
                                ],
                              ),
                            ),
                            Text(context.t('Open Garage', 'افتح الجراج'), style: TextStyle(color: context.c.accent, fontWeight: FontWeight.w600)),
                            const SizedBox(width: 4),
                            const Chevron(),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            NoteStrip(context.t('Vehicle access is managed by Sterzo.', 'ربط السيارات تديره ستيرزو.')),
          ];
        }),
      ],
    );
  }
}

class SettingsPage extends ConsumerWidget {
  const SettingsPage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final theme = switch (ref.watch(themeModeProvider)) {
      ThemeMode.dark => context.t('Dark', 'داكن'),
      ThemeMode.light => context.t('Light', 'فاتح'),
      ThemeMode.system => context.t('System', 'حسب الجهاز'),
    };
    return SterzoPage(
      title: context.t('Account settings', 'إعدادات الحساب'),
      tab: 4,
      children: [
        Headline(context.t('Make it your own.', 'اضبطه على طريقتك.')),
        const Gap(12),
        RowItem(icon: LucideIcons.keyRound, title: context.t('Change password', 'تغيير كلمة المرور'), subtitle: context.t('Update your sign-in credentials', 'تحديث بيانات الدخول'), onTap: () => context.push('/profile/password')),
        RowItem(icon: LucideIcons.languages, title: context.t('Language', 'اللغة'), subtitle: context.isAr ? 'العربية' : 'English', onTap: () => context.push('/profile/language')),
        RowItem(icon: LucideIcons.sunMoon, title: context.t('Appearance', 'المظهر'), subtitle: theme, onTap: () => context.push('/profile/appearance')),
        RowItem(icon: 'profile--user-details', title: context.t('Manage account', 'إدارة الحساب'), subtitle: context.t('Closure or deletion requests', 'طلب إغلاق الحساب أو حذفه'), onTap: () => context.push('/profile/account')),
      ],
    );
  }
}

/// Applies at once on this device, and is remembered for the account.
void _remember(WidgetRef ref, Json fields) => ref.read(sessionProvider.notifier).update(fields).catchError((_) {});

class LanguagePage extends ConsumerWidget {
  const LanguagePage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) => SterzoPage(
        title: context.t('Language', 'اللغة'),
        tab: 4,
        children: [
          Headline(context.t('Choose your language.', 'اختر لغتك.')),
          const Gap(18),
          for (final (code, label) in const [('en', 'English'), ('ar', 'العربية')])
            Padding(
              padding: const EdgeInsets.only(bottom: 10),
              child: ChoiceCard(
                selected: Localizations.localeOf(context).languageCode == code,
                onTap: () {
                  ref.read(localeProvider.notifier).set(Locale(code));
                  _remember(ref, {'preferredLocale': code});
                },
                child: Text(label, style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600)),
              ),
            ),
        ],
      );
}

class AppearancePage extends ConsumerWidget {
  const AppearancePage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) => SterzoPage(
        title: context.t('Appearance', 'المظهر'),
        tab: 4,
        children: [
          Headline(context.t('Choose your appearance.', 'اختر المظهر.')),
          const Gap(18),
          for (final (mode, label) in [
            (ThemeMode.system, context.t('Follow system', 'حسب إعداد الجهاز')),
            (ThemeMode.dark, context.t('Dark mode', 'الوضع الداكن')),
            (ThemeMode.light, context.t('Light mode', 'الوضع الفاتح')),
          ])
            Padding(
              padding: const EdgeInsets.only(bottom: 10),
              child: ChoiceCard(
                selected: ref.watch(themeModeProvider) == mode,
                onTap: () {
                  ref.read(themeModeProvider.notifier).set(mode);
                  _remember(ref, {'preferredTheme': mode.name});
                },
                child: Text(label, style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600)),
              ),
            ),
        ],
      );
}

class NotificationPrefsPage extends ConsumerStatefulWidget {
  const NotificationPrefsPage({super.key});
  @override
  ConsumerState<NotificationPrefsPage> createState() => _NotificationPrefsPageState();
}

class _NotificationPrefsPageState extends ConsumerState<NotificationPrefsPage> {
  late final _prefs = Json.from(ref.read(sessionProvider).user['notificationPrefs'] as Map? ?? const {});

  @override
  Widget build(BuildContext context) => SterzoPage(
        title: context.t('Notifications', 'الإشعارات'),
        tab: 4,
        children: [
          Headline(context.t('Stay informed.', 'ابقَ على اطلاع.')),
          const Gap(6),
          Muted(context.t('Choose the updates that matter to you.', 'اختر التحديثات التي تهمك.')),
          const Gap(18),
          for (final (key, label) in [
            ('maintenance', context.t('Maintenance reminders', 'تذكيرات الصيانة')),
            ('mileage', context.t('Mileage & check-ins', 'تحديث العداد')),
            ('coverage', context.t('Warranty & expiry updates', 'الضمان وتواريخ الانتهاء')),
            ('pulse', context.t('Pulse ownership updates', 'تحديثات الملكية')),
          ])
            Padding(
              padding: const EdgeInsets.only(bottom: 10),
              child: SterzoCard(
                padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
                onTap: () => setState(() => _prefs[key] = _prefs[key] == false),
                child: Row(
                  children: [
                    Expanded(child: Text(label, style: const TextStyle(fontSize: 14.5, fontWeight: FontWeight.w600))),
                    Switch(value: _prefs[key] != false, onChanged: (v) => setState(() => _prefs[key] = v)),
                  ],
                ),
              ),
            ),
          const Gap(8),
          ActionButton(
            context.t('Save preferences', 'حفظ التفضيلات'),
            onPressed: () async {
              await ref.read(sessionProvider.notifier).update({
                'notificationPrefs': {for (final k in const ['maintenance', 'mileage', 'coverage', 'pulse']) k: _prefs[k] != false},
              });
              if (context.mounted) toast(context, context.t('Saved.', 'تم الحفظ.'));
            },
          ),
          const Gap(16),
          NoteStrip(context.t('Account messages and updates on your open requests always stay in the app.', 'رسائل الحساب وتحديثات طلباتك المفتوحة تظل موجودة في التطبيق دائمًا.')),
        ],
      );
}

// ---------- Support ----------

class SupportPage extends ConsumerWidget {
  final bool signedIn;
  const SupportPage({super.key, this.signedIn = true});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final requests = !signedIn ? const <Map>[] : (ref.watch(dataProvider('/support/requests')).valueOrNull?['items'] as List?)?.cast<Map>() ?? const [];
    return SterzoPage(
      title: context.t('Support', 'الدعم'),
      tab: signedIn ? 4 : null,
      children: [
        Headline(context.t("We're here to help.", 'نحن هنا لمساعدتك.')),
        const Gap(6),
        Muted(context.t('Contact Sterzo for account or ownership support.', 'تواصل مع ستيرزو بخصوص الحساب أو الملكية.')),
        const Gap(12),
        ...loaded(context, ref.watch(dataProvider('/support/info')), () => ref.invalidate(dataProvider('/support/info')), (d) {
          final phone = '${d['supportPhone'] ?? ''}';
          final whatsapp = '${d['supportWhatsapp'] ?? ''}';
          final email = '${d['supportEmail'] ?? ''}';
          return [
            if (phone.isNotEmpty) RowItem(icon: LucideIcons.phone, title: context.t('Call Sterzo', 'اتصل بستيرزو'), subtitle: ltr(phone), onTap: () => callNumber(context, phone)),
            if (whatsapp.isNotEmpty) RowItem(icon: LucideIcons.messageCircle, title: context.t('WhatsApp', 'واتساب'), subtitle: ltr(whatsapp), onTap: () => openWhatsApp(context, whatsapp)),
            if (email.isNotEmpty) RowItem(icon: LucideIcons.mail, title: context.t('Email', 'البريد الإلكتروني'), subtitle: ltr(email), onTap: () => sendEmail(context, email)),
            if (!signedIn && phone.isEmpty && whatsapp.isEmpty && email.isEmpty)
              NoteStrip(context.t('Contact the Sterzo team member who handed over your vehicle.', 'تواصل مع مسؤول ستيرزو الذي سلّمك السيارة.')),
          ];
        }),
        if (signedIn) ...[
          RowItem(icon: 'booking--calendar', title: context.t('My requests & bookings', 'طلباتي وحجوزاتي'), subtitle: context.t('Check a service request', 'متابعة طلب خدمة'), onTap: () => context.push('/requests')),
          const Gap(24),
          const _SupportForm(),
          if (requests.isNotEmpty) SectionTitle(context.t('Your messages', 'رسائلك')),
          for (final r in requests) _SupportRow(r: r),
          const Gap(18),
          NoteStrip(context.t('Roadside assistance is requested from Access. Sterzo is not an emergency authority.', 'طلب المساعدة على الطريق من قسم الخدمات. ستيرزو ليست جهة طوارئ.')),
        ],
      ],
    );
  }
}

class _SupportRow extends StatelessWidget {
  final Map r;
  const _SupportRow({required this.r});

  @override
  Widget build(BuildContext context) {
    final open = r['status'] == 'OPEN' || r['status'] == 'IN_PROGRESS';
    final title = switch (r['type']) {
      'CLOSURE' => context.t('Account closure', 'إغلاق الحساب'),
      'DELETION' => context.t('Account deletion', 'حذف الحساب'),
      'COVERAGE_UPDATE' => context.t('Coverage update', 'تحديث التغطية'),
      'RECOVERY' => context.t('Account recovery', 'استرجاع الحساب'),
      _ => context.t('Support message', 'رسالة دعم'),
    };
    return Container(
      padding: const EdgeInsets.symmetric(vertical: 14),
      decoration: BoxDecoration(border: Border(bottom: BorderSide(color: context.c.border, width: .6))),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(child: Text(title, style: const TextStyle(fontWeight: FontWeight.w600))),
              StatusChip(open ? context.t('Open', 'مفتوحة') : context.t('Answered', 'تم الرد'), tone: open ? Tone.wait : Tone.good),
            ],
          ),
          const Gap(4),
          Text('${ltr('${r['reference']}')} · ${context.date(r['createdAt'])}', style: TextStyle(fontSize: 12.5, color: context.c.textMuted)),
          if ('${r['message'] ?? ''}'.isNotEmpty) ...[const Gap(6), Muted('${r['message']}'.split('\n[file]').first)],
          if ('${r['adminNote'] ?? ''}'.isNotEmpty) ...[const Gap(10), NoteStrip('${context.t('Sterzo', 'ستيرزو')}: ${r['adminNote']}')],
        ],
      ),
    );
  }
}

class _SupportForm extends ConsumerStatefulWidget {
  const _SupportForm();
  @override
  ConsumerState<_SupportForm> createState() => _SupportFormState();
}

class _SupportFormState extends ConsumerState<_SupportForm> {
  final _message = TextEditingController();

  @override
  void dispose() {
    _message.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Column(
        children: [
          LabeledField(label: context.t('Send a message', 'أرسل رسالة'), hint: context.t('How can we help?', 'كيف نساعدك؟'), controller: _message, maxLines: 5, maxLength: 2000),
          ActionButton(
            context.t('Send', 'إرسال'),
            onPressed: () async {
              if (_message.text.trim().length < 5) {
                toast(context, context.t('Write a few words first.', 'اكتب بضع كلمات أولًا.'));
                return;
              }
              await ref.read(apiProvider).post('/support/requests', {'type': 'SUPPORT', 'message': _message.text.trim()});
              _message.clear();
              ref.invalidate(dataProvider('/support/requests'));
              if (context.mounted) toast(context, context.t('Sent. The reply appears here.', 'تم الإرسال. سيظهر الرد هنا.'));
            },
          ),
        ],
      );
}

// ---------- Privacy and account ----------

class PrivacyPage extends StatelessWidget {
  const PrivacyPage({super.key});

  @override
  Widget build(BuildContext context) => SterzoPage(
        title: context.t('Privacy & terms', 'الخصوصية والشروط'),
        tab: 4,
        children: [
          Headline(context.t('Your account & privacy.', 'حسابك وخصوصيتك.')),
          const Gap(12),
          RowItem(icon: 'profile--privacy', title: context.t('Privacy policy', 'سياسة الخصوصية'), subtitle: context.t('Read the current published policy', 'اقرأ السياسة الحالية المنشورة'), onTap: () => context.push('/profile/privacy/policy')),
          RowItem(icon: 'profile--terms', title: context.t('Terms of use', 'شروط الاستخدام'), subtitle: context.t('Read the current published terms', 'اقرأ الشروط الحالية المنشورة'), onTap: () => context.push('/profile/privacy/terms')),
          RowItem(icon: 'profile--user-details', title: context.t('Manage account', 'إدارة الحساب'), subtitle: context.t('Request closure or deletion', 'طلب الإغلاق أو الحذف'), onTap: () => context.push('/profile/account')),
        ],
      );
}

class LegalPage extends ConsumerWidget {
  final bool terms;
  const LegalPage({super.key, required this.terms});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final title = terms ? context.t('Terms of use', 'شروط الاستخدام') : context.t('Privacy policy', 'سياسة الخصوصية');
    return SterzoPage(
      title: title,
      tab: 4,
      children: loaded(context, ref.watch(dataProvider('/support/info')), () => ref.invalidate(dataProvider('/support/info')), (d) {
        final text = terms ? context.pick(d['termsOfUse'], d['termsOfUseAr']) : context.pick(d['privacyPolicy'], d['privacyPolicyAr']);
        return [
          Headline(title),
          const Gap(16),
          if (text.isEmpty)
            EmptyState(icon: 'profile--terms', title: context.t('This document has not been published yet.', 'لم يُنشر هذا المستند بعد.'), action: context.t('Ask Sterzo', 'اسأل ستيرزو'), onAction: () => context.push('/support'))
          else
            SelectableText(text, style: const TextStyle(fontSize: 15, height: 1.7)),
        ];
      }),
    );
  }
}

class ManageAccountPage extends ConsumerStatefulWidget {
  const ManageAccountPage({super.key});
  @override
  ConsumerState<ManageAccountPage> createState() => _ManageAccountPageState();
}

class _ManageAccountPageState extends ConsumerState<ManageAccountPage> {
  final _reason = TextEditingController();
  String _type = 'CLOSURE';

  @override
  void dispose() {
    _reason.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final sure = await confirm(
      context,
      title: context.t('Send this request?', 'إرسال هذا الطلب؟'),
      text: context.t('Sterzo will review it and contact you. Nothing changes until then.', 'ستراجعه ستيرزو وتتواصل معك. لن يتغير شيء قبل ذلك.'),
      yes: context.t('Send request', 'إرسال الطلب'),
      no: context.t('Keep my account', 'الإبقاء على حسابي'),
      danger: true,
    );
    if (!sure) return;
    final res = await ref.read(apiProvider).post('/support/requests', {'type': _type, 'message': _reason.text.trim()});
    ref.invalidate(dataProvider('/support/requests'));
    if (!mounted) return;
    toast(context, '${context.t('Request received', 'تم استلام الطلب')} ${ltr('${res['reference']}')}');
    goBack(context, 4);
  }

  @override
  Widget build(BuildContext context) => SterzoPage(
        title: context.t('Manage account', 'إدارة الحساب'),
        tab: 4,
        children: [
          Headline(context.t('Manage your account.', 'إدارة حسابك.')),
          const Gap(6),
          Muted(context.t('Request closure or deletion of your account.', 'اطلب إغلاق حسابك أو حذفه.')),
          const Gap(18),
          for (final (type, label) in [('CLOSURE', context.t('Account closure', 'إغلاق الحساب')), ('DELETION', context.t('Account deletion', 'حذف الحساب'))])
            Padding(
              padding: const EdgeInsets.only(bottom: 10),
              child: ChoiceCard(selected: _type == type, onTap: () => setState(() => _type = type), child: Text(label, style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600))),
            ),
          const Gap(6),
          NoteStrip(context.t(
            "Your request will be reviewed. Closing an account is separate from transferring the vehicle or removing the vehicle's historical record.",
            'ستتم مراجعة طلبك. إغلاق الحساب يختلف عن نقل ملكية السيارة أو حذف سجلها التاريخي.',
          )),
          const Gap(18),
          LabeledField(label: context.t('Reason (optional)', 'السبب (اختياري)'), controller: _reason, maxLines: 3, maxLength: 1000),
          ActionButton(context.t('Submit request', 'إرسال الطلب'), onPressed: _submit),
          const Gap(10),
          ActionButton(context.t('Keep my account', 'الإبقاء على حسابي'), look: ButtonLook.outline, onPressed: () async => goBack(context, 4)),
        ],
      );
}
