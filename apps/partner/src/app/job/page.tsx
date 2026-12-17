"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError } from "@/ui/api";
import { carName, ltr, useUi } from "@/ui/core";
import { Button, Card, Chip, Facts, Note } from "@/ui/kit";
import { Switches, Wordmark } from "@/ui/shell";
import { useStates } from "@/ui/states";

const NEXT: Record<string, string> = { ASSIGNED: "ON_THE_WAY", ON_THE_WAY: "ARRIVED", ARRIVED: "COMPLETED" };
const SEND_EVERY_MS = 20_000;

/**
 * One job, one driver, no account. The key sits after "#", so it never reaches a server log.
 * Location is sent only while this page is open, the driver is on the way, and they turned it on.
 */
export default function JobPage() {
  const { t, pick, egp, fail } = useUi();
  const { state } = useStates();
  const [token, setToken] = useState<string | null>(null);
  const [job, setJob] = useState<any>(null);
  const [problem, setProblem] = useState<"ended" | "offline" | null>(null);
  const [sure, setSure] = useState(false);

  useEffect(() => {
    const key = window.location.hash.slice(1);
    setToken(key);
    if (!key) setProblem("ended");
  }, []);

  const call = useCallback((path: string, method = "GET", body?: unknown) => api(path, method, body, { "x-job-token": token! }), [token]);

  const load = useCallback(async () => {
    if (!token) return;
    try {
      const fresh = await call("/driver/job");
      setJob(fresh);
      setProblem(null);
    } catch (e) {
      const ended = e instanceof ApiError && e.code === "JOB_LINK_INVALID";
      setJob((old: any) => (ended && old?.status !== "COMPLETED" ? null : old));
      setProblem((old) => (ended ? "ended" : (old ?? "offline")));
    }
  }, [token, call]);

  const finished = job?.status === "COMPLETED";
  useEffect(() => {
    if (finished) return;
    load();
    const timer = setInterval(load, 20_000);
    return () => clearInterval(timer);
  }, [load, finished]);

  const step = async () => {
    const status = NEXT[job.status];
    if (status === "COMPLETED" && !sure) return setSure(true);
    const res = await call("/driver/job/status", "POST", { status });
    setJob({ ...job, ...res });
    setSure(false);
  };

  const words: Record<string, string> = {
    ASSIGNED: t("On My Way", "أنا في الطريق"),
    ON_THE_WAY: t("Arrived", "وصلت"),
    ARRIVED: sure ? t("Yes, the job is done", "نعم، انتهت المهمة") : t("Complete Service", "إنهاء الخدمة"),
  };
  const place = (p: any) =>
    p && (
      <a href={`https://www.google.com/maps/dir/?api=1&destination=${p.latitude},${p.longitude}`} target="_blank" rel="noreferrer" className="text-gold underline-offset-4 hover:underline">
        {p.text || t("Open directions", "فتح الاتجاهات")}
      </a>
    );

  return (
    <div className="mx-auto flex min-h-screen max-w-md flex-col p-4">
      <header className="flex items-center justify-between pb-6">
        <Wordmark className="w-28" />
        <div className="flex">
          <Switches />
        </div>
      </header>
      {finished ? (
        <Card className="p-6 text-center">
          <h1 className="text-xl font-semibold">{t("Job complete. Thank you.", "انتهت المهمة. شكرًا لك.")}</h1>
          <p className="mt-2 text-sm text-soft">{t("You can close this page.", "يمكنك إغلاق هذه الصفحة.")}</p>
        </Card>
      ) : problem && !job ? (
        <Card className="p-6 text-center">
          <h1 className="text-xl font-semibold">{problem === "ended" ? t("This job link has ended", "انتهى رابط هذه المهمة") : t("No connection", "لا يوجد اتصال")}</h1>
          <p className="mt-2 text-sm text-soft">{problem === "ended" ? t("Ask your dispatcher for a new link.", "اطلب رابطًا جديدًا من مسؤول التشغيل.") : t("Check the internet. It tries again by itself.", "تأكد من الإنترنت. ستتم المحاولة تلقائيًا.")}</p>
        </Card>
      ) : !job ? (
        <Card className="h-64 animate-pulse">{null}</Card>
      ) : (
        <>
          <div className="mb-4 flex items-start justify-between gap-3">
            <div>
              <h1 className="text-2xl font-semibold">{pick(job.label, job.labelAr)}</h1>
              <p className="text-sm text-soft">{ltr(job.reference)} · {job.partnerName}</p>
            </div>
            <Chip tone={state("roadside", job.status).tone}>{state("roadside", job.status).label}</Chip>
          </div>
          <Card className="px-5 py-2">
            <Facts
              rows={[
                [t("Vehicle", "السيارة"), [carName(job.vehicle), job.vehicle.color].filter(Boolean).join(" · ")],
                [t("Plate", "رقم اللوحة"), job.vehicle.plateNumber],
                [t("Go to", "اذهب إلى"), place(job.pickup)],
                [t("Then take it to", "ثم انقلها إلى"), place(job.destination)],
                [t("Customer", "العميل"), <a key="c" href={`tel:${job.customer.phone}`} className="text-gold hover:underline">{job.customer.name} · {ltr(job.customer.phone)}</a>],
                [t("Note", "ملاحظة"), job.notes],
                [t("Price", "السعر"), job.priceEgp && egp(job.priceEgp)],
                [t("Dispatcher", "مسؤول التشغيل"), <a key="d" href={`tel:${job.partnerPhone}`} className="text-gold hover:underline">{ltr(job.partnerPhone)}</a>],
              ]}
            />
          </Card>
          {job.status === "ON_THE_WAY" && <ShareLocation send={(body) => call("/driver/job/location", "POST", body)} />}
          {problem === "offline" && <p className="mt-4 text-center text-sm text-wait">{t("No connection. Showing the last details.", "لا يوجد اتصال. تظهر آخر بيانات.")}</p>}
          {/* Stays within thumb reach on a phone held in one hand. */}
          <div className="sticky bottom-0 mt-auto bg-page pb-4 pt-5">
            <Button className="min-h-14 w-full !text-base" onClick={() => step().catch((e) => (fail(e), load()))}>
              {words[job.status]}
            </Button>
            {sure && (
              <Button look="text" className="mt-1 w-full" onClick={() => setSure(false)}>
                {t("Not yet", "ليس بعد")}
              </Button>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function ShareLocation({ send }: { send: (body: { latitude: number; longitude: number }) => Promise<unknown> }) {
  const { t } = useUi();
  const [on, setOn] = useState(false);
  const [at, setAt] = useState<Date | null>(null);
  const [denied, setDenied] = useState(false);
  const sender = useRef(send);
  sender.current = send;

  useEffect(() => {
    if (!on) return;
    let last = 0;
    const watch = navigator.geolocation.watchPosition(
      ({ coords }) => {
        if (Date.now() - last < SEND_EVERY_MS) return;
        last = Date.now();
        sender.current({ latitude: coords.latitude, longitude: coords.longitude }).then(
          () => setAt(new Date()),
          () => (last = 0)
        );
      },
      (e) => {
        if (e.code !== e.PERMISSION_DENIED) return;
        setDenied(true);
        setOn(false);
      },
      { enableHighAccuracy: true, maximumAge: 10_000 }
    );
    return () => navigator.geolocation.clearWatch(watch);
  }, [on]);

  return (
    <Card className="mt-4 space-y-3 p-5">
      <label className="flex items-center justify-between gap-4 text-sm font-semibold">
        {t("Share my location with the customer", "مشاركة موقعي مع العميل")}
        <input type="checkbox" checked={on} onChange={(e) => (setDenied(false), setOn(e.target.checked))} className="h-6 w-6 shrink-0 accent-[rgb(var(--gold))]" />
      </label>
      <p className="text-sm text-soft">
        {on && at
          ? t(`Last update ${at.toLocaleTimeString("en-GB")}`, `آخر تحديث ${at.toLocaleTimeString("en-GB")}`)
          : t("Optional. Works only while this page is open, and stops when you arrive.", "اختياري. تعمل فقط أثناء فتح هذه الصفحة وتتوقف عند الوصول.")}
      </p>
      {denied && <Note>{t("Your phone did not allow location. You can continue without it.", "لم يسمح الهاتف بالموقع. يمكنك الاستمرار بدونه.")}</Note>}
    </Card>
  );
}
