class AppStrings {
  final String lang;
  const AppStrings(this.lang);

  bool get isAr => lang == 'ar';

  String get appTitle => 'STERZO AUTOMOBILI';
  String get garage => isAr ? 'الجراج' : 'Garage';
  String get logbook => isAr ? 'سجل ستيرزو' : 'Logbook';
  String get pulse => isAr ? 'نبض ستيرزو' : 'Pulse';
  String get access => isAr ? 'خدمات ستيرزو' : 'Access';
  String get profile => isAr ? 'الملف الشخصي' : 'Profile';

  String get yourVehicle => isAr ? 'سيارتك' : 'Your vehicle.';
  String get yourRecord => isAr ? 'سجلك الموثق' : 'Your record.';
  String get stayAhead => isAr ? 'ابقَ متقدماً' : 'Stay ahead.';
  String get takeAction => isAr ? 'اتخذ إجراءً' : 'Take action.';
  String get youAreCovered => isAr ? 'أنت في أمان' : "You're covered.";

  String get nextRelevantEvent => isAr ? 'الحدث القادم الأهم' : 'NEXT RELEVANT EVENT';
  String get quickAccess => isAr ? 'الوصول السريع' : 'QUICK ACCESS';
  String get addToLogbook => isAr ? 'إضافة إلى السجل' : 'Add to Logbook';
  String get everythingInOrder => isAr ? 'كل شيء على ما يرام' : 'EVERYTHING IS IN ORDER';
  String get nothingNeedsAttention => isAr ? 'لا يوجد ما يتطلب انتباهك حالياً.' : 'Nothing needs your attention.';
  String get whatDoesVehicleNeed => isAr ? 'ماذا تحتاج سيارتك؟' : 'What does your vehicle need?';
  String get rewards => isAr ? 'المكافآت والولاء' : 'Rewards & Loyalty';
  String get roadside => isAr ? 'المساعدة على الطريق' : 'Roadside Assistance';
  String get theme => isAr ? 'المظهر' : 'Theme';
  String get language => isAr ? 'اللغة' : 'Language';
  String get changePassword => isAr ? 'تغيير كلمة المرور' : 'Change Password';
  String get signOut => isAr ? 'تسجيل الخروج' : 'Sign Out';
  String get activateVehicle => isAr ? 'تفعيل سيارة بالرمز QR' : 'Activate Vehicle via QR';
}
