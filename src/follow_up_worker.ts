import { setTimeout as sleep } from "node:timers/promises";
import { infrai, type FollowUpMessage } from "./infrai.js";
import { decideFollowUp } from "./follow_up_policy.js";

async function deliverSignedDocument(message: FollowUpMessage): Promise<void> {
  console.log(JSON.stringify({
    event: "signed-document-follow-up",
    matterId: message.payload.matterId,
    recipient: message.payload.clientEmail,
    signedDocumentUrl: message.payload.signedDocumentUrl,
  }));
}

async function processOne(): Promise<void> {
  const batch = await infrai.queue.consume();
  const message = batch.messages?.[0];
  if (!message) return;

  if (decideFollowUp(message.payload.followUpAt, new Date()) === "wait") {
    await infrai.queue.nack(message.message_id);
    return;
  }

  try {
    await deliverSignedDocument(message);
    await infrai.queue.ack(message.message_id);
  } catch (error) {
    const exception = {
      name: error instanceof Error ? error.name : "FollowUpDeliveryError",
      message: error instanceof Error ? error.message : String(error),
      matterId: message.payload.matterId,
    };
    await infrai.errors.capture(exception, `follow-up-error:${message.message_id}`);
    await infrai.queue.nack(message.message_id);
  }
}

while (true) {
  await processOne();
  await sleep(1_000);
}
