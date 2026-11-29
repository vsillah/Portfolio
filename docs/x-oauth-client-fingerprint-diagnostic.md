# Temporary X OAuth client binding diagnostic

`GET /api/admin/oauth/x/client-fingerprint` requires Portfolio admin authentication. It reads the effective X OAuth client ID, returns its SHA-256 digest and the selected variable name, and sets `Cache-Control: private, no-store`. It returns fixed errors for missing, malformed, or conflicting configuration. If both variable names contain the same value, `X_CLIENT_ID` wins, matching the runtime precedence.

The route makes no X, database, or other provider request and performs no write. Keep X external execution disabled. Record the binding receipt outside the response, then remove this route and its test after the receipt has been verified. Never put the raw client ID, secret, token, or the diagnostic response in a public artifact.
