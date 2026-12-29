import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import '../core/api.dart';
import '../core/format.dart';
import '../core/state.dart';
import '../core/theme.dart';
import '../core/ui.dart';
import 'attachments.dart';

String issueCategory(BuildContext context, String key) => switch (key) {
      'QUALITY' => context.t('Quality', 'جودة الشغل'),
      'PRICE' => context.t('Price', 'السعر'),
      'DELAY' => context.t('Delay', 'التأخير'),
      'DAMAGE' => context.t('Damage', 'ضرر'),
      'BEHAVIOUR' => context.t('Behaviour', 'التعامل'),
      _ => context.t('Other', 'أخرى'),
    };

(String, Tone) issueStatus(BuildContext context, String s) => switch (s) {
      'SUBMITTED' => (context.t('Received', 'تم الاستلام'), Tone.wait),
      'IN_REVIEW' => (context.t('In review', 'قيد المراجعة'), Tone.wait),
      'AWAITING_INFO' => (context.t('Needs your reply', 'في انتظار ردك'), Tone.bad),
      'RESOLVED' => (context.t('Resolved', 'تم الحل'), Tone.good),
      _ => (context.t('Closed', 'مغلق'), Tone.calm),
    };

/// Below a job: a private rating once it is finished, and a way to tell Sterzo something went wrong.
class JobCare extends ConsumerWidget {
  final String jobKey;
  final bool completed;
  const JobCare({super.key, required this.jobKey, required this.completed});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final data = ref.watch(dataProvider('/jobs/$jobKey/care')).valueOrNull;
    if (data == null) return const SizedBox.shrink();
    final feedback = data['feedback'] as Map?;
    final issues = (data['issues'] as List).cast<Map>();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const Gap(18),
        if (completed) _Rate(key: ValueKey(feedback?['updatedAt']), jobKey: jobKey, saved: feedback),
        for (final i in issues)
          RowItem(
            icon: LucideIcons.messageSquareWarning,
            title: context.t('Your report', 'بلاغك'),
            subtitle: ltr('${i['reference']}'),
            trailing: StatusChip(issueStatus(context, '${i['status']}').$1, tone: issueStatus(context, '${i['status']}').$2),
            onTap: () => context.push('/issues/${i['id']}'),
          ),
        if (issues.every((i) => i['status'] == 'RESOLVED' || i['status'] == 'CLOSED'))
          Center(
            child: TextButton(
              onPressed: () => context.push('/issues/new?job=${Uri.encodeComponent(jobKey)}'),
              style: TextButton.styleFrom(foregroundColor: context.c.textSecondary),
              child: Text(context.t('Report an issue', 'أبلغ عن مشكلة')),
            ),
          ),
      ],
    );
  }
}

class _Rate extends ConsumerStatefulWidget {
  final String jobKey;
  final Map? saved;
  const _Rate({super.key, required this.jobKey, this.saved});
  @override
  ConsumerState<_Rate> createState() => _RateState();
}

class _RateState extends ConsumerState<_Rate> {
  late int _stars = widget.saved?['rating'] as int? ?? 0;
  final _comment = TextEditingController();

  @override
  void dispose() {
    _comment.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final saved = widget.saved != null;
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: SterzoCard(
        child: Column(
          children: [
            Text(saved ? context.t('Thank you for your feedback', 'شكرًا على رأيك') : context.t('How was the service?', 'إيه رأيك في الخدمة؟'), style: const TextStyle(fontWeight: FontWeight.w600)),
            const Gap(6),
            Row(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                for (var i = 1; i <= 5; i++)
                  Semantics(
                    selected: i == _stars,
                    child: IconButton(
                      tooltip: context.t('$i of 5', '$i من 5'),
                      onPressed: saved ? null : () => setState(() => _stars = i),
                      icon: AnimatedScale(
                        scale: i <= _stars ? 1 : .86,
                        duration: Duration(milliseconds: context.reduceMotion ? 0 : 160 + 30 * i),
                        curve: Curves.easeOutBack,
                        child: Icon(i <= _stars ? Icons.star_rounded : Icons.star_outline_rounded, size: 34, color: i <= _stars ? context.c.accent : context.c.textMuted),
                      ),
                    ),
                  ),
              ],
            ),
            if (!saved && _stars > 0) ...[
              const Gap(8),
              LabeledField(label: context.t('Tell Sterzo more (optional)', 'قول لستيرزو أكتر (اختياري)'), controller: _comment, maxLines: 3, maxLength: 1000),
              ActionButton(
                context.t('Send', 'إرسال'),
                onPressed: () async {
                  await ref.read(apiProvider).put('/jobs/${widget.jobKey}/feedback', {'rating': _stars, if (_comment.text.trim().isNotEmpty) 'comment': _comment.text.trim()});
                  ref.invalidate(dataProvider('/jobs/${widget.jobKey}/care'));
                },
              ),
              const Gap(8),
              Text(context.t('Only Sterzo sees this.', 'ستيرزو فقط هي من ترى رأيك.'), style: TextStyle(fontSize: 12.5, color: context.c.textMuted)),
            ],
          ],
        ),
      ),
    );
  }
}

class ReportIssuePage extends ConsumerStatefulWidget {
  final String jobKey;
  const ReportIssuePage({super.key, required this.jobKey});
  @override
  ConsumerState<ReportIssuePage> createState() => _ReportIssuePageState();
}

class _ReportIssuePageState extends ConsumerState<ReportIssuePage> {
  final _form = GlobalKey<FormState>();
  final _text = TextEditingController();
  final _photos = Attachments(max: 6);
  final _key = Api.newKey();
  String _category = 'QUALITY';

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  Future<void> _send() async {
    if (!_form.currentState!.validate()) return;
    final api = ref.read(apiProvider);
    final res = await api.post('/issues', {
      'jobKey': widget.jobKey,
      'category': _category,
      'description': _text.text.trim(),
      'photos': await _photos.upload(api),
      'idempotencyKey': _key,
    });
    ref.invalidate(dataProvider);
    if (mounted) context.pushReplacement('/issues/${res['id']}');
  }

  @override
  Widget build(BuildContext context) => SterzoPage(
        title: context.t('Report an issue', 'الإبلاغ عن مشكلة'),
        tab: 3,
        bottom: ActionButton(context.t('Send to Sterzo', 'إرسال إلى ستيرزو'), onPressed: _send),
        children: [
          Headline(context.t('What went', 'ما الذي'), context.t('wrong?', 'حدث؟')),
          const Gap(16),
          FilterStrip(
            options: [for (final k in const ['QUALITY', 'PRICE', 'DELAY', 'DAMAGE', 'BEHAVIOUR', 'OTHER']) (k, issueCategory(context, k))],
            selected: _category,
            onChanged: (v) => setState(() => _category = v),
          ),
          const Gap(14),
          Form(
            key: _form,
            child: LabeledField(
              label: context.t('Describe it', 'اشرح المشكلة'),
              controller: _text,
              maxLines: 6,
              maxLength: 2000,
              validate: (v) => v.trim().length < 10 ? context.t('Write a full sentence', 'اكتب جملة كاملة') : null,
            ),
          ),
          AttachmentPicker(attachments: _photos, label: context.t('Add photos', 'أضف صورًا')),
          const Gap(16),
          NoteStrip(context.t('Sterzo reads this first. The partner sees it only if Sterzo needs their answer.', 'ستيرزو تقرأ البلاغ أولًا، ولا يراه الشريك إلا إذا احتجنا رده.')),
        ],
      );
}

class IssuePage extends ConsumerStatefulWidget {
  final String id;
  const IssuePage({super.key, required this.id});
  @override
  ConsumerState<IssuePage> createState() => _IssuePageState();
}

class _IssuePageState extends ConsumerState<IssuePage> {
  final _reply = TextEditingController();

  @override
  void dispose() {
    _reply.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final path = '/issues/${widget.id}';
    return SterzoPage(
      title: context.t('Your report', 'بلاغك'),
      tab: 3,
      onRefresh: () => ref.refresh(dataProvider(path).future),
      children: loaded(context, ref.watch(dataProvider(path)), () => ref.invalidate(dataProvider(path)), (i) {
        final (label, tone) = issueStatus(context, '${i['status']}');
        final updates = (i['updates'] as List).cast<Map>();
        return [
          Text(context.pick(i['jobLabel'], i['jobLabelAr']), style: TextStyle(fontSize: 14, color: context.c.textSecondary)),
          const Gap(6),
          Headline(issueCategory(context, '${i['category']}')),
          const Gap(12),
          Wrap(spacing: 12, runSpacing: 8, crossAxisAlignment: WrapCrossAlignment.center, children: [StatusChip(label, tone: tone), Text(ltr('${i['reference']}'), style: TextStyle(fontSize: 13, color: context.c.textMuted))]),
          const Gap(18),
          _Bubble(name: context.t('You', 'أنت'), text: '${i['description']}', at: i['createdAt'], mine: true, photos: (i['photos'] as List).cast<String>()),
          for (final u in updates)
            if ('${u['message'] ?? ''}'.isNotEmpty)
              _Bubble(
                name: u['authorRole'] == 'CUSTOMER' ? context.t('You', 'أنت') : '${u['authorName']}',
                text: '${u['message']}',
                at: u['createdAt'],
                mine: u['authorRole'] == 'CUSTOMER',
              ),
          const Gap(10),
          if (i['status'] != 'CLOSED') ...[
            LabeledField(label: context.t('Add a message', 'أضف رسالة'), controller: _reply, maxLines: 3, maxLength: 2000),
            ActionButton(
              context.t('Send', 'إرسال'),
              look: ButtonLook.outline,
              onPressed: () async {
                if (_reply.text.trim().length < 2) return;
                await ref.read(apiProvider).post('$path/messages', {'message': _reply.text.trim()});
                _reply.clear();
                ref.invalidate(dataProvider(path));
                ref.invalidate(dataProvider('/notifications'));
              },
            ),
          ],
        ];
      }),
    );
  }
}

class _Bubble extends StatelessWidget {
  final String name, text;
  final dynamic at;
  final bool mine;
  final List<String> photos;
  const _Bubble({required this.name, required this.text, required this.at, required this.mine, this.photos = const []});

  @override
  Widget build(BuildContext context) => Align(
        alignment: mine ? AlignmentDirectional.centerEnd : AlignmentDirectional.centerStart,
        child: Container(
          constraints: const BoxConstraints(maxWidth: 320),
          margin: const EdgeInsets.only(bottom: 12),
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(
            color: mine ? context.c.surface : context.c.readySurface,
            borderRadius: BorderRadius.circular(radius),
            border: Border.all(color: context.c.border.withValues(alpha: .6)),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text('${isolate(name)} · ${context.dateTime(at)}', style: TextStyle(fontSize: 12, color: context.c.textMuted)),
              const Gap(5),
              Text(text, style: const TextStyle(fontSize: 14.5, height: 1.55)),
              if (photos.isNotEmpty) ...[
                const Gap(10),
                Wrap(spacing: 8, runSpacing: 8, children: [for (final p in photos) ClipRRect(borderRadius: BorderRadius.circular(8), child: SizedBox.square(dimension: 72, child: RemoteImage(p)))]),
              ],
            ],
          ),
        ),
      );
}
