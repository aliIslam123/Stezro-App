import { prisma } from "../src/lib/prisma.js";

type Block = { type: "text" | "heading" | "note" | "table"; en?: string; ar?: string; rows?: string[][]; rowsAr?: string[][] };
const text = (en: string, ar: string): Block => ({ type: "text", en, ar });
const heading = (en: string, ar: string): Block => ({ type: "heading", en, ar });
const note = (en: string, ar: string): Block => ({ type: "note", en, ar });

type Article = {
  slug: string;
  section: string;
  title: string;
  titleAr: string;
  summary: string;
  summaryAr: string;
  make?: string;
  blocks: Block[];
};

/** General owner guidance to start from. Admins edit, replace or archive it in Owner's Edition. */
const ARTICLES: Article[] = [
  {
    slug: "first-chapter",
    section: "FIRST_CHAPTER",
    title: "The First Chapter",
    titleAr: "الفصل الأول",
    summary: "What to do in your first weeks with the vehicle.",
    summaryAr: "ما الذي تفعله في أسابيعك الأولى مع السيارة.",
    blocks: [
      text(
        "Your Logbook already holds the identity of the vehicle and its documented starting condition. What you add from here is what makes it valuable later.",
        "سجل سيارتك يحتوي بالفعل على هويتها وحالتها الموثقة عند البداية. ما تضيفه من الآن هو ما يعطيه قيمة لاحقًا."
      ),
      heading("In the first week", "في الأسبوع الأول"),
      text(
        "Read chapters 02, 06 and 07. Set the tyre pressures to the values on the driver's door label. Check that your insurance and licence dates in the Warranty Wallet match your papers.",
        "اقرأ الفصول 02 و06 و07. اضبط ضغط الإطارات على القيم المكتوبة في ملصق باب السائق. وراجع أن تواريخ التأمين والرخصة في محفظة الضمان تطابق أوراقك."
      ),
      heading("In the first three months", "في أول ثلاثة أشهر"),
      text(
        "Update the mileage once a month and upload every invoice. Pulse reminders are based on what is recorded, so a missing update means a late reminder.",
        "حدّث قراءة العداد مرة كل شهر وارفع كل فاتورة. تذكيرات Pulse مبنية على المسجل فقط، فأي تحديث ناقص يعني تذكيرًا متأخرًا."
      ),
      note("Something feels different from the day you received it? Write to Sterzo from Profile, then Support.", "لاحظت شيئًا مختلفًا عن يوم الاستلام؟ راسل ستيرزو من حسابي ثم الدعم."),
    ],
  },
  {
    slug: "cost-to-own-bmw",
    section: "COST_TO_OWN",
    title: "Cost-to-Own Snapshot",
    titleAr: "ملخص تكلفة الامتلاك",
    summary: "Example yearly running costs for about 15,000 km.",
    summaryAr: "مثال لتكاليف التشغيل السنوية لحوالي 15,000 كم.",
    make: "BMW",
    blocks: [
      text(
        "An illustration to help you plan, not a quote. Your partner sets the real price for your vehicle.",
        "مثال توضيحي يساعدك على التخطيط وليس عرض سعر. الشريك هو من يحدد السعر الفعلي لسيارتك."
      ),
      {
        type: "table",
        rows: [
          ["Item", "Example, EGP"],
          ["Oil and filter service", "6,500 – 9,500"],
          ["Cabin and air filters", "2,500 – 4,500"],
          ["Brake fluid (every 2 years)", "1,800 – 3,000"],
          ["Washing and care", "6,000 – 12,000"],
        ],
        rowsAr: [
          ["البند", "مثال بالجنيه"],
          ["تغيير الزيت والفلتر", "6,500 – 9,500"],
          ["فلتر الهواء والتكييف", "2,500 – 4,500"],
          ["زيت الفرامل (كل سنتين)", "1,800 – 3,000"],
          ["الغسيل والعناية", "6,000 – 12,000"],
        ],
      },
      note("Insurance, licence and fuel depend on you, so they are not included.", "التأمين والترخيص والوقود تختلف من مالك لآخر ولذلك غير محسوبة هنا."),
    ],
  },
  {
    slug: "future-costs",
    section: "FUTURE_COSTS",
    title: "Future Potential Costs",
    titleAr: "تكاليف محتملة مستقبلًا",
    summary: "Parts that wear with age and mileage, so nothing is a surprise.",
    summaryAr: "أجزاء تستهلك مع العمر والمسافة، حتى لا يفاجئك شيء.",
    blocks: [
      text(
        "These are normal wear items, not faults. When each one is due depends on how and where you drive.",
        "هذه أجزاء استهلاكية طبيعية وليست أعطالًا. وموعد كل منها يعتمد على أسلوب القيادة ومكانها."
      ),
      {
        type: "table",
        rows: [
          ["Part", "Often reviewed around"],
          ["Battery", "3 – 5 years, sooner in the heat"],
          ["Tyres", "40,000 – 60,000 km or 5 years"],
          ["Front brake pads", "30,000 – 60,000 km"],
          ["Suspension bushes", "80,000 km on rough roads"],
          ["Coolant", "As your maintenance book states"],
        ],
        rowsAr: [
          ["الجزء", "تتم مراجعته غالبًا عند"],
          ["البطارية", "3 – 5 سنوات، وأقل مع الحرارة"],
          ["الإطارات", "40,000 – 60,000 كم أو 5 سنوات"],
          ["تيل الفرامل الأمامي", "30,000 – 60,000 كم"],
          ["جلب العفشة", "80,000 كم على الطرق السيئة"],
          ["سائل التبريد", "حسب كتيب صيانة السيارة"],
        ],
      },
      note("The interval in your maintenance book always comes first.", "الموعد المكتوب في كتيب الصيانة له الأولوية دائمًا."),
    ],
  },
  {
    slug: "dont-ruin-it",
    section: "DONT_RUIN_IT",
    title: "Don't Ruin It",
    titleAr: "حافظ عليها",
    summary: "Everyday habits that cost owners money.",
    summaryAr: "عادات يومية تكلف المالك كثيرًا.",
    blocks: [
      heading("Let the oil warm up", "اترك الزيت يسخن"),
      text(
        "Drive gently for the first ten minutes. Oil warms up more slowly than the coolant gauge suggests.",
        "قد بهدوء في أول عشر دقائق. الزيت يسخن أبطأ مما يوحي به مؤشر الحرارة."
      ),
      heading("Skip the roadside wash cloth", "ابتعد عن فوطة الغسيل في الشارع"),
      text(
        "Dust in a dry cloth scratches clear coat. Rinse first, then use a clean microfibre mitt.",
        "التراب في الفوطة الجافة يخدش الطلاء. اشطف السيارة أولًا ثم استخدم فوطة مايكروفايبر نظيفة."
      ),
      heading("Do not ignore low tyre pressure", "لا تتجاهل انخفاض ضغط الإطارات"),
      text(
        "Low pressure on a hot road is how tyres fail. Check them cold, at least once a month and before travel.",
        "انخفاض الضغط على طريق ساخن سبب رئيسي لانفجار الإطارات. راجعها وهي باردة مرة كل شهر على الأقل وقبل السفر."
      ),
      heading("Use the fuel the car asks for", "استخدم الوقود المناسب"),
      text(
        "The required octane is written inside the fuel flap. Lower octane can reduce power and increase wear.",
        "رقم الأوكتين المطلوب مكتوب داخل غطاء التنك. الأوكتين الأقل قد يقلل القوة ويزيد الاستهلاك."
      ),
    ],
  },
  {
    slug: "know-the-warning",
    section: "KNOW_THE_WARNING",
    title: "Know the Warning",
    titleAr: "افهم التحذير",
    summary: "What to do when a light comes on.",
    summaryAr: "ماذا تفعل عندما تضيء لمبة تحذير.",
    blocks: [
      heading("Red: stop when it is safe", "أحمر: توقف عندما يكون ذلك آمنًا"),
      text(
        "Oil pressure, coolant temperature or brake warnings mean stop, switch off and call for help. Do not drive on to the next exit.",
        "تحذيرات ضغط الزيت أو حرارة المحرك أو الفرامل تعني توقف وأطفئ المحرك واطلب المساعدة. لا تكمل حتى المخرج التالي."
      ),
      heading("Yellow: check soon", "أصفر: افحص قريبًا"),
      text(
        "A steady engine light means book a diagnostic check. If it flashes, ease off and have the car checked before driving further.",
        "لمبة المحرك الثابتة تعني احجز فحصًا. أما إذا كانت تومض فخفف السرعة وافحص السيارة قبل الاستمرار."
      ),
      heading("Green or blue: information", "أخضر أو أزرق: معلومة"),
      text("A system is switched on. Nothing to repair.", "نظام يعمل الآن. لا يوجد ما يحتاج إصلاحًا."),
      note("Your owner's manual has the exact meaning of every symbol in your vehicle.", "كتيب المالك يوضح المعنى الدقيق لكل رمز في سيارتك."),
    ],
  },
  {
    slug: "hidden-in-plain-sight",
    section: "HIDDEN_IN_PLAIN_SIGHT",
    title: "Hidden in Plain Sight",
    titleAr: "أمام عينك",
    summary: "Small details most owners miss.",
    summaryAr: "تفاصيل صغيرة تفوت أغلب الملاك.",
    blocks: [
      heading("The tyre has a date", "الإطار عليه تاريخ"),
      text(
        "Find four digits after DOT on the sidewall: 2324 means week 23 of 2024. Ask for a recent date when you buy.",
        "ابحث عن أربعة أرقام بعد كلمة DOT على جانب الإطار: 2324 تعني الأسبوع 23 من سنة 2024. اطلب تاريخًا حديثًا عند الشراء."
      ),
      heading("The arrow beside the fuel gauge", "السهم بجانب مؤشر الوقود"),
      text("It points to the side of the car with the fuel flap.", "يشير إلى الجهة التي يوجد بها غطاء التنك."),
      heading("The key has a key", "المفتاح بداخله مفتاح"),
      text(
        "Most smart keys hide a metal blade for the driver's door. Try it once before you need it.",
        "أغلب المفاتيح الذكية بداخلها نصل معدني لباب السائق. جربه مرة قبل أن تحتاجه."
      ),
    ],
  },
];

const SOURCE = "General owner guidance. Your maintenance book and owner's manual come first.";

export async function seedArticles() {
  for (const [displayOrder, { blocks, ...article }] of ARTICLES.entries()) {
    await prisma.ownersEditionArticle.upsert({
      where: { slug: article.slug },
      update: {},
      create: { ...article, blocksJson: JSON.stringify(blocks), displayOrder, status: "PUBLISHED", isTechnical: false, sourceNote: SOURCE },
    });
  }
}

/** Published without figures nobody has checked. The versions with figures wait as drafts for a specialist. */
const PLAIN: Record<string, { summary: string; summaryAr: string; blocks: Block[] }> = {
  "cost-to-own-bmw": {
    summary: "What to plan for in a normal year.",
    summaryAr: "ما الذي تخطط له في سنة عادية.",
    blocks: [
      text(
        "Plan for one routine service a year, filters, brake fluid when your maintenance book asks for it, and regular washing. Insurance, licence and fuel depend on you.",
        "خطط لصيانة دورية مرة في السنة، والفلاتر، وزيت الفرامل عندما يطلبه كتيب الصيانة، والغسيل المنتظم. أما التأمين والترخيص والوقود فتختلف من مالك لآخر."
      ),
      heading("How to know the real figure", "كيف تعرف الرقم الحقيقي"),
      text(
        "Ask for a price in Access before you book. Every invoice you add to the Logbook builds the true yearly cost of your own vehicle.",
        "اطلب السعر من قسم Access قبل الحجز. وكل فاتورة تضيفها إلى السجل توضح لك التكلفة السنوية الحقيقية لسيارتك."
      ),
    ],
  },
  "future-costs": {
    summary: "Parts that wear with age and mileage, so nothing is a surprise.",
    summaryAr: "أجزاء تستهلك مع العمر والمسافة، حتى لا يفاجئك شيء.",
    blocks: [
      text(
        "The battery, tyres, brake pads, suspension bushes and coolant all wear with time. These are normal wear items, not faults.",
        "البطارية والإطارات وتيل الفرامل وجلب العفشة وسائل التبريد كلها تستهلك مع الوقت. هذه أجزاء استهلاكية طبيعية وليست أعطالًا."
      ),
      heading("When is each one due?", "متى يحين موعد كل منها؟"),
      text(
        "It depends on how and where you drive. Ask your partner to measure them at every service and write the result in your Logbook.",
        "يعتمد ذلك على أسلوب القيادة ومكانها. اطلب من المركز قياسها في كل صيانة وكتابة النتيجة في سجل سيارتك."
      ),
      note("The interval in your maintenance book always comes first.", "الموعد المكتوب في كتيب الصيانة له الأولوية دائمًا."),
    ],
  },
};

export async function reviewArticles() {
  const old = await prisma.ownersEditionArticle.findMany({
    where: { slug: { in: ARTICLES.map((a) => a.slug) }, OR: [{ reviewedBy: "Pending specialist review" }, { sourceNote: SOURCE }] },
  });
  for (const a of old) {
    const plain = PLAIN[a.slug];
    if (plain) {
      const { id: _id, createdAt: _c, updatedAt: _u, ...copy } = a;
      const slug = `${a.slug}-figures`;
      await prisma.ownersEditionArticle.upsert({
        where: { slug },
        update: {},
        create: { ...copy, slug, status: "REVIEW", isTechnical: true, reviewedBy: null, sourceNote: "Example figures. Needs a named specialist and a source for each number." },
      });
    }
    await prisma.ownersEditionArticle.update({
      where: { id: a.id },
      data: {
        isTechnical: false, reviewedBy: null, sourceNote: SOURCE,
        ...(plain ? { summary: plain.summary, summaryAr: plain.summaryAr, blocksJson: JSON.stringify(plain.blocks) } : {}),
      },
    });
  }
}
