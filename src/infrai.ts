import { setTimeout as sleep } from "node:timers/promises";

const baseUrl = process.env.INFRAI_BASE_URL ?? "https://api.infrai.cc";
const apiKey = process.env.INFRAI_API_KEY;
const queue = process.env.INFRAI_QUEUE ?? "matter-follow-up";

type InfraiEnvelope<T> = {
  ok: boolean;
  data?: T;
  error?: { code?: string; message?: string; hint?: string };
  metadata?: unknown;
};

export class InfraiError extends Error {
  public readonly code: string;
  public readonly status: number;
  public readonly detail?: InfraiEnvelope<unknown>["error"];

  constructor(
    code: string,
    status: number,
    detail?: InfraiEnvelope<unknown>["error"],
  ) {
    super(detail?.message ?? detail?.hint ?? code);
    this.code = code;
    this.status = status;
    this.detail = detail;
  }
}

async function call<T>(path: string, body: unknown, idempotencyKey?: string): Promise<T> {
  if (!apiKey) throw new Error("Set INFRAI_API_KEY before starting the service");

  for (let attempt = 0; attempt < 4; attempt += 1) {
    const response = await fetch(`${baseUrl}${path}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
      },
      body: JSON.stringify(body),
    });

    let envelope: InfraiEnvelope<T>;
    try {
      envelope = (await response.json()) as InfraiEnvelope<T>;
    } catch {
      if (response.status >= 500) throw new Error(`Infrai transport response ${response.status}`);
      throw new Error("Infrai returned a response that could not be decoded");
    }

    if (response.status === 429 && attempt < 3) {
      const retryAfter = Number(response.headers.get("Retry-After"));
      const delayMs = Number.isFinite(retryAfter) && retryAfter > 0
        ? retryAfter * 1_000
        : 250 * 2 ** attempt;
      await sleep(delayMs);
      continue;
    }

    if (!envelope.ok) {
      throw new InfraiError(envelope.error?.code ?? "INFRAI_REJECTED", response.status, envelope.error);
    }
    if (response.status >= 500) throw new Error(`Infrai transport response ${response.status}`);
    return envelope.data as T;
  }

  throw new Error("Infrai retry budget exhausted");
}

export type FollowUpMessage = {
  message_id: string;
  payload: {
    matterId: string;
    clientEmail: string;
    signedDocumentUrl: string;
    followUpAt: string;
  };
};

export const infrai = {
  queue: {
    publish: (body: { payload: FollowUpMessage["payload"] }, key: string) =>
      call<{ message_id?: string }>("/v1/queue/publish", { ...body, queue }, key),
    consume: () =>
      call<{ messages?: FollowUpMessage[] }>("/v1/queue/consume", {
        queue,
        max_messages: 1,
        visibility_timeout: 60,
      }),
    ack: (messageId: string) =>
      call<void>("/v1/queue/ack", { queue, message_id: messageId }, `ack:${messageId}`),
    nack: (messageId: string) =>
      call<void>("/v1/queue/nack", { queue, message_id: messageId }, `nack:${messageId}`),
  },
  errors: {
    capture: (exception: unknown, key: string) =>
      call<void>("/v1/errors/capture", { exception }, key),
  },
};
