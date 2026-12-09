import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:video_player/video_player.dart';
import '../../../core/l10n/app_strings.dart';
import '../../../core/state/app_providers.dart';
import '../../../core/theme/sterzo_theme.dart';

class GarageScreen extends ConsumerStatefulWidget {
  const GarageScreen({super.key});

  @override
  ConsumerState<GarageScreen> createState() => _GarageScreenState();
}

class _GarageScreenState extends ConsumerState<GarageScreen> {
  int _mediaIndex = 0;

  @override
  Widget build(BuildContext context) {
    final locale = ref.watch(localeProvider);
    final s = AppStrings(locale.languageCode);
    final garageAsync = ref.watch(garageDataProvider);
    final selectedIdx = ref.watch(selectedVehicleIndexProvider);

    return Scaffold(
      appBar: AppBar(
        title: Text(
          s.appTitle,
          style: GoogleFonts.bodoniModa(fontSize: 18, letterSpacing: 1.5, color: Theme.of(context).colorScheme.primary),
        ),
        actions: [
          IconButton(
            icon: const Icon(Icons.notifications_none_rounded),
            onPressed: () => context.push('/notifications'),
          ),
          IconButton(
            icon: const Icon(Icons.person_outline_rounded),
            onPressed: () => context.go('/profile'),
          ),
        ],
      ),
      body: garageAsync.when(
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (err, _) => Center(
          child: Padding(
            padding: const EdgeInsets.all(24),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Text('Unable to load Garage: $err', textAlign: TextAlign.center),
                const SizedBox(height: 12),
                FilledButton(onPressed: () => ref.invalidate(garageDataProvider), child: const Text('Retry')),
              ],
            ),
          ),
        ),
        data: (data) {
          final ownerName = (data['ownerName'] ?? 'STERZO OWNER').toString();
          final vehicles = List<Map<String, dynamic>>.from(data['vehicles'] ?? []);
          if (vehicles.isEmpty) {
            return Center(
              child: Padding(
                padding: const EdgeInsets.all(24),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const Icon(Icons.qr_code_scanner_rounded, size: 56, color: SterzoColors.champagne),
                    const SizedBox(height: 16),
                    Text('No active vehicles in your Garage yet.', style: Theme.of(context).textTheme.titleMedium),
                    const SizedBox(height: 12),
                    FilledButton(
                      onPressed: () => context.go('/profile'),
                      child: Text(s.activateVehicle),
                    ),
                  ],
                ),
              ),
            );
          }

          final idx = selectedIdx.clamp(0, vehicles.length - 1);
          final vehicle = vehicles[idx];
          final media = List<Map<String, dynamic>>.from(vehicle['media'] ?? []);
          final nextEvent = vehicle['nextRelevantEvent'] as Map<String, dynamic>?;

          return RefreshIndicator(
            onRefresh: () async => ref.invalidate(garageDataProvider),
            child: ListView(
              padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 12),
              children: [
                // Owner Name + Multi-Vehicle Switcher
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          ownerName.toUpperCase(),
                          style: GoogleFonts.sourceCodePro(
                            fontSize: 12,
                            letterSpacing: 2,
                            color: Theme.of(context).colorScheme.primary,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                        const SizedBox(height: 4),
                        Text(
                          '${vehicle['make']} ${vehicle['model']}',
                          style: GoogleFonts.bodoniModa(fontSize: 28, fontWeight: FontWeight.w600),
                        ),
                        Text(
                          '${vehicle['year']} · ${(vehicle['mileage'] ?? 0).toString()} km',
                          style: GoogleFonts.sourceCodePro(fontSize: 12, color: SterzoColors.champagneLight),
                        ),
                      ],
                    ),
                    if (vehicles.length > 1)
                      DropdownButton<int>(
                        value: idx,
                        underline: const SizedBox.shrink(),
                        items: List.generate(
                          vehicles.length,
                          (i) => DropdownMenuItem(
                            value: i,
                            child: Text('${vehicles[i]['make']} ${vehicles[i]['model']}'),
                          ),
                        ),
                        onChanged: (v) {
                          if (v != null) ref.read(selectedVehicleIndexProvider.notifier).state = v;
                        },
                      ),
                  ],
                ),
                const SizedBox(height: 16),

                // Media Carousel (Images + Muted-by-default Video)
                SizedBox(
                  height: 220,
                  child: media.isEmpty
                      ? Container(
                          decoration: BoxDecoration(
                            borderRadius: BorderRadius.circular(18),
                            color: Theme.of(context).colorScheme.surface,
                            border: Border.all(color: Theme.of(context).colorScheme.outline),
                          ),
                          child: const Center(child: Icon(Icons.directions_car_filled_rounded, size: 56)),
                        )
                      : PageView.builder(
                          itemCount: media.length,
                          onPageChanged: (i) => setState(() => _mediaIndex = i),
                          itemBuilder: (_, i) {
                            final m = media[i];
                            final isVideo = m['mediaType'] == 'VIDEO';
                            return ClipRRect(
                              borderRadius: BorderRadius.circular(18),
                              child: isVideo
                                  ? _MutedVideoStage(
                                      videoUrl: m['filePath'] ?? '',
                                      posterUrl: m['posterPath'] ?? '',
                                    )
                                  : Stack(
                                      fit: StackFit.expand,
                                      children: [
                                        Image.network(
                                          m['filePath'] ?? '',
                                          fit: BoxFit.cover,
                                          errorBuilder: (_, __, ___) => const Center(child: Icon(Icons.broken_image)),
                                        ),
                                        Positioned(
                                          bottom: 10,
                                          right: 10,
                                          child: IconButton.filledTonal(
                                            icon: const Icon(Icons.fullscreen_rounded, size: 20),
                                            onPressed: () {
                                              showDialog(
                                                context: context,
                                                builder: (_) => Dialog.fullscreen(
                                                  child: Stack(
                                                    children: [
                                                      Center(child: Image.network(m['filePath'] ?? '')),
                                                      Positioned(
                                                        top: 20,
                                                        right: 20,
                                                        child: IconButton(
                                                          icon: const Icon(Icons.close, color: Colors.white),
                                                          onPressed: () => Navigator.pop(context),
                                                        ),
                                                      ),
                                                    ],
                                                  ),
                                                ),
                                              );
                                            },
                                          ),
                                        ),
                                      ],
                                    ),
                            );
                          },
                        ),
                ),
                if (media.length > 1) ...[
                  const SizedBox(height: 10),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: List.generate(
                      media.length,
                      (i) => Container(
                        margin: const EdgeInsets.symmetric(horizontal: 3),
                        width: i == _mediaIndex ? 18 : 6,
                        height: 6,
                        decoration: BoxDecoration(
                          color: i == _mediaIndex ? Theme.of(context).colorScheme.primary : Theme.of(context).colorScheme.outline,
                          borderRadius: BorderRadius.circular(99),
                        ),
                      ),
                    ),
                  ),
                ],
                const SizedBox(height: 16),

                // Verified Vehicle Status Pill
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                  decoration: BoxDecoration(
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: Theme.of(context).colorScheme.secondary.withValues(alpha: 0.4)),
                    color: Theme.of(context).colorScheme.secondary.withValues(alpha: 0.08),
                  ),
                  child: Row(
                    children: [
                      Icon(Icons.verified_outlined, size: 18, color: Theme.of(context).colorScheme.secondary),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Text(
                          (vehicle['verifiedStatusLabel'] ?? s.everythingInOrder).toString(),
                          style: GoogleFonts.sourceCodePro(
                            fontSize: 12,
                            fontWeight: FontWeight.w600,
                            color: Theme.of(context).colorScheme.secondary,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 16),

                // Single Next Relevant Event
                if (nextEvent != null)
                  Card(
                    child: InkWell(
                      borderRadius: BorderRadius.circular(18),
                      onTap: () => context.go('/pulse'),
                      child: Padding(
                        padding: const EdgeInsets.all(16),
                        child: Row(
                          children: [
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    s.nextRelevantEvent,
                                    style: GoogleFonts.sourceCodePro(fontSize: 11, color: SterzoColors.champagneLight),
                                  ),
                                  const SizedBox(height: 6),
                                  Text(
                                    nextEvent['title'] ?? '',
                                    style: Theme.of(context).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.bold),
                                  ),
                                  const SizedBox(height: 4),
                                  Text(
                                    nextEvent['description'] ?? '',
                                    style: Theme.of(context).textTheme.bodySmall,
                                  ),
                                ],
                              ),
                            ),
                            const Icon(Icons.arrow_forward_ios_rounded, size: 16),
                          ],
                        ),
                      ),
                    ),
                  ),
                const SizedBox(height: 20),

                // 4 Quick Access Cards
                Text(
                  s.quickAccess,
                  style: GoogleFonts.sourceCodePro(fontSize: 11, letterSpacing: 1.5, color: SterzoColors.champagneLight),
                ),
                const SizedBox(height: 10),
                GridView.count(
                  crossAxisCount: 2,
                  shrinkWrap: true,
                  physics: const NeverScrollableScrollPhysics(),
                  mainAxisSpacing: 12,
                  crossAxisSpacing: 12,
                  childAspectRatio: 1.45,
                  children: [
                    _QuickCard(title: s.logbook, subtitle: s.yourRecord, icon: Icons.menu_book_rounded, onTap: () => context.go('/logbook')),
                    _QuickCard(title: s.pulse, subtitle: s.stayAhead, icon: Icons.monitor_heart_outlined, onTap: () => context.go('/pulse')),
                    _QuickCard(title: s.rewards, subtitle: s.youAreCovered, icon: Icons.workspace_premium_outlined, onTap: () => context.push('/loyalty')),
                    _QuickCard(title: s.access, subtitle: s.takeAction, icon: Icons.handyman_outlined, onTap: () => context.go('/access')),
                  ],
                ),
              ],
            ),
          );
        },
      ),
    );
  }
}

class _QuickCard extends StatelessWidget {
  final String title;
  final String subtitle;
  final IconData icon;
  final VoidCallback onTap;
  const _QuickCard({required this.title, required this.subtitle, required this.icon, required this.onTap});

  @override
  Widget build(BuildContext context) {
    return Card(
      child: InkWell(
        borderRadius: BorderRadius.circular(18),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.all(14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Icon(icon, color: Theme.of(context).colorScheme.primary, size: 22),
              Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(title, style: Theme.of(context).textTheme.titleSmall?.copyWith(fontWeight: FontWeight.bold)),
                  Text(subtitle, style: Theme.of(context).textTheme.bodySmall?.copyWith(color: SterzoColors.champagneLight)),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _MutedVideoStage extends StatefulWidget {
  final String videoUrl;
  final String posterUrl;
  const _MutedVideoStage({required this.videoUrl, required this.posterUrl});

  @override
  State<_MutedVideoStage> createState() => _MutedVideoStageState();
}

class _MutedVideoStageState extends State<_MutedVideoStage> {
  VideoPlayerController? _controller;
  bool _playing = false;

  @override
  void dispose() {
    _controller?.dispose();
    super.dispose();
  }

  Future<void> _togglePlay() async {
    if (_controller == null) {
      _controller = VideoPlayerController.networkUrl(Uri.parse(widget.videoUrl));
      await _controller!.initialize();
      await _controller!.setVolume(1.0); // tap to play with sound; muted by default before tap
      await _controller!.play();
      if (mounted) setState(() => _playing = true);
    } else if (_controller!.value.isPlaying) {
      await _controller!.pause();
      if (mounted) setState(() => _playing = false);
    } else {
      await _controller!.play();
      if (mounted) setState(() => _playing = true);
    }
  }

  @override
  Widget build(BuildContext context) {
    return GestureDetector(
      onTap: _togglePlay,
      child: Stack(
        fit: StackFit.expand,
        children: [
          if (_controller != null && _controller!.value.isInitialized)
            VideoPlayer(_controller!)
          else if (widget.posterUrl.isNotEmpty)
            Image.network(widget.posterUrl, fit: BoxFit.cover)
          else
            Container(color: SterzoColors.darkSurfaceSecondary),
          if (!_playing)
            Container(
              color: Colors.black38,
              child: const Center(
                child: CircleAvatar(
                  radius: 26,
                  backgroundColor: SterzoColors.champagne,
                  child: Icon(Icons.play_arrow_rounded, color: SterzoColors.darkSurface, size: 30),
                ),
              ),
            ),
        ],
      ),
    );
  }
}
