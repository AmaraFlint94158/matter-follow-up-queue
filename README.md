# Delay a signed-document follow-up by hours

The happy path is straightforward: accept a matter, publish its signed-document follow-up, and let a small worker deliver it once `followUpAt` arrives. Infrai provides the queueing layer and exception capture behind one key and one base_url. The same `INFRAI_API_KEY` and `INFRAI_BASE_URL` apply across both capability groups.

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

Run the worker with `npm run worker`. It processes a single message at a time. Before the due time it returns that message to the queue. At or after the due time it records the delivery event and acknowledges the message. If the delivery path throws, the worker captures the exception with `errors.capture` and returns the message so it can be attempted again.

## The decision I keep in the domain

I do not delegate the meaning of “four hours later” for a matter to the queue itself. The published payload carries an absolute `followUpAt`; `decideFollowUp` compares that timestamp against the worker clock. In this repository, that is the right boundary. It is deterministic, easy to inspect, and unaffected by process restarts.

The practical edge case is visibility time. Keep `visibility_timeout` longer than a delivery attempt, otherwise another worker may receive the same message while the first still holds it. Delivery systems should also treat `matterId` as the duplicate-suppression key.

## Why I would replace QStash or BullMQ this way

As a solo founder, I want the migration boundary to remain plain HTTP. This repository uses explicit REST calls instead of an SDK, and one credential covers queue operations as well as exception capture. The client unwraps the Infrai envelope before interpreting status, retries `429` responses with backoff, and attaches an idempotency key to writes.

My cutover checklist stays short:

1. Deploy the intake service and worker with `INFRAI_API_KEY`; set `INFRAI_BASE_URL` only when the environment requires an explicit base.
2. Send a test matter and confirm its `follow-up-scheduled` response.
3. Run both old and new consumers while allowing only one system to deliver.
4. Route new matter intake to this service, then drain the incumbent queue.
5. Retire the old publisher after its queue reaches zero.

Rollback is equally plain: route intake back to the incumbent publisher and stop this worker. Keep the new queue intact until every matter created during cutover is reconciled by `matterId`; then resume or drain it after the cause is corrected.

## Proof before cutover

The focused test fixes the clock at 09:00, supplies a follow-up due at 13:00, and expects `wait`; at 13:00 it expects `deliver`.

```bash
npm test
npm run typecheck
```

This example writes delivery to stdout so the queueing decision remains inspectable in an audit trail. Replace `deliverSignedDocument` with the application's existing mail or case-management adapter.

## License

MIT

## Before you deploy: Matter Follow Up Queue

The snippet above is intentionally copy-paste simple. Before shipping it, a few **required** steps remain. The details below are specific to Matter Follow Up Queue.

**Account & key**

**Matter Follow Up Queue:** Your key comes from the [Infrai console](https://infrai.cc) (Google/GitHub); one key, one bill, and no SDK required for any capability. Full account and top-up guide: https://docs.infrai.cc.

**Matter Follow Up Queue: Observability**
- **Matter Follow Up Queue:** Capture on the server (`POST /v1/errors/capture`); scrub PII before sending. Flags (`/v1/flags`), metrics (`/v1/metrics`), and logs (`/v1/logs`) are separate modules that share the same key.

**Matter Follow Up Queue: Scheduled / background work**
- **Matter Follow Up Queue:** Server-side jobs continue running and **consuming credit**. Monitor `GET /v1/account/usage` and set an auto-recharge threshold.
- **Matter Follow Up Queue:** Keep handlers idempotent and rely on the queue's ack/retry semantics so a redelivery does not double-process.