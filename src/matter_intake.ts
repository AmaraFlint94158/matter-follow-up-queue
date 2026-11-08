import { createServer } from "node:http";
import { z } from "zod";
import { InfraiError, infrai } from "./infrai.js";

const intakeSchema = z.object({
  matterId: z.string().min(1),
  clientEmail: z.string().email(),
  signedDocumentUrl: z.string().url().startsWith("https://"),
  delayHours: z.number().int().min(1).max(168),
});

async function readJson(request: import("node:http").IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(Buffer.from(chunk));
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

const server = createServer(async (request, response) => {
  response.setHeader("Content-Type", "application/json");
  if (request.method !== "POST" || request.url !== "/matters") {
    response.writeHead(404).end(JSON.stringify({ error: "Route not found" }));
    return;
  }

  try {
    const intake = intakeSchema.parse(await readJson(request));
    const followUpAt = new Date(Date.now() + intake.delayHours * 3_600_000).toISOString();
    const published = await infrai.queue.publish({
      payload: {
        matterId: intake.matterId,
        clientEmail: intake.clientEmail,
        signedDocumentUrl: intake.signedDocumentUrl,
        followUpAt,
      },
    }, `matter-follow-up:${intake.matterId}:${followUpAt}`);
    if (!published.message_id) throw new Error("Publish response did not include message_id");

    response.writeHead(202).end(JSON.stringify({
      matterId: intake.matterId,
      state: "follow-up-scheduled",
      followUpAt,
      messageId: published.message_id,
    }));
  } catch (error) {
    if (error instanceof z.ZodError) {
      response.writeHead(400).end(JSON.stringify({ error: "Invalid matter intake", issues: error.issues }));
      return;
    }
    if (error instanceof InfraiError && error.status < 500) {
      response.writeHead(error.status).end(JSON.stringify({ error: error.code, detail: error.detail }));
      return;
    }
    response.writeHead(502).end(JSON.stringify({ error: "Scheduling dependency failed" }));
  }
});

server.listen(Number(process.env.PORT ?? 3000), () => {
  console.log("Matter intake listening on http://localhost:3000");
});
