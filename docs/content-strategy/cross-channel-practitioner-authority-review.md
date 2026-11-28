# Cross-channel practitioner authority: review-only contract

`lib/cross-channel-practitioner-authority.ts` evaluates an exact calendar, Social Content, campaign, channel, format, content, evidence, and source binding. It supports YouTube, YouTube Shorts, X, Instagram, Facebook, and LinkedIn. A channel-specific research packet or cleared first-party proof must already have an attributable approval. The caller supplies the approved source version, SHA-256, provenance, claim boundary, privacy and rights decisions, expiry, rollback, and a passed practitioner-quality receipt bound to the same identity.

The function is pure. It returns typed blockers or a deterministic `review_only` candidate with `Unscored` status. It has no database, provider, calendar, receipt activation, notification, or external-execution path. All action controls must be explicitly false. An unchanged blocked evidence version, an unchanged hash under a new version, an exact receipt replay, or a conflicting receipt is blocked. A materially changed evidence version can be evaluated once while historical receipts remain untouched.

## Preparation-path integration point

The current `lib/campaign-review-backlog.ts` projection reads `practitioner_quality_receipt` from the channel draft packet and blocks when it is not passed. A future, separately reviewed integration can call this contract before that packet is considered ready, using the current calendar and Social Content version/hash values, the already approved source authority, and the retained receipt history. It must verify the source bytes against the declared SHA-256 and read the authoritative expiry from its owning receipt. This proposal does not connect the validator to that path, create or link a production receipt, or change the selected calendar item.

The selected “Permission before capability” item stays blocked and Unscored. Its missing research-packet binding, source-expiry authority, and passed practitioner-quality receipt require separate approved evidence work. The existing seven retries do not authorize another attempt on unchanged evidence.
