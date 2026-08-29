# Security Policy

## Reporting a vulnerability

Please report vulnerabilities privately by opening a GitHub security advisory
("Security" tab → "Report a vulnerability") on this repository. Do not open a
public issue for security reports. You should receive a response within a few
days.

## Supported versions

Only the latest release / `main` branch is supported.

## Threat model (read before reporting)

Raasto's access model is deliberate and minimal:

- **A raasto URL is a capability.** Anyone who has the link can read, add, and
  delete the contents of that raasto. This is by design and clearly stated in
  the UI — reports that "anyone with the URL can access the raasto" are
  expected behavior, not vulnerabilities.
- Raasto names are unlisted but guessable. Users who want unguessable raastos
  use the random-name generator.
- All content expires after a configurable idle period.

Things we *do* consider vulnerabilities:

- Serving uploaded content in a way that can execute script on the app origin
  (XSS via upload, MIME confusion, header bypasses)
- Path traversal in blob storage or the ZIP endpoint
- Access to one raasto's content through another raasto's URL
- Bypassing size/rate/quota limits in ways enabling DoS
- SQL injection, prototype pollution, or dependency-level issues
