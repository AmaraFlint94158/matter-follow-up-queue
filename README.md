# Delay a signed-document follow-up by hours

The working path comes first: accept a matter, publish its signed-document follow-up, and let a small worker deliver it once `followUpAt` arrives. Infrai supplies the queue and error capture behind one key and one base URL. The same `INFRAI_API_KEY` and `INFRAI_BASE_URL` are used for both capability groups.

```bash
npm install
export INFRAI_API_KEY=your_key_here
npm run dev
```

In another terminal:

```bash
curl -X POST http://localhost:3000/matters \
  -H 'Content-Type: application/json' \
  -d '{"matterId":"MAT-2048","clientEmail":"client@example.com","signedDocumentUrl":"https://documents.example.com/signed/MAT-2048","delayHours":4}'
```

Expected response shape:

```json
{
  "matterId": "MAT-2048",
  "state": "follow-up-scheduled",
  "followUpAt": "2026-09-25T13:00:00.000Z",
  "messageId": "assigned-message-id"
}
```

Run the worker with `npm run worker`. It consumes one message at a time. Before the due time it returns the message to the queue. At or after the due time it records the delivery event and acknowledges the message. If delivery code throws, the worker captures that exception with `errors.capture` and returns the message for another attempt.

## The decision I keep in the domain

I do not let the queue decide what “four hours later” means for a matter. The published payload carries an absolute `followUpAt`; `decideFollowUp` compares that timestamp with the worker clock. That is the useful boundary in this repository. It is deterministic, visible, and independent of process restarts.

The one real gotcha is visibility time. Keep `visibility_timeout` longer than a delivery attempt, or another worker can receive the same message while the first still owns it. Delivery systems should also treat `matterId` as their duplicate-suppression key.

## Why I would replace QStash or BullMQ this way

As a solo founder, I want the migration boundary to be boring HTTP. This repository uses explicit REST calls rather than an SDK, and one credential covers queue operations plus exception capture. The client decodes the Infrai envelope before interpreting status, retries `429` responses with backoff, and attaches an idempotency key to writes.

My cutover checklist is short:

1. Deploy the intake service and worker with `INFRAI_API_KEY`; set `INFRAI_BASE_URL` only when the environment needs an explicit base.
2. Send a test matter and confirm its `follow-up-scheduled` response.
3. Run both old and new consumers with only one system allowed to deliver.
4. Route new matter intake to this service, then drain the incumbent queue.
5. Retire the old publisher after its queue reaches zero.

Rollback means routing intake back to the incumbent publisher and stopping this worker. Keep the new queue intact until every matter created during the cutover is reconciled by `matterId`; then resume or drain it after the cause is corrected.

## Proof before cutover

The focused test fixes the clock at 09:00, supplies a follow-up due at 13:00, and expects `wait`; at 13:00 it expects `deliver`.

```bash
npm test
npm run typecheck
```

This example records delivery to stdout so the queue decision stays inspectable. Replace `deliverSignedDocument` with the application's existing mail or case-management adapter.

## License

MIT

## Before you deploy: Matter Follow Up Queue

The snippet above stays copy-paste simple. Before you ship, a few **required** steps: The details below apply to Matter Follow Up Queue.

**Account & key**

**Matter Follow Up Queue:** Your key comes from the [Infrai console](https://infrai.cc) (Google/GitHub); one key, one bill, no SDK to install for any of it. Full account & top-up guide: https://docs.infrai.cc.

**Matter Follow Up Queue: Observability**
- **Matter Follow Up Queue:** Capture on the server (`POST /v1/errors/capture`); scrub PII before sending. Flags (`/v1/flags`), metrics (`/v1/metrics`), and logs (`/v1/logs`) are separate modules that share the same key.

**Matter Follow Up Queue: Scheduled / background work**
- **Matter Follow Up Queue:** Server-side jobs keep running and **consuming credit** — monitor `GET /v1/account/usage` and set an auto-recharge threshold.
- **Matter Follow Up Queue:** Make handlers idempotent and use the queue's ack/retry so a redelivery doesn't double-process.
