# Phase 15 local security review

26 December 2026. agy inspected a sanitised copy of the service, access and route changes. A second pass covered checkout components and services. Neither pass reported a high-severity issue. These were source reviews before the fixes below. They do not establish hosted security.

## Findings and response

- Offer binding. A product-only start could skip proof of the reviewed fingerprint. Restrict this path to explicitly opted-in simulated test builders. Even there the server pins the current offer. Production callers and browser clients must present the fingerprint. Recheck older hosted smoke scripts before authorising their use.
- Account change. Invalidate the picker on account broadcasts, clear populated fields after sign-out and discard late requests. Server selection checks session, ownership, retention, relation and consent. On a shared device sign out and close the tab. Broadcasts cannot guarantee erasure of data already displayed or copied.
- Second-device removal. Revoke the consumed token when clearing the cookie. Revalidate the original grant and transfer row on access. Forgetting or cancelling on the first device also disables the second.
- Transfer abuse. Reject expired orders, check the parent before spending a shared redemption attempt and hide the transfer on loss of permission. A stolen reference remains usable until redeemed, invalidated or expired. Delivery of this bearer secret is a customer action.
- Protection limits. Burst windows run in process. Durable transfer and file counters are separate. Check cross-instance throttling, shared networks, hosted storage reads and operational budgets before release. Completed status checks may read the PDF to detect damage.

## Release boundary

Tests use synthetic customers. No secrets or real responses belong in fixtures, screenshots, traces or logs. Recheck the final release revision, browser cache behaviour, retention of access-token rows, real permissions and hosted concurrency separately. See the [plan](implementation-plan.md) for rollback and release gates.
