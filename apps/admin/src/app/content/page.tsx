"use client";

import { ApiError } from "@/ui/api";
import { carName, ltr, useData, useParam, useUi } from "@/ui/core";
import { Button, Card, Chip, Empty, Facts, List, Load, Note, Page, Panel, send, Split, Tabs, useAsk, type Field, type Tone } from "@/ui/kit";
import { MediaGrid } from "../vehicles/workspace";

type Block = { type: string; en?: string; ar?: string; rows?: string[][]; rowsAr?: string[][] };
type Article = {
  id: string;
  section: string;
  title: string;
  titleAr: string | null;
  summary: string | null;
  summaryAr: string | null;
  blocks: Block[];
  make: string | null;
  model: string | null;
  yearFrom: number | null;
  yearTo: number | null;
  sourceNote: string | null;
  reviewedBy: string | null;
  status: string;
  isTechnical: boolean;
  displayOrder: number;
  updatedAt: string;
};

/** One paragraph per block, with a blank line between: "# " is a heading, "> " a note, "| " a table row. */
const toText = (blocks: Block[], lang: "en" | "ar") =>
  blocks
    .map((b) => {
      const text = b[lang] ?? "";
      if (b.type === "table") return ((lang === "ar" ? b.rowsAr : undefined) ?? b.rows ?? []).map((r) => `| ${r.join(" | ")}`).join("\n");
      return b.type === "heading" ? `# ${text}` : b.type === "note" ? `> ${text}` : text;
    })
    .join("\n\n");

const split = (text: string) =>
  text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
const rowsOf = (p: string) =>
  p.split("\n").map((l) =>
    l
      .replace(/^\|/, "")
      .split("|")
      .map((c) => c.trim())
      .slice(0, 4)
  );
const kindOf = (p: string) => (p.startsWith("|") ? "table" : p.startsWith("# ") ? "heading" : p.startsWith("> ") ? "note" : "text");

function toBlocks(en: string, ar: string): Block[] {
  const a = split(en);
  const b = split(ar);
  if (b.length && (a.length !== b.length || a.some((p, i) => kindOf(p) !== kindOf(b[i])))) {
    throw new ApiError("BLOCKS", "The English and Arabic texts need the same paragraphs in the same order.", "يجب أن يحتوي النصان الإنجليزي والعربي على نفس الفقرات وبنفس الترتيب.");
  }
  return a.map((p, i) => {
    const type = kindOf(p);
    if (type === "table") return { type, en: "", ar: "", rows: rowsOf(p), ...(b[i] ? { rowsAr: rowsOf(b[i]) } : {}) };
    const clean = (s = "") => s.replace(/^(# |> )/, "");
    return { type, en: clean(p), ar: clean(b[i]) };
  });
}

const WAITING = ["DRAFT", "REVIEW", "APPROVED"];

export default function ContentPage() {
  const { t, pick, date } = useUi();
  const [tab, setTab] = useParam("tab");
  const [id, setId] = useParam("id");
  const [vehicleId, setVehicleId] = useParam("vehicle");
  const articles = useData<{ items: Article[] }>("/admin/articles");
  const vehicles = useData<{ items: any[] }>(tab === "media" ? "/admin/vehicles" : null, 120);
  const vehicle = useData(tab === "media" && vehicleId ? `/admin/vehicles/${vehicleId}` : null);
  const [dialog, ask] = useAsk();
  const view = tab ?? "articles";

  const sections: [string, string][] = [
    ["FIRST_CHAPTER", t("First Chapter", "الفصل الأول")],
    ["COST_TO_OWN", t("Cost to Own", "تكلفة الامتلاك")],
    ["FUTURE_COSTS", t("Future Costs", "التكاليف القادمة")],
    ["DONT_RUIN_IT", t("Don't Ruin It", "لا تفسدها")],
    ["KNOW_THE_WARNING", t("Know the Warning", "اعرف التحذير")],
    ["HIDDEN_IN_PLAIN_SIGHT", t("Hidden in Plain Sight", "مخفي أمام عينيك")],
  ];
  const section = (s: string) => sections.find(([k]) => k === s)?.[1] ?? s;
  const words: Record<string, [string, Tone]> = {
    DRAFT: [t("Draft", "مسودة"), "calm"],
    REVIEW: [t("In review", "قيد المراجعة"), "wait"],
    APPROVED: [t("Approved", "معتمد"), "wait"],
    PUBLISHED: [t("Published", "منشور"), "good"],
    ARCHIVED: [t("Archived", "مؤرشف"), "calm"],
  };
  const status = (s: string) => <Chip tone={words[s]?.[1]}>{words[s]?.[0] ?? s}</Chip>;
  const move = (a: Article, to: string) => send(`/admin/articles/${a.id}`, "PATCH", { status: to });
  /** What still has to be written before the next step. */
  const missing = (a: Article) => !a.sourceNote || (a.isTechnical && !a.reviewedBy);

  const fields = (a?: Article): Field[] => [
    { name: "section", label: t("Section", "القسم"), type: "select", options: sections, value: a?.section, required: true, half: true },
    { name: "displayOrder", label: t("Order", "الترتيب"), type: "number", value: a?.displayOrder, half: true },
    { name: "title", label: t("Title (English)", "العنوان بالإنجليزية"), value: a?.title, required: true, half: true },
    { name: "titleAr", label: t("Title (Arabic)", "العنوان بالعربية"), value: a?.titleAr, half: true, clears: true },
    { name: "summary", label: t("Summary (English)", "الملخص بالإنجليزية"), value: a?.summary, half: true, clears: true },
    { name: "summaryAr", label: t("Summary (Arabic)", "الملخص بالعربية"), value: a?.summaryAr, half: true, clears: true },
    {
      name: "bodyEn",
      label: t("Text (English)", "النص بالإنجليزية"),
      type: "textarea",
      rows: 10,
      required: true,
      value: a && toText(a.blocks, "en"),
      hint: t("Leave a blank line between paragraphs. Start a heading with #, a note with >, and each table row with |", "اترك سطرًا فارغًا بين الفقرات. ابدأ العنوان بعلامة # والملاحظة بعلامة > وكل صف في الجدول بعلامة |"),
    },
    { name: "bodyAr", label: t("Text (Arabic)", "النص بالعربية"), type: "textarea", rows: 10, value: a && toText(a.blocks, "ar").trim() },
    { name: "make", label: t("Only for make", "لماركة محددة"), value: a?.make, half: true, clears: true, hint: t("Empty shows it to every vehicle", "اتركه فارغًا ليظهر لكل السيارات") },
    { name: "model", label: t("Only for model", "لموديل محدد"), value: a?.model, half: true, clears: true },
    { name: "yearFrom", label: t("From year", "من سنة"), type: "number", value: a?.yearFrom, half: true, clears: true },
    { name: "yearTo", label: t("To year", "إلى سنة"), type: "number", value: a?.yearTo, half: true, clears: true },
    { name: "sourceNote", label: t("Source", "المصدر"), value: a?.sourceNote, clears: true, hint: t("Needed before publishing", "مطلوب قبل النشر") },
    { name: "isTechnical", label: t("It gives technical advice", "يحتوي على نصيحة فنية"), hint: t("A specialist approves it before publishing.", "يعتمده مختص قبل النشر."), type: "check", value: a?.isTechnical ?? true },
    { name: "reviewedBy", label: t("Reviewed by", "راجعه"), value: a?.reviewedBy, clears: true, hint: t("The specialist who checked the facts", "المختص الذي راجع المعلومات"), show: (v) => v.isTechnical },
  ];
  const body = ({ bodyEn, bodyAr, ...rest }: Record<string, any>) => ({ ...rest, blocks: toBlocks(bodyEn, bodyAr ?? "") });

  const edit = (a: Article) =>
    ask({ title: t("Edit article", "تعديل المقال"), wide: true, fields: fields(a), submit: t("Save", "حفظ"), done: t("Article saved.", "تم حفظ المقال."), run: async (v) => send(`/admin/articles/${a.id}`, "PATCH", body(v)) });

  return (
    <Page
      title={t("Media & Content", "الصور والمحتوى")}
      text={t("Owner's Edition articles and each vehicle's photos and films.", "مقالات دليل المالك وصور وأفلام كل سيارة.")}
      action={
        <Button
          onClick={() =>
            ask({
              title: t("Create article", "إنشاء مقال"),
              text: t("It starts as a draft.", "يبدأ كمسودة."),
              wide: true,
              fields: fields(),
              submit: t("Save draft", "حفظ المسودة"),
              done: t("Draft saved.", "تم حفظ المسودة."),
              run: async (v) => send("/admin/articles", "POST", body(v)),
            })
          }
        >
          {t("Create article", "إنشاء مقال")}
        </Button>
      }
    >
      <Tabs
        value={view}
        onChange={(v) => setTab(v === "articles" ? null : v, { id: null })}
        items={[
          ["articles", t("Articles", "المقالات")],
          ["drafts", t("Not published yet", "لم تُنشر بعد"), articles.data?.items.filter((a) => WAITING.includes(a.status)).length],
          ["media", t("Vehicle media", "صور السيارات")],
        ]}
      />
      {view === "media" ? (
        <Load from={vehicles}>
          {({ items }) => (
            <Card>
              <label className="block border-b border-line p-4 text-sm text-soft">
                {t("Vehicle", "السيارة")}
                <select value={vehicleId ?? ""} onChange={(e) => setVehicleId(e.target.value || null)} className="mt-1.5 block h-11 w-full max-w-md rounded-lg border border-line bg-field px-3 text-base text-ink sm:text-sm">
                  <option value="">{t("Choose a vehicle", "اختر سيارة")}</option>
                  {items.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.make} {v.model} · {v.sterzoId}
                    </option>
                  ))}
                </select>
              </label>
              {!vehicleId ? (
                <Empty title={t("Choose a vehicle to see its photos and films.", "اختر سيارة لعرض صورها وأفلامها.")} />
              ) : vehicle.data ? (
                vehicle.data.media.length ? (
                  <MediaGrid items={vehicle.data.media} ask={ask} />
                ) : (
                  <Empty title={t(`No media for ${carName(vehicle.data)} yet.`, `لا توجد صور لسيارة ${carName(vehicle.data)} بعد.`)} text={t("Add it from the vehicle page.", "أضفها من صفحة السيارة.")} />
                )
              ) : null}
            </Card>
          )}
        </Load>
      ) : (
        <Load from={articles}>
          {({ items }) => {
            const a = items.find((x) => x.id === id);
            return (
              <Split
                panel={
                  a && (
                    <Panel title={pick(a.title, a.titleAr)} text={section(a.section)} onClose={() => setId(null)}>
                      {status(a.status)}
                      <Facts
                        rows={[
                          [t("Summary", "الملخص"), pick(a.summary, a.summaryAr)],
                          [t("Shown to", "تظهر لـ"), a.make ? ltr([a.make, a.model, a.yearFrom && `${a.yearFrom}–${a.yearTo ?? ""}`].filter(Boolean).join(" ")) : t("Every vehicle", "كل السيارات")],
                          [t("Source", "المصدر"), a.sourceNote],
                          [t("Reviewed by", "راجعه"), a.reviewedBy],
                          [t("Last change", "آخر تعديل"), date(a.updatedAt)],
                          [t("Arabic", "العربية"), a.titleAr && a.blocks.some((b) => b.ar || b.rowsAr) ? t("Complete", "مكتملة") : t("Missing", "ناقصة")],
                        ]}
                      />
                      {WAITING.includes(a.status) && missing(a) && <Note>{a.isTechnical ? t("Add the source and the reviewer before approval.", "أضف المصدر واسم المراجع قبل الاعتماد.") : t("Add the source before publishing.", "أضف المصدر قبل النشر.")}</Note>}
                      <div className="grid gap-2">
                        {/* A technical article goes through a specialist. The rest needs only its source. */}
                        {a.isTechnical && a.status === "DRAFT" && <Button onClick={() => move(a, "REVIEW")}>{t("Send for review", "إرسال للمراجعة")}</Button>}
                        {a.isTechnical && a.status === "REVIEW" && <Button disabled={missing(a)} onClick={() => move(a, "APPROVED")}>{t("Approve", "اعتماد")}</Button>}
                        {(a.isTechnical ? a.status === "APPROVED" : WAITING.includes(a.status)) && <Button disabled={missing(a)} onClick={() => move(a, "PUBLISHED")}>{t("Publish", "نشر")}</Button>}
                        <Button look="line" onClick={() => edit(a)}>{t("Edit article", "تعديل المقال")}</Button>
                        {a.status === "REVIEW" && <Button look="line" onClick={() => move(a, "DRAFT")}>{t("Send back", "إعادة للكاتب")}</Button>}
                        {a.status === "PUBLISHED" && <Button look="line" onClick={() => move(a, "DRAFT")}>{t("Unpublish", "إلغاء النشر")}</Button>}
                        {a.status === "ARCHIVED" ? (
                          <Button look="line" onClick={() => move(a, "DRAFT")}>{t("Restore as draft", "استعادة كمسودة")}</Button>
                        ) : (
                          a.status !== "PUBLISHED" && <Button look="bad" onClick={() => move(a, "ARCHIVED")}>{t("Archive", "أرشفة")}</Button>
                        )}
                      </div>
                    </Panel>
                  )
                }
              >
                <List
                  key={view}
                  rows={view === "drafts" ? items.filter((x) => WAITING.includes(x.status)) : items}
                  selected={id}
                  onSelect={setId}
                  search={(x) => `${x.title} ${x.titleAr ?? ""} ${x.make ?? ""}`}
                  empty={view === "drafts" ? t("No drafts are waiting.", "لا توجد مسودات في الانتظار.") : t("No articles yet.", "لا توجد مقالات بعد.")}
                  columns={[
                    { head: t("Article", "المقال"), cell: (x) => pick(x.title, x.titleAr) },
                    { head: t("Section", "القسم"), cell: (x) => section(x.section) },
                    { head: t("Shown to", "تظهر لـ"), cell: (x) => (x.make ? ltr([x.make, x.model].filter(Boolean).join(" ")) : t("Every vehicle", "كل السيارات")) },
                    { head: t("Status", "الحالة"), cell: (x) => status(x.status) },
                  ]}
                />
              </Split>
            );
          }}
        </Load>
      )}
      {dialog}
    </Page>
  );
}
