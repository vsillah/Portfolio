# Facebook teaching evaluation

This is an evaluation-only preparation lane for one owner-approved Facebook teaching summary. It consumes only a current, public-safe Open Brain proof bound to the authenticated owner, requested coverage receipt, artifact hash, source identity, product/subject, topic/version, uniqueness, approval time, and expiry. The reachable entry point is the authenticated topic-backlog GET opt-in; it derives every proof field from `currentBrainReceipts` before producing a result.

Reachable opt-in:

```text
GET /api/admin/social-content/topic-backlog?facebook_teaching_evaluation=1&receipt_id=<exact-current-coverage-receipt>
```

The route authenticates the admin first, requires one syntactically valid exact receipt supplied by the caller, verifies that the same receipt is present in the current protected projection and owned by the authenticated actor, checks calendar/queue/work history read-only, and returns an Unscored evaluation without listing or mutating backlog/calendar rows. A missing, stale, revoked, mismatched, duplicate, cancelled, or ambiguous binding returns a blocked evaluation response.

## Output boundary

Every result is `Unscored` and `evaluation_only`. It keeps execution, approval eligibility, Human QA eligibility, production handoff, and review handoff false. A server-authoritative result may contain a bounded research brief with questions only; it contains no generated copy or outcome claim. Neither the result nor its receipt can become a scored Facebook packet, live queue item, production run, reviewer register entry, or publication action.

The absence of a Facebook performance cohort is a required blocker. Public workflow comparisons and platform references do not become performance evidence. No reach, engagement, conversion, customer-outcome, or Facebook-performance claim may be generated.

Synthetic proof objects are permitted only in focused tests. They are always unverified and cannot produce an approved brief. Do not pass raw Facebook Insights exports, credentials, private audience data, comments, messages, or provider responses.

## Required follow-up

To leave this evaluation lane, a separately authorized owner must supply the current Facebook Page evidence cohort and an approved, version-bound visual fixture. That later decision remains subject to the existing scored research, media, five-review, Human QA, publication, and release gates.
