import 'package:flutter/material.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:geolocator/geolocator.dart';
import 'package:latlong2/latlong.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import '../../core/api.dart';
import '../../core/theme.dart';

const cairo = LatLng(30.0444, 31.2357);

/// Inverts and cools the light map so it sits in the dark interface.
const _night = ColorFilter.matrix([
  -.52, -.10, -.06, 0, 178, //
  -.17, -.46, -.06, 0, 184, //
  -.17, -.12, -.36, 0, 190, //
  0, 0, 0, 1, 0,
]);

/// OpenStreetMap, with only the pins it is given.
class SterzoMap extends StatelessWidget {
  final MapController? controller;
  final LatLng center;
  final double zoom;
  final List<LatLng> fit;
  final List<Marker> markers;
  final void Function(LatLng)? onTap;
  final bool interactive;
  const SterzoMap({super.key, this.controller, required this.center, this.zoom = 12, this.fit = const [], this.markers = const [], this.onTap, this.interactive = true});

  @override
  Widget build(BuildContext context) => FlutterMap(
        mapController: controller,
        options: MapOptions(
          initialCenter: center,
          initialZoom: zoom,
          initialCameraFit: fit.length > 1 ? CameraFit.coordinates(coordinates: fit, padding: const EdgeInsets.all(48), maxZoom: 15, forceIntegerZoomLevel: true) : null,
          minZoom: 5,
          maxZoom: 18,
          backgroundColor: context.c.surface,
          onTap: onTap == null ? null : (_, point) => onTap!(point),
          interactionOptions: InteractionOptions(flags: interactive ? InteractiveFlag.all & ~InteractiveFlag.rotate : InteractiveFlag.none),
        ),
        children: [
          TileLayer(
            urlTemplate: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
            userAgentPackageName: 'eg.sterzo.automobili',
            tileBuilder: context.isDark ? (_, tile, __) => ColorFiltered(colorFilter: _night, child: tile) : null,
          ),
          MarkerLayer(markers: markers),
          Align(
            alignment: Alignment.bottomRight,
            child: Container(
              color: context.c.background.withValues(alpha: .7),
              padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
              child: Text('© OpenStreetMap contributors', textDirection: TextDirection.ltr, style: TextStyle(fontSize: 9.5, color: context.c.textSecondary)),
            ),
          ),
        ],
      );
}

Marker pin(LatLng point, Color color, {IconData icon = LucideIcons.mapPin, String? label, bool selected = false, VoidCallback? onTap}) => Marker(
      point: point,
      width: 48,
      height: 48,
      alignment: Alignment.center,
      child: GestureDetector(
        onTap: onTap,
        child: Center(
          child: AnimatedContainer(
            duration: const Duration(milliseconds: 180),
            width: selected ? 42 : 34,
            height: selected ? 42 : 34,
            decoration: BoxDecoration(
              color: color,
              shape: BoxShape.circle,
              border: Border.all(color: Colors.white.withValues(alpha: selected ? .95 : .5), width: selected ? 2.5 : 1.2),
              boxShadow: const [BoxShadow(color: Colors.black38, blurRadius: 8, offset: Offset(0, 2))],
            ),
            child: Center(
              child: label != null
                  ? Text(label, style: const TextStyle(color: Color(0xFF181A1A), fontWeight: FontWeight.w700, fontSize: 14))
                  : Icon(icon, size: 18, color: const Color(0xFF181A1A)),
            ),
          ),
        ),
      ),
    );

/// One reading, only when the owner asks for it.
Future<LatLng> currentPosition() async {
  const denied = ApiException('LOCATION_DENIED', 'Location is off. Set the pin on the map instead.', 'الموقع غير مفعّل. حدد المكان على الخريطة بدلًا من ذلك.');
  if (!await Geolocator.isLocationServiceEnabled()) throw denied;
  var permission = await Geolocator.checkPermission();
  if (permission == LocationPermission.denied) permission = await Geolocator.requestPermission();
  if (permission == LocationPermission.denied || permission == LocationPermission.deniedForever) throw denied;
  try {
    final p = await Geolocator.getCurrentPosition(locationSettings: const LocationSettings(accuracy: LocationAccuracy.high, timeLimit: Duration(seconds: 15)));
    return LatLng(p.latitude, p.longitude);
  } catch (_) {
    throw denied;
  }
}
