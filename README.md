# CloudWise

## Project overview

**Problem 2 · Cloud Hackathon 2026**  
**Student name and roll number** · Pending student details

Cloud service and deployment advice, monthly cost estimates, and hourly elasticity simulation for startup workloads.

## System parameters

[lib/rates.js](lib/rates.js) holds the fictional ABES Cloud rate card and scaling settings.

| Parameter | Value |
| --- | --- |
| Target utilization, minimum, scale-up delay | 70%, 1 instance, 1 hour |
| Month | 30 days, 720 hours |
| Small IaaS VM | 2 vCPU, 4 GB, ₹4/hour, 100 requests/sec |
| Medium IaaS VM | 4 vCPU, 8 GB, ₹8/hour, 200 requests/sec |
| Large IaaS VM | 8 vCPU, 16 GB, ₹16/hour, 400 requests/sec |
| Reserved IaaS | 40% off the hourly rate for 720 billed hours |
| PaaS | ₹6/hour, 150 requests/sec per instance, one instance added at a time |
| SaaS | ₹150/user/month, unlimited capacity |
| Campus server | ₹240,000 amortized over 36 months plus ₹3,000/month upkeep, 400 requests/sec |
| Storage and egress | ₹2/GB-month and ₹5/GB respectively |

The simulator starts each modeled day at the minimum capacity. It distinguishes actual throughput breaches from hours that miss the utilization target. See `/rules` for the recommendation order and billing assumptions.

## Technical architecture

![Architecture diagram](docs/architecture.png)

| Layer | Service model | Role |
| --- | --- | --- |
| Frontend · Vercel static hosting | PaaS | Serves the HTML, CSS and browser JavaScript |
| Backend · Vercel Functions | PaaS | Runs stateless Node.js routes and performs the estimates |
| Database · Supabase Postgres | PaaS (managed database) | Stores workloads by scenario UUID using the server-side Data API |
| Object storage | None | Workloads fit in a Postgres JSONB column |

On the hosted app, the browser calls the same-origin API. Only the server contacts Supabase. Scenario links are accessible to anyone who has the URL. Use sample workloads without personal or confidential data. Local development can use an SQLite file.

## Proof of zero cost

The local app requires Node.js and no paid services. The intended hosted services are Vercel Hobby and Supabase Free. No hosted resources were provisioned, no payment card was entered, and no paid plan was started while building the local app. Update this section with the actual plan details after deployment. [Vercel Functions setup](https://vercel.com/docs/functions/runtimes/node-js) · [Supabase Data API setup](https://supabase.com/docs/guides/api)

## Scaling to 800 users

As 800 students open the app, static hosting can serve cacheable assets independently of the API. An estimate performs a bounded calculation on 24 values and makes no database calls. A simultaneous burst of saves and comparison reads is more likely to saturate database throughput or API quotas first. Serverless concurrency can absorb estimator traffic. Bounded retries for reads, request throttling, and caching by scenario ID would reduce pressure if observed traffic approaches platform limits. The 800-user scenario has not been load-tested on a hosted environment.

## Setup and API

Run with Node.js 24.

```powershell
npm.cmd start
```

Open [CloudWise locally](http://localhost:3000). The local database defaults to `scenarios.sqlite`. To use Supabase, run [docs/schema.sql](docs/schema.sql) in its SQL Editor, enable the Data API for the public schema, and set `SUPABASE_URL` and `SUPABASE_SECRET_KEY`. For Vercel, import your repository with the **Other** framework preset. Set your roll number and Supabase environment variables before deploying. Vercel's Git integration supplies `VERCEL_GIT_COMMIT_SHA` for the health endpoint. [Vercel project configuration](https://vercel.com/docs/project-configuration/vercel-json) · [Supabase API keys](https://supabase.com/docs/guides/getting-started/api-keys)

| Environment variable | Use |
| --- | --- |
| `ROLL_NO` | Student roll number returned by health |
| `APP_COMMIT` | Optional commit SHA for environments without Vercel Git metadata |
| `SUPABASE_URL` | Supabase project URL |
| `SUPABASE_SECRET_KEY` | Supabase secret API key, available to the server only |
| `SUPABASE_SERVICE_ROLE_KEY` | Legacy service-role JWT for projects using legacy keys |
| `PORT` | Local HTTP port, defaults to 3000 |
| `LOCAL_DATABASE` | Optional local SQLite file path |

| Method and path | Response |
| --- | --- |
| `GET /health` | `roll_no`, `problem`, and seven-character `commit` when configured |
| `GET /api/config` | Rate card, traffic templates, and recommendation rules |
| `POST /api/estimate` | Normalized workload, recommendation and reasons, five cost rows, both simulations, mixed plan and break-even |
| `POST /api/scenarios` | Creates a scenario from the same input and returns `201` with `id` and `url` |
| `GET /api/scenarios/{id}` | Recomputes the estimate for the saved workload |

`POST /api/estimate` and `POST /api/scenarios` accept `Content-Type: application/json`. Traffic contains 24 hourly requests-per-second values starting at midnight. All amounts in responses are in INR. Hour arrays use zero-based indexes. `saasFit`, `publicTier` and `sharedGovernance` are optional booleans.

```json
{
  "name": "College ERP",
  "users": 800,
  "traffic": [8,6,5,5,6,12,24,66,125,230,306,280,208,185,222,196,142,94,62,48,34,24,16,10],
  "storageGb": 120,
  "dataOutGb": 250,
  "osControl": false,
  "campusOnly": true
}
```

Cost rows contain `compute`, `storage`, `transfer` and `total`. Simulation results include `needed`, `actual`, `peak`, `breachHours`, `targetMissHours`, `wastePercent` and `savings`. Invalid inputs return `400` with an `error` message. Missing scenarios return `404`. A database outage returns `503`.

## Important links

| Deliverable | Status |
| --- | --- |
| Live frontend and `/health` | Pending deployment |
| Public GitHub repository | [vikram-sharma-96/CloudWise](https://github.com/vikram-sharma-96/CloudWise) |
| 2–3 minute demo video | Pending recording and upload |
| Architecture diagram | [PNG](docs/architecture.png) |

## Declaration

OpenAI Codex assisted with reading the brief, generating the application and documentation, testing local behavior, and organizing the existing project files into commits for publication.
