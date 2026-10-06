---
name: Activation browser test boundary
description: Why activation browser tests block service workers and what confidence their stateful API mocks do and do not provide.
---

Activation browser regressions should use deterministic, stateful API responses and block service workers from taking control of requests.

**Why:** The production service worker can bypass page-level request interception after a refetch or reload, making an authenticated mock session unexpectedly fall through to the real backend. Stateful mocks reliably test gate ordering, persistence, navigation, and query invalidation, but they do not prove the live server contract.

**How to apply:** Keep service workers blocked in API-mocked browser projects. Assert important mutation payloads in the mock state, and use a separate authenticated integration test when release confidence must include real endpoint validation.

Avoid a blanket empty-array response for unrelated dashboard widgets in browser fixtures.

**Why:** Object-shaped widget responses can render briefly and then crash on missing nested fields, obscuring the feature actually under test.

**How to apply:** Give each mounted widget its valid response shape or an explicitly supported no-data response, rather than treating every endpoint as a list.