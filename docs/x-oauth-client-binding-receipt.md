# X OAuth client binding receipt

The Integration Captain supplied a read-only pre-removal check of production deployment `dpl_EvCcNnSyc6bsYNkgUSPVr3Hx3Wzo`. The effective deployed X OAuth client ID had SHA-256 `8cb0f30f03739521f84b0e2355be81d362b246df2bcadf4d4b617cb12041ebf4`, matching the current client ID for X app `33279122`.

An earlier browser comparison used an invalid 63-character expected digest ending in `...41ebf`; it omitted the final `4` of the verified 64-character SHA-256. The subsequent full-digest comparison matched. No configuration change was made as part of the check or this cleanup.

The temporary admin fingerprint diagnostic was removed after this binding evidence was recorded. This receipt contains no raw client ID, client secret, token, or credential object. X external execution remains disabled; this receipt does not authorize OAuth initiation, posting, publishing, or provider configuration changes.
