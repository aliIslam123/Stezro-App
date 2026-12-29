import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma.js";
import { authenticate, requireRole } from "../lib/auth.js";
import { createNotification, notifyAdmins, resolveActions } from "../lib/audit.js";
import { fail, forbidden, notFound } from "../lib/errors.js";
import { assertOwnUpload, fileUrl } from "../lib/files.js";
import { realtimeHub } from "../lib/realtime.js";
import { reference } from "../lib/reference.js";
import { ownedVehicle } from "../lib/ownership.js";
import { offerFits } from "./bookings.js";

const include = {
  customer: { include: { user: { select: { id: true, name: true, phone: true } } } },
  vehicle: { select: { id: true, sterzoId: true, vin: true, make: true, model: true, year: true } },
  partner: { select: { id: true, userId: true, businessName: true, businessNameAr: true, phone: true } },
  product: { select: { id: true, name: true, nameAr: true, imagePath: true, priceEgp: true } },
} satisfies Prisma.ProductRequestInclude;
type Full = Prisma.ProductRequestGetPayload<{ include: typeof include }>;

const CLOSED = ["COMPLETED", "DECLINED", "CANCELLED"];

function view(r: Full, role: string) {
  const { photoPath, partner, customer, vehicle, product, ...rest } = r;
  const { vin, ...facts } = vehicle;
  const closed = CLOSED.includes(r.status);
  return {
    ...rest,
    photoUrl: fileUrl(photoPath),
    // Matching a part needs the full VIN; nothing else does.
    vehicle: role === "PARTNER" && !closed ? { ...facts, vin } : facts,
    partner: partner && {
      id: partner.id,
      businessName: partner.businessName,
      businessNameAr: partner.businessNameAr,
      phone: partner.phone,
    },
    product: product && {
      id: product.id,
      name: product.name,
      nameAr: product.nameAr,
      priceEgp: product.priceEgp,
      imageUrl: fileUrl(product.imagePath),
    },
    customer: { name: customer.user.name, phone: role === "PARTNER" && closed ? null : customer.user.phone },
  };
}

async function load(id: string, user: { accountType: string; customerId?: string; partnerId?: string }) {
  const r = (await prisma.productRequest.findUnique({ where: { id }, include })) ?? notFound("Request");
  if (user.accountType === "CUSTOMER" && r.customerId !== user.customerId) forbidden();
  if (user.accountType === "PARTNER" && r.partnerId !== user.partnerId) forbidden();
  return r;
}

async function announce(r: Full, to: "CUSTOMER" | "PARTNER", title: string, titleAr: string, isAction = false) {
  await resolveActions(r.id);
  const userId = to === "CUSTOMER" ? r.customer.user.id : r.partner?.userId;
  if (userId) {
    await createNotification({
      userId,
      type: "PRODUCT_REQUEST_UPDATED",
      title,
      titleAr,
      body: `${r.reference} · ${r.itemName}`,
      bodyAr: `${r.reference} · ${r.itemName}`,
      deepLink: to === "CUSTOMER" ? `/product-requests/${r.id}` : `/products?id=${r.id}`,
      referenceId: r.id,
      vehicleId: r.vehicleId,
      isAction,
    });
  }
  const payload = { productRequestId: r.id };
  realtimeHub.publish({ type: "product.updated", targetUserIds: [r.customer.user.id], payload });
  realtimeHub.publish({
    type: "product.updated",
    targetPartnerId: r.partnerId ?? "unrouted",
    targetRoles: ["ADMIN", "PARTNER"],
    payload,
  });
}

const NEXT: Record<string, Record<string, string[]>> = {
  CUSTOMER: { REQUESTED: ["CANCELLED"], QUOTED: ["ACCEPTED", "CANCELLED"], ACCEPTED: ["CANCELLED"] },
  PARTNER: {
    REQUESTED: ["DECLINED"],
    QUOTED: ["DECLINED"],
    ACCEPTED: ["READY", "COMPLETED", "DECLINED"],
    READY: ["COMPLETED"],
  },
  ADMIN: { REQUESTED: ["CANCELLED"], QUOTED: ["CANCELLED"], ACCEPTED: ["CANCELLED"], READY: ["CANCELLED"] },
};

const COPY: Record<string, [string, string]> = {
  ACCEPTED: ["Quote accepted", "تم قبول عرض السعر"],
  CANCELLED: ["Request cancelled", "تم إلغاء الطلب"],
  DECLINED: ["Request declined", "تم الاعتذار عن الطلب"],
  READY: ["Your item is ready", "طلبك جاهز"],
  COMPLETED: ["Request completed", "اكتمل الطلب"],
};

export async function productRoutes(app: FastifyInstance) {
  app.get("/products", { preHandler: [requireRole("CUSTOMER")] }, async (request) => {
    const q = z
      .object({ vehicleId: z.string(), kind: z.enum(["ACCESSORY", "PART"]).optional(), q: z.string().trim().optional() })
      .parse(request.query);
    const vehicle = await ownedVehicle(request.user.customerId, q.vehicleId);
    const products = await prisma.product.findMany({
      where: {
        activeStatus: true,
        partner: { status: "ACTIVE" },
        ...(q.kind ? { kind: q.kind } : {}),
        ...(q.q
          ? {
              OR: [
                { name: { contains: q.q, mode: "insensitive" as const } },
                { nameAr: { contains: q.q } },
                { brand: { contains: q.q, mode: "insensitive" as const } },
              ],
            }
          : {}),
      },
      include: { partner: { select: { id: true, businessName: true, businessNameAr: true } } },
      orderBy: { createdAt: "asc" },
    });
    return {
      items: products
        .filter((p) => offerFits(p.compatibleMakes, vehicle.make))
        .map(({ imagePath, ...p }) => ({ ...p, imageUrl: fileUrl(imagePath), madeForMake: p.compatibleMakes !== "" })),
    };
  });

  app.post("/product-requests", { preHandler: [requireRole("CUSTOMER")] }, async (request, reply) => {
    const customerId = request.user.customerId!;
    const body = z
      .object({
        vehicleId: z.string(),
        productId: z.string().optional(),
        itemName: z.string().trim().min(2).max(120).optional(),
        note: z.string().trim().max(500).optional(),
        photoPath: z.string().optional(),
        wantsInstallation: z.boolean().default(false),
        idempotencyKey: z.string().min(8).max(80).optional(),
      })
      .refine((b) => b.productId || b.itemName, { message: "Name the part or choose a product", path: ["itemName"] })
      .parse(request.body);
    if (body.idempotencyKey) {
      const existing = await prisma.productRequest.findUnique({ where: { idempotencyKey: body.idempotencyKey }, include });
      if (existing && existing.customerId === customerId) return view(existing, "CUSTOMER");
    }
    await ownedVehicle(customerId, body.vehicleId);
    assertOwnUpload(body.photoPath, request.user.userId);
    const product = body.productId
      ? ((await prisma.product.findFirst({ where: { id: body.productId, activeStatus: true } })) ?? notFound("Product"))
      : null;

    const created = await prisma.productRequest.create({
      data: {
        ...body,
        itemName: product?.name ?? body.itemName!,
        customerId,
        partnerId: product?.partnerId,
        reference: reference("PR"),
      },
      include,
    });
    if (created.partnerId) {
      await announce(created, "PARTNER", "New product request", "طلب منتج جديد", true);
    } else {
      await notifyAdmins({
        type: "PART_REQUEST",
        title: "Part request needs a partner",
        titleAr: "طلب قطعة يحتاج تحديد شريك",
        body: `${created.reference} · ${created.itemName}`,
        bodyAr: `${created.reference} · ${created.itemName}`,
        deepLink: "/access?tab=products",
        referenceId: created.id,
        isAction: true,
      });
    }
    return reply.code(201).send(view(created, "CUSTOMER"));
  });

  app.get("/product-requests", { preHandler: [authenticate] }, async (request) => {
    const { accountType, customerId, partnerId } = request.user;
    const items = await prisma.productRequest.findMany({
      where: accountType === "CUSTOMER" ? { customerId } : accountType === "PARTNER" ? { partnerId } : {},
      include,
      orderBy: { createdAt: "desc" },
      take: 200,
    });
    return { items: items.map((r) => view(r, accountType)) };
  });

  app.get("/product-requests/:id", { preHandler: [authenticate] }, async (request) => {
    const { id } = request.params as { id: string };
    return view(await load(id, request.user), request.user.accountType);
  });

  app.post("/product-requests/:id/quote", { preHandler: [requireRole("PARTNER")] }, async (request) => {
    const { id } = request.params as { id: string };
    const body = z
      .object({
        quoteEgp: z.number().positive().max(5_000_000),
        compatibilityConfirmed: z.literal(true),
        responseNote: z.string().trim().max(500).optional(),
      })
      .parse(request.body);
    const r = await load(id, request.user);
    const done = await prisma.productRequest.updateMany({
      where: { id, status: { in: ["REQUESTED", "QUOTED"] } },
      data: { ...body, status: "QUOTED" },
    });
    if (done.count === 0) {
      fail(400, "INVALID_STATUS_TRANSITION", "This request can no longer be quoted", "لا يمكن تسعير هذا الطلب الآن");
    }
    const amount = body.quoteEgp.toLocaleString("en");
    await announce(r, "CUSTOMER", `Quote received: EGP ${amount}`, `وصل عرض السعر: ${amount} جنيه`, true);
    return view(await load(id, request.user), "PARTNER");
  });

  app.patch("/product-requests/:id/status", { preHandler: [authenticate] }, async (request) => {
    const { id } = request.params as { id: string };
    const body = z
      .object({
        status: z.enum(["ACCEPTED", "CANCELLED", "DECLINED", "READY", "COMPLETED"]),
        note: z.string().trim().max(500).optional(),
      })
      .parse(request.body);
    const r = await load(id, request.user);
    const role = request.user.accountType;
    if (!(NEXT[role][r.status] ?? []).includes(body.status)) {
      fail(400, "INVALID_STATUS_TRANSITION", "This step is not available now", "هذه الخطوة غير متاحة الآن");
    }
    const done = await prisma.productRequest.updateMany({
      where: { id, status: r.status },
      data: { status: body.status, ...(body.note && role === "PARTNER" ? { responseNote: body.note } : {}) },
    });
    if (done.count === 0) {
      fail(409, "STATE_CHANGED", "This request was just updated. Refresh and try again.", "تم تحديث الطلب للتو. حدّث الصفحة.");
    }
    await announce(r, role === "CUSTOMER" ? "PARTNER" : "CUSTOMER", ...COPY[body.status]);
    return view(await load(id, request.user), role);
  });

  // ---------- Partner catalogue ----------

  const productBody = z.object({
    kind: z.enum(["ACCESSORY", "PART"]),
    category: z.enum(["INTERIOR", "EXTERIOR", "CARE", "FILTERS", "BRAKES", "BATTERY", "TYRES", "OTHER"]),
    name: z.string().trim().min(2).max(120),
    nameAr: z.string().trim().max(120).optional(),
    brand: z.string().trim().max(60).optional(),
    description: z.string().trim().max(1000).optional(),
    descriptionAr: z.string().trim().max(1000).optional(),
    priceEgp: z.number().positive().nullable().optional(),
    compatibleMakes: z.string().trim().max(200).optional(),
    imagePath: z.string().optional(),
    installationOffered: z.boolean().optional(),
    activeStatus: z.boolean().optional(),
  });

  app.get("/partner/products", { preHandler: [requireRole("PARTNER")] }, async (request) => {
    const items = await prisma.product.findMany({
      where: { partnerId: request.user.partnerId },
      orderBy: { createdAt: "desc" },
    });
    return { items: items.map(({ imagePath, ...p }) => ({ ...p, imageUrl: fileUrl(imagePath) })) };
  });

  app.post("/partner/products", { preHandler: [requireRole("PARTNER")] }, async (request, reply) => {
    const body = productBody.parse(request.body);
    assertOwnUpload(body.imagePath, request.user.userId);
    return reply.code(201).send(await prisma.product.create({ data: { ...body, partnerId: request.user.partnerId! } }));
  });

  app.patch("/partner/products/:id", { preHandler: [requireRole("PARTNER")] }, async (request) => {
    const { id } = request.params as { id: string };
    const data = productBody.partial().parse(request.body);
    assertOwnUpload(data.imagePath, request.user.userId);
    const done = await prisma.product.updateMany({ where: { id, partnerId: request.user.partnerId }, data });
    if (done.count === 0) notFound("Product");
    return { success: true };
  });
}
