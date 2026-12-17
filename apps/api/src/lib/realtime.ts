import { EventEmitter } from "node:events";
import type { FastifyReply } from "fastify";

export interface RealtimeEvent {
  type:
    | "booking.created"
    | "booking.updated"
    | "availability.updated"
    | "quotation.updated"
    | "invoice.submitted"
    | "invoice.reviewed"
    | "points.credited"
    | "reward.redeemed"
    | "roadside.updated"
    | "product.updated"
    | "logbook.updated"
    | "notification.created";
  payload: Record<string, unknown>;
  targetUserIds?: string[];
  targetPartnerId?: string;
  targetRoles?: Array<"ADMIN" | "PARTNER" | "CUSTOMER">;
  timestamp: string;
}

interface SseClient {
  id: string;
  userId: string;
  role: string;
  partnerId?: string;
  reply: FastifyReply;
}

class RealtimeHub extends EventEmitter {
  private clients = new Map<string, SseClient>();

  addClient(client: SseClient) {
    this.clients.set(client.id, client);
  }

  removeClient(id: string) {
    this.clients.delete(id);
  }

  publish(event: Omit<RealtimeEvent, "timestamp">) {
    const fullEvent: RealtimeEvent = {
      ...event,
      timestamp: new Date().toISOString(),
    };
    this.emit("event", fullEvent);

    const serialized = `event: ${fullEvent.type}\ndata: ${JSON.stringify(fullEvent)}\n\n`;
    for (const client of this.clients.values()) {
      const matchUser = !fullEvent.targetUserIds || fullEvent.targetUserIds.includes(client.userId);
      const matchPartner = !fullEvent.targetPartnerId || client.partnerId === fullEvent.targetPartnerId || client.role === "ADMIN";
      const matchRole = !fullEvent.targetRoles || fullEvent.targetRoles.includes(client.role as "ADMIN" | "PARTNER" | "CUSTOMER");

      if (matchUser && matchPartner && matchRole) {
        try {
          client.reply.raw.write(serialized);
        } catch {
          this.clients.delete(client.id);
        }
      }
    }
  }
}

export const realtimeHub = new RealtimeHub();
