# Security policy

## Supported versions

Sentinel is in beta: only the latest published version gets security fixes.

## Reporting a vulnerability

Please **do not open a public issue**. Report it privately through
[GitHub private vulnerability reporting](https://github.com/MaximeMRF/adonisjs-sentinel/security/advisories/new).

Include the version, your Sentinel configuration (without secrets), the limiter
store and the steps to reproduce. You can expect an acknowledgment within 7
days. Once a fix is released, a GitHub security advisory is published, with
credit to the reporter unless they prefer otherwise.

## Scope

In scope: anything that lets a client go past a documented limit in `block`
mode, replay a browser token, lock out an account in a way the README does not
describe, crash the app or exhaust its memory, or read data of other users
through Sentinel (logs, errors, limiter keys).

Out of scope, documented limits of the package:

- Browser tokens built with clean signals: the key ships in the browser, it is
  obfuscation and not a secret.
- A bot that changes its `fsid`, or attacks spread over many IPs (residential
  proxies, rotation across IPv6 `/64`).
- Shared IPs (CGNAT, NAT) reaching a limit together.
- A `trustProxy` that trusts every hop, or a `skip` hook that trusts what a
  client can forge.
- Counters kept per process while the limiter store is down.
- Requests let through in `count` mode.
