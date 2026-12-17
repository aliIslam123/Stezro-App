import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import '../core/state.dart';
import '../core/theme.dart';
import '../core/ui.dart';

/// Shown while the session is checked. It holds the same artwork as the native launch screen.
class StartPage extends ConsumerWidget {
  const StartPage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final unreachable = ref.watch(sessionProvider).status == SessionStatus.unreachable;
    return Scaffold(
      backgroundColor: SterzoColors.dark.background,
      body: Center(
        child: unreachable
            ? Theme(
                data: sterzoTheme(Brightness.dark, arabic: context.isAr),
                child: Builder(
                  builder: (context) => DefaultTextStyle.merge(
                    style: TextStyle(color: context.c.text),
                    child: EmptyState(
                      icon: LucideIcons.cloudOff,
                      title: context.t('We could not reach Sterzo.', 'تعذر الوصول إلى ستيرزو.'),
                      text: context.t('Your account is still signed in. Check your internet connection.', 'حسابك ما زال مسجلًا. تأكد من اتصال الإنترنت.'),
                      action: context.t('Try again', 'حاول مرة أخرى'),
                      onAction: () => ref.read(sessionProvider.notifier).restore(),
                    ),
                  ),
                ),
              )
            : Image.asset('assets/images/mark-gold.png', width: 120, semanticLabel: 'Sterzo Automobili'),
      ),
    );
  }
}

class _AuthBody extends StatelessWidget {
  final String title;
  final bool back;
  final String heading;
  final String? text;
  final List<Widget> children;
  const _AuthBody({required this.title, required this.heading, this.text, this.back = false, required this.children});

  @override
  Widget build(BuildContext context) => Scaffold(
        body: SafeArea(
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
                              onPressed: () => context.canPop() ? context.pop() : context.go('/sign-in'),
                              icon: const Chevron(back: true, size: 26),
                            )
                          : null,
                    ),
                    Expanded(child: Text(title, textAlign: TextAlign.center, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600))),
                    const SizedBox(width: 56, child: _LanguageButton()),
                  ],
                ),
              ),
              const Divider(indent: gutter, endIndent: gutter),
              Expanded(
                child: SingleChildScrollView(
                  keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
                  padding: const EdgeInsets.fromLTRB(gutter, 28, gutter, 32),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Center(child: BrandMark()),
                      const Gap(28),
                      Headline(heading),
                      if (text != null) ...[const Gap(8), Muted(text!)],
                      const Gap(24),
                      ...children,
                    ],
                  ),
                ),
              ),
            ],
          ),
        ),
      );
}

class _LanguageButton extends ConsumerWidget {
  const _LanguageButton();
  @override
  Widget build(BuildContext context, WidgetRef ref) => TextButton(
        onPressed: () => ref.read(localeProvider.notifier).set(Locale(context.isAr ? 'en' : 'ar')),
        child: Text(context.isAr ? 'EN' : 'ع', semanticsLabel: context.isAr ? 'English' : 'العربية'),
      );
}

class PasswordField extends StatefulWidget {
  final String label;
  final String hint;
  final TextEditingController controller;
  final String? Function(String)? validate;
  final bool isNew;
  final VoidCallback? onDone;
  const PasswordField({super.key, required this.label, required this.hint, required this.controller, this.validate, this.isNew = false, this.onDone});

  @override
  State<PasswordField> createState() => _PasswordFieldState();
}

class _PasswordFieldState extends State<PasswordField> {
  bool _hidden = true;

  @override
  Widget build(BuildContext context) => LabeledField(
        label: widget.label,
        hint: widget.hint,
        controller: widget.controller,
        obscure: _hidden,
        validate: widget.validate,
        keyboard: TextInputType.visiblePassword,
        autofill: [widget.isNew ? AutofillHints.newPassword : AutofillHints.password],
        action: widget.onDone == null ? TextInputAction.next : TextInputAction.done,
        onSubmitted: widget.onDone == null ? null : (_) => widget.onDone!(),
        suffix: TextButton(
          onPressed: () => setState(() => _hidden = !_hidden),
          child: Text(_hidden ? context.t('Show', 'إظهار') : context.t('Hide', 'إخفاء')),
        ),
      );
}

class SignInPage extends ConsumerStatefulWidget {
  const SignInPage({super.key});
  @override
  ConsumerState<SignInPage> createState() => _SignInPageState();
}

class _SignInPageState extends ConsumerState<SignInPage> {
  final _form = GlobalKey<FormState>();
  final _username = TextEditingController();
  final _password = TextEditingController();

  @override
  void dispose() {
    _username.dispose();
    _password.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (!_form.currentState!.validate()) return;
    await ref.read(sessionProvider.notifier).signIn(_username.text.trim(), _password.text);
    TextInput.finishAutofillContext();
  }

  @override
  Widget build(BuildContext context) {
    String? required(String v) => v.trim().isEmpty ? context.t('Required', 'مطلوب') : null;
    return _AuthBody(
      title: context.t('Sign in', 'تسجيل الدخول'),
      heading: context.t('Welcome to Sterzo.', 'أهلًا بك في ستيرزو.'),
      text: context.t('Sign in to your ownership experience.', 'سجّل الدخول لمتابعة سيارتك.'),
      children: [
        Form(
          key: _form,
          child: AutofillGroup(
            child: Column(
              children: [
                LabeledField(
                  label: context.t('Username', 'اسم المستخدم'),
                  hint: context.t('Enter username', 'اكتب اسم المستخدم'),
                  controller: _username,
                  validate: required,
                  autofill: const [AutofillHints.username],
                  action: TextInputAction.next,
                  forceLtr: true,
                ),
                PasswordField(
                  label: context.t('Password', 'كلمة المرور'),
                  hint: context.t('Enter password', 'اكتب كلمة المرور'),
                  controller: _password,
                  validate: required,
                  onDone: () => _submit().catchError((Object e) {
                    if (context.mounted) showError(context, e);
                  }),
                ),
              ],
            ),
          ),
        ),
        const Gap(4),
        ActionButton(context.t('Sign in', 'تسجيل الدخول'), onPressed: _submit),
        const Gap(10),
        ActionButton(context.t('Forgot your password?', 'نسيت كلمة المرور؟'), look: ButtonLook.outline, onPressed: () async => context.push('/recovery')),
        const Gap(20),
        InkWell(
          onTap: () => context.push('/support-info'),
          child: NoteStrip(context.t('Your account is created by Sterzo. Need access? Contact Sterzo support.', 'حسابك تنشئه ستيرزو. تحتاج الدخول؟ تواصل مع دعم ستيرزو.')),
        ),
      ],
    );
  }
}

class RecoveryPage extends ConsumerStatefulWidget {
  const RecoveryPage({super.key});
  @override
  ConsumerState<RecoveryPage> createState() => _RecoveryPageState();
}

class _RecoveryPageState extends ConsumerState<RecoveryPage> {
  final _form = GlobalKey<FormState>();
  final _username = TextEditingController();
  bool _sent = false;

  @override
  void dispose() {
    _username.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final support = RowItem(
      icon: 'profile--support',
      title: context.t('Contact Sterzo support', 'تواصل مع دعم ستيرزو'),
      subtitle: context.t('If you cannot use your recovery details.', 'لو مش قادر تستخدم بيانات الاسترجاع.'),
      onTap: () => context.push('/support-info'),
    );
    if (_sent) {
      // The same answer for every username, so nobody can test which accounts exist.
      return _AuthBody(
        title: context.t('Recovery request', 'طلب الاسترجاع'),
        heading: context.t('Request received.', 'تم استلام الطلب.'),
        text: context.t(
          'If this account exists, Sterzo will contact the owner on the registered number with a new temporary password.',
          'لو الحساب موجود، ستتواصل ستيرزو مع المالك على الرقم المسجل بكلمة مرور مؤقتة جديدة.',
        ),
        children: [
          ActionButton(context.t('Back to sign in', 'العودة لتسجيل الدخول'), onPressed: () async => context.go('/sign-in')),
          const Gap(12),
          support,
        ],
      );
    }
    return _AuthBody(
      title: context.t('Account recovery', 'استرجاع الحساب'),
      back: true,
      heading: context.t('Recover your account.', 'استرجع حسابك.'),
      text: context.t('Enter your Sterzo username to start recovery.', 'اكتب اسم المستخدم لبدء الاسترجاع.'),
      children: [
        Form(
          key: _form,
          child: LabeledField(
            label: context.t('Username', 'اسم المستخدم'),
            hint: context.t('Enter username', 'اكتب اسم المستخدم'),
            controller: _username,
            forceLtr: true,
            validate: (v) => v.trim().length < 3 ? context.t('Enter your username', 'اكتب اسم المستخدم') : null,
          ),
        ),
        ActionButton(
          context.t('Request recovery', 'طلب الاسترجاع'),
          onPressed: () async {
            if (!_form.currentState!.validate()) return;
            await ref.read(apiProvider).post('/auth/recovery', {'username': _username.text.trim()});
            if (mounted) setState(() => _sent = true);
          },
        ),
        const Gap(12),
        support,
      ],
    );
  }
}

class SessionEndedPage extends StatelessWidget {
  const SessionEndedPage({super.key});

  @override
  Widget build(BuildContext context) => _AuthBody(
        title: context.t('Session ended', 'انتهت الجلسة'),
        heading: context.t('Sign in again.', 'سجّل الدخول مرة أخرى.'),
        text: context.t('Your session has ended. Sign in to securely access your vehicle.', 'انتهت جلستك. سجّل الدخول للوصول الآمن إلى سيارتك.'),
        children: [
          ActionButton(
            context.t('Continue to sign in', 'المتابعة لتسجيل الدخول'),
            onPressed: () async => context.go(Uri(path: '/sign-in', queryParameters: GoRouterState.of(context).uri.queryParameters.isEmpty ? null : GoRouterState.of(context).uri.queryParameters).toString()),
          ),
        ],
      );
}

/// The forced first change and the normal change from settings.
class ChangePasswordPage extends ConsumerStatefulWidget {
  final bool first;
  const ChangePasswordPage({super.key, this.first = false});
  @override
  ConsumerState<ChangePasswordPage> createState() => _ChangePasswordPageState();
}

class _ChangePasswordPageState extends ConsumerState<ChangePasswordPage> {
  final _form = GlobalKey<FormState>();
  final _current = TextEditingController();
  final _next = TextEditingController();
  final _again = TextEditingController();

  @override
  void dispose() {
    for (final c in [_current, _next, _again]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _submit() async {
    if (!_form.currentState!.validate()) return;
    await ref.read(sessionProvider.notifier).changePassword(_current.text, _next.text);
    TextInput.finishAutofillContext();
    if (!mounted) return;
    toast(context, context.t('Password updated.', 'تم تحديث كلمة المرور.'));
    if (!widget.first) goBack(context, 4);
  }

  @override
  Widget build(BuildContext context) {
    final form = Form(
      key: _form,
      child: AutofillGroup(
        child: Column(
          children: [
            PasswordField(
              label: widget.first ? context.t('Temporary password', 'كلمة المرور المؤقتة') : context.t('Current password', 'كلمة المرور الحالية'),
              hint: context.t('Enter current password', 'اكتب كلمة المرور الحالية'),
              controller: _current,
              validate: (v) => v.isEmpty ? context.t('Required', 'مطلوب') : null,
            ),
            PasswordField(
              label: context.t('New password', 'كلمة المرور الجديدة'),
              hint: context.t('At least 8 characters, letters and numbers', '8 أحرف على الأقل، حروف وأرقام'),
              controller: _next,
              isNew: true,
              validate: (v) {
                if (v.length < 8 || !v.contains(RegExp(r'\d')) || !v.contains(RegExp(r'\D'))) {
                  return context.t('Use at least 8 characters with letters and numbers', 'استخدم 8 أحرف على الأقل تشمل حروفًا وأرقامًا');
                }
                return v == _current.text ? context.t('Choose a different password', 'اختر كلمة مرور مختلفة') : null;
              },
            ),
            PasswordField(
              label: context.t('Confirm new password', 'تأكيد كلمة المرور'),
              hint: context.t('Re-enter new password', 'أعد كتابة كلمة المرور'),
              controller: _again,
              isNew: true,
              validate: (v) => v != _next.text ? context.t('The passwords do not match', 'كلمتا المرور غير متطابقتين') : null,
            ),
          ],
        ),
      ),
    );
    if (widget.first) {
      return _AuthBody(
        title: context.t('First sign-in', 'أول دخول'),
        heading: context.t('Make it yours.', 'اجعله خاصًا بك.'),
        text: context.t('Replace the temporary password provided by Sterzo.', 'غيّر كلمة المرور المؤقتة التي استلمتها من ستيرزو.'),
        children: [
          form,
          NoteStrip(context.t('The temporary password can no longer be used after this change.', 'لن تعمل كلمة المرور المؤقتة بعد هذا التغيير.')),
          const Gap(16),
          ActionButton(context.t('Set password & continue', 'حفظ والمتابعة'), onPressed: _submit),
          const Gap(6),
          Center(child: TextButton(onPressed: () => ref.read(sessionProvider.notifier).signOut(), child: Text(context.t('Log out', 'تسجيل الخروج')))),
        ],
      );
    }
    return SterzoPage(
      title: context.t('Change password', 'تغيير كلمة المرور'),
      tab: 4,
      children: [
        Headline(context.t('Update your password.', 'حدّث كلمة المرور.')),
        const Gap(20),
        form,
        ActionButton(context.t('Change password', 'تغيير كلمة المرور'), onPressed: _submit),
        const Gap(16),
        NoteStrip(context.t('Other devices will need to sign in again.', 'ستحتاج الأجهزة الأخرى إلى تسجيل الدخول من جديد.')),
      ],
    );
  }
}
