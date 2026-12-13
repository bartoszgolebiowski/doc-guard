::: info Snapshot Documentation (v1.0.0)
You are viewing the archived documentation snapshot for **v1.0.0**. [Switch to the latest documentation →](/)
:::
# Real-World Bugs Caught Live

To validate DocGuard's precision and `< 5%` false-positive guardrails before release, we ran DocGuard's **Static + Agentic (`Detective → Adversarial Critic → Self-Healing Diff`)** pipeline against popular open-source API-first repositories.

Here are concrete, human-verified contradictions caught directly against each project's official OpenAPI 3.x specification:

---

## 1. Novu (`novuhq/docs`) — Wrong HTTP Method & Response-Only Request Fields

- **File:** `content/docs/guides/migrate-from-courier-to-novu.mdx` (Line 211)
- **OpenAPI Proof:** `/v2/subscribers/{subscriberId}` defines only `GET`, `PATCH`, and `DELETE` — no `PUT`.
- **Confidence:** `98%` (`HIGH` / `WRONG_METHOD`)

```diff
- | **Update User** | `PUT /profiles/:id` | [`PUT /v2/subscribers/:subscriberId`](/api-reference/subscribers/update-a-subscriber) |
+ | **Update User** | `PUT /profiles/:id` | [`PATCH /v2/subscribers/:subscriberId`](/api-reference/subscribers/update-a-subscriber) |
```

DocGuard also caught two `POST /v1/channel-endpoints` examples in `ms-teams.mdx` that sent response-only fields (`providerId`, `channel`, `contextKeys`) absent from `CreateMsTeamsChannelEndpointDto` and `CreateMsTeamsUserEndpointDto`.

---

## 2. Typesense (`typesense/typesense-website`) — Missing `-G` Flag Turning `GET` into `POST`

- **File:** `docs-site/content/29.1/api/natural-language-search.md` (Lines 508–513)
- **OpenAPI Proof:** `GET /collections/{collectionName}/documents/search` accepts query parameters only.
- **Confidence:** `98%` (`HIGH` / `WRONG_METHOD`)

Because `curl --data-urlencode` without `-G` sends an HTTP `POST` request, developers copying the snippet hit a runtime method error:

```diff
  curl "http://localhost:8108/collections/products/documents/search" \
  -H "X-TYPESENSE-API-KEY: ${API_KEY}" \
+ -G \
  --data-urlencode "q=red shirts" \
  --data-urlencode "nl_query=true"
```

---

## 3. Meilisearch (`meilisearch/documentation`) — Incompatible Request Schema Type

- **File:** `resources/internals/bucket_sort.mdx` (Lines 69–81)
- **OpenAPI Proof:** `PUT /indexes/{index_uid}/settings/ranking-rules` requires custom sort rules as `{"desc": "<field>"}` object variants, not colon-delimited strings.
- **Confidence:** `95%` (`HIGH` / `INCOMPATIBLE_TYPE_OR_ENUM`)

```diff
- "release_date:desc"
+ {"desc": "release_date"}
```

---

## 4. Resend (`llms-full.txt`) — Agent-Readiness Spec-vs-Docs Drift

- **File:** `llms-full.txt` (`[Agent-Readiness]`)
- **OpenAPI Proof:** `resend/resend-openapi` (`resend.yaml`) lists `GET /oauth/grants` and `DELETE /oauth/grants/{oauth_grant_id}`, while `llms-full.txt` documents `POST /oauth/register`, `POST /oauth/revoke`, and `POST /oauth/token`.
- **Guardrail Proof:** DocGuard's Adversarial Critic flagged the gap neutrally as a spec-vs-docs mismatch and set `omit_diff: true` so no unsafe replacement was ever proposed.

---

## 5. Atlassian Jira Cloud (`developer.atlassian.com`) — Wrong Webhook Method & v3/v2 Copy-Paste Drift

- **OpenAPI Proof:** Jira Cloud v3 (`swagger-v3.v3.json`, 631 operations) defines `GET`/`POST`/`DELETE /rest/api/3/webhook` and `PUT /rest/api/3/webhook/refresh` — there is no `PUT /rest/api/3/webhook`.
- **Confidence:** `98%` (`HIGH` / `WRONG_METHOD`)

```diff
- ### PUT /rest/api/3/webhook
+ ### PUT /rest/api/3/webhook/refresh
```

DocGuard also caught three internal version inconsistencies in the same official Jira Cloud Webhooks guide where the section heading advertised `/rest/api/3/webhook` while the prose immediately below pointed developers to `/rest/api/2/webhook` — while deterministically ignoring sibling Admin Webhooks paths (`/rest/webhooks/1.0/*`) at 0 AI calls.
