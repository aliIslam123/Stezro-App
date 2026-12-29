import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import '../../core/state.dart';
import '../../core/theme.dart';
import '../../core/ui.dart';
import '../home.dart';
import '../logbook/logbook_tab.dart';

class AccessTab extends ConsumerWidget {
  const AccessTab({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final vehicle = ref.watch(vehicleProvider);
    if (vehicle == null) return const NoVehicle();
    final c = context.c;
    // The owner's own car seen from behind, when that photo was taken. Otherwise the empty bay.
    final rear = (vehicle['photos'] as List? ?? const []).cast<Map>().where((p) => '${p['title']}'.toLowerCase().contains('rear')).firstOrNull;
    Widget category(String icon, String title, String text, Color surface, Color accent, String route) => Padding(
          padding: const EdgeInsets.only(bottom: 10),
          child: SterzoCard(
            color: surface,
            border: accent.withValues(alpha: .35),
            padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 18),
            onTap: () => context.push(route),
            child: Row(
              children: [
                AppIcon(icon, size: 34, color: accent),
                const SizedBox(width: 20),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(title, style: TextStyle(fontSize: 16, fontWeight: FontWeight.w600, color: accent, letterSpacing: context.isAr ? 0 : .8)),
                      const Gap(2),
                      Text(text, style: TextStyle(fontSize: 13, color: c.textSecondary)),
                    ],
                  ),
                ),
                Chevron(color: accent),
              ],
            ),
          ),
        );
    Widget tool(String icon, String title, String text, String route) => SterzoCard(
          padding: const EdgeInsets.all(16),
          onTap: () => context.push(route),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              AppIcon(icon, size: 28),
              const Gap(14),
              Text(title, style: const TextStyle(fontSize: 14.5, fontWeight: FontWeight.w600)),
              const Gap(2),
              Text(text, style: TextStyle(fontSize: 12.5, color: c.textSecondary, height: 1.35)),
            ],
          ),
        );
    Widget pair(Widget a, Widget b) => Padding(
          padding: const EdgeInsets.only(bottom: 10),
          child: IntrinsicHeight(child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [Expanded(child: a), const SizedBox(width: 10), Expanded(child: b)])),
        );

    return ListView(
      padding: EdgeInsets.zero,
      children: [
        Stack(
          children: [
            Positioned.fill(
              child: ExcludeSemantics(
                child: ShaderMask(
                  blendMode: BlendMode.dstIn,
                  shaderCallback: (r) => const LinearGradient(
                    begin: Alignment.topCenter,
                    end: Alignment.bottomCenter,
                    colors: [Colors.white, Colors.white, Colors.transparent],
                    stops: [0, .72, 1],
                  ).createShader(r),
                  child: Image.asset('assets/images/sterzo-access-${context.isDark ? 'dark' : 'light'}.webp', fit: BoxFit.cover, alignment: const Alignment(.15, .6)),
                ),
              ),
            ),
            // Keeps the question readable over the photograph.
            Positioned.fill(
              child: DecoratedBox(
                decoration: BoxDecoration(
                  gradient: LinearGradient(
                    begin: Alignment.topCenter,
                    end: Alignment.bottomCenter,
                    colors: [c.background.withValues(alpha: context.isDark ? .5 : .88), c.background.withValues(alpha: context.isDark ? .3 : .74), c.background.withValues(alpha: 0)],
                    stops: const [0, .45, .75],
                  ),
                ),
              ),
            ),
            SafeArea(
              bottom: false,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  BrandHeader(actions: [RoundButton(icon: LucideIcons.headphones, label: context.t('Support', 'الدعم'), onTap: () => context.push('/support'))]),
                  Padding(
                    padding: const EdgeInsets.fromLTRB(gutter, 16, gutter, 0),
                    child: Headline(context.t('What does your\nvehicle', 'ماذا تحتاج\n'), context.t('need?', 'سيارتك؟')),
                  ),
                  if (rear != null) _RearPhoto(rear['url'] as String?) else const Gap(96),
                ],
              ),
            ),
          ],
        ),
        Padding(
          padding: const EdgeInsets.fromLTRB(gutter, 0, gutter, 28),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              category('access--service-bay', context.t('SERVICE BAY', 'مركز الخدمة'), context.t('Maintenance & repairs', 'الصيانة والإصلاح'), c.serviceSurface, c.serviceAccent,
                  '/access/services/SERVICE_BAY'),
              category('access--road-ready', context.t('ROAD READY', 'جاهز للطريق'), context.t('Care & preparation', 'العناية والتجهيز'), c.readySurface, c.readyAccent, '/access/services/ROAD_READY'),
              category('access--roadside', context.t('ROADSIDE', 'المساعدة على الطريق'), context.t('Help when you need it', 'المساعدة وقت ما تحتاجها'), c.roadsideSurface, c.roadsideAccent,
                  '/access/roadside'),
              const Gap(4),
              RowItem(
                icon: 'booking--calendar',
                title: context.t('My Requests & Bookings', 'طلباتي وحجوزاتي'),
                subtitle: context.t('Active and past', 'النشطة والسابقة'),
                divider: false,
                onTap: () => context.push('/requests'),
              ),
              const Gap(14),
              Eyebrow(context.t('More tools', 'أدوات أخرى'), color: c.textSecondary),
              const Gap(10),
              pair(
                tool('access--parts-desk', context.t('Parts Desk', 'قطع الغيار'), context.t('Find the right part', 'اختر القطعة المناسبة'), '/access/parts'),
                tool('access--detail-bay', context.t('Detail Bay', 'العناية والتلميع'), context.t('Make it pristine', 'رجّع لمعتها'), '/access/services/DETAIL_BAY'),
              ),
              pair(
                tool('access--accessories', context.t('Accessories', 'الإكسسوارات'), context.t('Selected for your vehicle', 'مختارة لسيارتك'), '/access/accessories'),
                tool('access--sterzo-select', 'Sterzo Select', context.t('Trusted specialists', 'متخصصون موثوقون'), '/access/partners'),
              ),
            ],
          ),
        ),
      ],
    );
  }
}

/// Melts into the dark bay. The light theme frames it instead, as a photograph.
class _RearPhoto extends StatelessWidget {
  final String? url;
  const _RearPhoto(this.url);

  @override
  Widget build(BuildContext context) {
    final photo = AspectRatio(aspectRatio: 1.86, child: ExcludeSemantics(child: RemoteImage(url)));
    if (!context.isDark) {
      return Padding(padding: const EdgeInsets.fromLTRB(gutter, 18, gutter, 16), child: ClipRRect(borderRadius: BorderRadius.circular(radius), child: photo));
    }
    return ShaderMask(
      blendMode: BlendMode.dstIn,
      shaderCallback: (r) => const LinearGradient(
        begin: Alignment.topCenter,
        end: Alignment.bottomCenter,
        colors: [Colors.transparent, Colors.white, Colors.white, Colors.transparent],
        stops: [0, .2, .8, 1],
      ).createShader(r),
      child: photo,
    );
  }
}
