import 'package:flutter/widgets.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'theme.dart';
import 'ui.dart';

/// Words the owner reads for each server state. Raw state names are never shown.
extension Labels on BuildContext {
  (String, Tone) bookingStatus(String s) => switch (s) {
        'PENDING_PARTNER_CONFIRMATION' => (t('Awaiting partner', 'في انتظار الشريك'), Tone.wait),
        'PROPOSED' => (t('Time proposed', 'تم اقتراح موعد'), Tone.wait),
        'CONFIRMED' => (t('Confirmed', 'مؤكد'), Tone.good),
        'RESCHEDULE_REQUESTED' => (t('New time requested', 'طُلب موعد آخر'), Tone.wait),
        'CHECKED_IN' => (t('Vehicle received', 'تم استلام السيارة'), Tone.good),
        'IN_PROGRESS' => (t('In progress', 'جارٍ العمل'), Tone.good),
        'COMPLETED' => (t('Completed', 'اكتمل'), Tone.good),
        'CANCELLED' => (t('Cancelled', 'ملغي'), Tone.calm),
        'REJECTED' => (t('Declined', 'اعتذر الشريك'), Tone.bad),
        'NO_SHOW' => (t('Missed', 'لم يتم الحضور'), Tone.calm),
        _ => (t('In review', 'قيد المراجعة'), Tone.wait),
      };

  (String, Tone) roadsideStatus(String s) => switch (s) {
        'QUOTE_REQUESTED' => (t('Awaiting quote', 'في انتظار السعر'), Tone.wait),
        'QUOTED' => (t('Quote ready', 'وصل عرض السعر'), Tone.wait),
        'SUBMITTED' => (t('Awaiting provider', 'في انتظار مقدم الخدمة'), Tone.wait),
        'ACCEPTED' => (t('Accepted', 'تم القبول'), Tone.good),
        'ASSIGNED' => (t('Driver assigned', 'تم تعيين السائق'), Tone.good),
        'ON_THE_WAY' => (t('On the way', 'في الطريق'), Tone.good),
        'ARRIVED' => (t('Arrived', 'وصل'), Tone.good),
        'COMPLETED' => (t('Completed', 'اكتمل'), Tone.good),
        'CANCELLED' => (t('Cancelled', 'ملغي'), Tone.calm),
        'REJECTED' => (t('Declined', 'اعتذر مقدم الخدمة'), Tone.bad),
        _ => (t('In review', 'قيد المراجعة'), Tone.wait),
      };

  (String, Tone) productStatus(String s) => switch (s) {
        'REQUESTED' => (t('Awaiting quote', 'في انتظار السعر'), Tone.wait),
        'QUOTED' => (t('Quote ready', 'وصل عرض السعر'), Tone.wait),
        'ACCEPTED' => (t('Accepted', 'تم القبول'), Tone.good),
        'READY' => (t('Ready', 'جاهز للاستلام'), Tone.good),
        'COMPLETED' => (t('Completed', 'اكتمل'), Tone.good),
        'DECLINED' => (t('Not available', 'غير متوفر'), Tone.bad),
        _ => (t('Cancelled', 'ملغي'), Tone.calm),
      };

  (String, Tone) recordState(String s) => switch (s) {
        'VERIFIED' => (t('Verified', 'موثق'), Tone.good),
        'SUBMITTED' || 'UNDER_REVIEW' => (t('In review', 'قيد المراجعة'), Tone.wait),
        'NEEDS_UPDATE' => (t('Needs update', 'يحتاج تحديث'), Tone.bad),
        'REJECTED' => (t('Not accepted', 'لم يُقبل'), Tone.bad),
        _ => (t('Draft', 'مسودة'), Tone.calm),
      };

  String recordSource(String s) => switch (s) {
        'OWNER' => t('Submitted by owner', 'أضافه المالك'),
        'PARTNER' => t('Submitted by partner', 'أضافه الشريك'),
        'INSPECTION' => t('From inspection', 'من الفحص'),
        _ => t('Recorded by Sterzo', 'سجلته ستيرزو'),
      };

  (String, Tone) coverageState(String s) => switch (s) {
        'ACTIVE' => (t('Active', 'ساري'), Tone.good),
        'EXPIRING_SOON' => (t('Expiring soon', 'ينتهي قريبًا'), Tone.wait),
        'EXPIRED' => (t('Expired', 'منتهي'), Tone.calm),
        'NEEDS_UPDATE' => (t('Needs update', 'يحتاج تحديث'), Tone.bad),
        _ => (t('Unknown', 'غير معروف'), Tone.calm),
      };

  (String, Tone) invoiceState(String s) => switch (s) {
        'VERIFIED' || 'APPROVED' => (t('Verified', 'تم التحقق'), Tone.good),
        'REJECTED' => (t('Not accepted', 'لم تُقبل'), Tone.bad),
        'NEEDS_INFO' => (t('Needs details', 'تحتاج بيانات'), Tone.bad),
        _ => (t('In review', 'قيد المراجعة'), Tone.wait),
      };

  String eventCategory(String s) => switch (s) {
        'ATTENTION' => t('Attention', 'انتباه'),
        'CARE' => t('Care', 'العناية'),
        'COVERAGE' => t('Coverage', 'التغطية'),
        'OPPORTUNITY' => t('Opportunity', 'فرصة'),
        _ => t('Ownership', 'الملكية'),
      };

  String mediaCategory(String s) => switch (s) {
        'EXTERIOR' => t('Exterior', 'الخارج'),
        'INTERIOR' => t('Interior', 'المقصورة'),
        'ENGINEERING' || 'ENGINEERING_DETAILS' => t('Engineering details', 'التفاصيل الهندسية'),
        'DELIVERY' => t('Delivery', 'التسليم'),
        'INSPECTION' => t('Inspection', 'الفحص'),
        'MODIFICATIONS' => t('Modifications', 'التعديلات'),
        _ => t('Films', 'الأفلام'),
      };
}

const eventIcons = {
  'ATTENTION': 'status--attention',
  'CARE': 'pulse--care',
  'COVERAGE': 'pulse--coverage',
  'OPPORTUNITY': 'pulse--opportunity',
  'OWNERSHIP': 'pulse--ownership',
};

const chapterIcons = [
  'logbook--overview',
  'logbook--vehicle-identity',
  'logbook--blueprint',
  'logbook--about-this-model',
  'logbook--engineering-highlights',
  'logbook--initial-inspection',
  'logbook--diagnostic-baseline',
  'logbook--records-timeline',
  'logbook--documents',
  'logbook--gallery',
  'logbook--ownership-brief-pack',
  'logbook--chain-record',
];

/// Service rows. Where the Sterzo pack has no icon, a line icon of the same weight stands in.
Object serviceIcon(String? key) => switch (key) {
      'ROUTINE' => LucideIcons.droplet,
      'DEALER_SAFE' => LucideIcons.shieldCheck,
      'SPECIALIST' => 'access--service-bay',
      'PERFORMANCE' || 'PERFORMANCE_DAY' => LucideIcons.gauge,
      'SECOND_OPINION' => LucideIcons.scale,
      'SUMMER' => LucideIcons.sun,
      'WINTER' => LucideIcons.snowflake,
      'ROAD_TRIP' => LucideIcons.route,
      'LONG_STORAGE' => LucideIcons.warehouse,
      'CAR_WASH' => LucideIcons.droplets,
      'DETAILING' => 'access--detail-bay',
      'PPF' => LucideIcons.layers,
      'CERAMIC' => LucideIcons.hexagon,
      'INTERIOR_CARE' => LucideIcons.armchair,
      'EXTERIOR_CARE' => 'access--road-ready',
      'SAFE_TOW' => 'roadside--safe-tow',
      'JUMP_START' => 'roadside--jump-start',
      'FLAT_TYRE' => 'roadside--flat-tyre',
      'BATTERY_EMERGENCY' => 'roadside--battery-emergency',
      'FUEL_ASSISTANCE' => 'roadside--fuel-assistance',
      _ => 'access--service-bay',
    };

Object coverageIcon(String? type) => switch (type) {
      'INSURANCE' => LucideIcons.umbrella,
      'MANUFACTURER_WARRANTY' => 'garage--coverage',
      'VEHICLE_LICENSE' => LucideIcons.idCard,
      'BATTERY' => 'roadside--battery-emergency',
      'CERAMIC' => LucideIcons.hexagon,
      'PPF' => LucideIcons.layers,
      'TYRES' => 'roadside--flat-tyre',
      _ => 'garage--warranty-wallet',
    };
