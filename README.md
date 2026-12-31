# Relay | Field desk

**Deadline** — Submit the Google Form within two days (48 hours) of the time we send you the assignment. This includes setup, downloads, development, testing, documentation and uploads.

Read Assignment.pdf first. Start your private AI log before your first prompt. Keep all submission documents outside the repository.

## Run with Docker only

Use Docker Desktop with Linux containers or Docker Engine and a modern Compose v2+ plugin. Use Git for the submission. No host Node, npm, psql, Python, cloud account or API key. Internet is needed for the initial image pull and npm install inside the build. Budget 8 GB free disk and 4 GB RAM for Docker, more if building large indexes. Keep the extracted folder separate from other Compose projects. If multiple checkouts share a directory name, use a different Compose project name (-p) for each. Run one stack at a time on port 3180. If an older Relay version is running, stop it first. Use a new Compose project for this release.

From the directory containing compose.yaml run:

    docker compose up -d --build --wait
    docker compose exec app npm test

Visit http://127.0.0.1:3180. Only the web port is published, on loopback. This local exercise uses fixed disposable database credentials. Do not deploy it. First launch generates 12,096,000 inspections across 12 batches, 24 card IDs and two depots. The archive occupies about 2.5 GB before WAL, images and optional indexes. Allow several minutes. To see progress in a second terminal:

    docker compose logs -f seed
    docker compose ps -a

The seed service should finish with exit code 0. Re-running the startup command reuses the database. An interrupted initial seed transaction rolls back. If disk is full, free space before retrying. The app runs Node 24.16.0 with pg 8.23.1 and PostgreSQL 16.16. Both base images are pinned by digest. Host hardware, Docker versions and disk caching still affect timings.

## Choosing work

All seven tasks are open to everyone. Choose the problem you can investigate and explain best. One well-understood change is sufficient. We look for a clear diagnosis, evidence, judgement about AI suggestions and ownership of every line you submit. There are no task-specific points. The usual public repo, bundle, personal report and private prompt log rules apply.

## Local answers (required for D or E only)

The default stack uses the pgvector 1.0.0 image with PostgreSQL 16.16 but ordinary search never calls a model. A, B, C, F and G require no model downloads. For D or E use these commands after the initial handover commit:

    docker compose --profile rag up -d --build --wait
    docker compose exec app npm run rag:setup
    docker compose exec app npm run rag:test
    docker compose exec app npm run rag:eval -- --dev

For D also run **docker compose exec app node tools/paraphrases.ts** before and after editing. This separate retrieval-only diagnostic uses eight informal questions and the same real query embedding and pgvector ranking. The target is the nearest relevant note, even if it only partially answers a question. Discuss ambiguity. You still need the full model evaluation.

For the final comparison run the last command without -- --dev. Run the full baseline once on the unchanged starter first and keep its output. Do not tune on check. A full run makes 28 local generations, which can take several minutes on CPU. Record both model digests, split metrics, representative failures and retrieval/generation times. Review the generated text manually. An exact source phrase alone does not prove the answer is correct.

Allow roughly 12 GB free disk in total and 6–8 GB memory for Docker when running both models. Hardware and image caches affect requirements. Docker downloads Ollama and the two public weights on first setup. Allow time for roughly 1.3 GB of weights in addition to the Docker images. Keep Docker running while setup downloads them. No GPU, API key, .env or host model installation is needed. The model service has no published host port. The only app requests to a model go to the Compose network. No candidate code or questions are sent to a hosted inference provider.

Reload http://127.0.0.1:3180 after setup. Type a question and click **Ask locally**. Typing alone still uses the legacy keyword search. Compare “How long to recharge the camera battery?” at Pier and Ridge. Inspect the response to GET /api/ask?site=pier&q=camera%20battery in the browser network panel. It includes hits, answer (null or {id,quote,text}) and a timing/source trace. If the service fails, /api/ask returns 503 without substituting keyword output. GET /api/rag/status controls button visibility.

- tools/setup.ts downloads missing weights, checks digests against src/ollama.ts and rebuilds the notes table in one transaction. Each short manual is one passage. Run setup again after changing how documents are indexed. Stored weights are reused. The pinned CPU package can report 0.0.0 in Ollama logs. Verify its installed version with docker compose exec ollama apk list --installed ollama. A digest mismatch means a model tag changed. Record the actual digest and contact the interviewer instead of disabling the check.
- Ollama (Alpine package 0.13.0-r0) runs nomic-embed-text:latest for 768-dimensional document and query vectors, then qwen2.5:1.5b generates a structured answer from selected passages. src/rag.ts combines pgvector cosine search within a depot with lexical scoring. The 12-million-row inspection archive is separate from the 48 manual passages.
- npm run rag:test inside app checks installed model digests, indexing and real HTTP inference across both sites. Add tests for your change. npm run rag:eval executes the same pipeline directly. npm run eval measures only the old keyword path and cannot substitute for the model runs. Log your own exploratory prompts separately from the supplied automated queries. Reference the fixture and command for unchanged automated runs.
- If interrupted, rerun setup. A failed model download is an environment issue. Keep the error output for the hiring team. Do not silently replace a model. Inspect docker compose logs ollama app for errors. Restart app after server edits. Stop all services with docker compose --profile rag down. This keeps both volumes. Adding -v erases both the database and downloaded models.

## Work inside the stack

    docker compose exec app npm run bench
    docker compose exec app npm run eval
    docker compose exec app npm run probe
    docker compose exec db psql -U relay -d relay

The application reads source directories from the extracted files. Edit on the host. Run docker compose restart app after server edits. Tests and benchmarks start new processes and always read current source. For dependencies or package scripts, rebuild with the startup command. To add packages, update package.json and regenerate the lock using Docker from the project folder (POSIX shell):

    docker compose run --rm --no-deps -v "$PWD:/work" -w /work app npm install --package-lock-only --ignore-scripts

Place schema updates in db/seed.sql after the initial seed conditional and before COMMIT, or include a separate file there with a relative psql include. Keep the seed data intact. Make migrations safe on repeat runs. Apply with docker compose run --rm seed and test on a clean volume too.

    docker compose down

This stops the stack and preserves data. To deliberately erase this project's local data, including test bookings and schema changes, run docker compose down -v instead. Then start again. Never commit volumes or dumps.

## Additional API contracts

- GET /api/history?site=pier returns {items,next}. Each item has event_id, recorded_at, card_id and detail. Use the URL-encoded next token as the before parameter on the next GET. The token format may change for task F. Use null at end of results.
- POST /api/reserve?site=pier&card=A01 with header Idempotency-Key (1–100 nonblank characters) consumes one unit. Each site/card starts with five. Return 200 with {id} for success or replay, 409 for exhausted stock, 400 for invalid inputs. Replays are scoped by site, card and key. No body required.
- npm run probe inside the app sends bursts to a fresh HTTP server backed by disposable stock and booking tables in a temporary schema. It also checks two real history pages. In default mode it prints PASS/FAIL observations and exits normally even when an intended defect is present. For a regression check run docker compose exec app npm run probe -- F or docker compose exec app npm run probe -- G. Use both instead of the letter for both checks. These modes return a failing exit code on the original defects. F checks ordering and completeness on the first two Pier pages. G checks repeated and distinct key bursts. These are sample checks. Add your own regression and boundary cases. Preserve schema search paths when changing queries. The tool expects the original tables, columns and serial ID. Adapt new migrations for isolated tests separately without weakening the probe.
- The benchmark and tests expect the original archive. Use separate test data or roll back mutations. Keep runtime logic independent of the data generator.

## Map
- src/main.ts starts the Node HTTP server. src/server.ts routes requests and serves web/.
- src/catalog.ts builds site-specific cards from data/manuals.json and simulates an asset service. IDs repeat across depots.
- src/search.ts ranks cards and selects an extract. tools/eval.ts runs these functions directly.
- web/ contains the browser UI. test/ contains smoke tests. Add tests under test/*.test.ts or document any additional runner.

## Board and search routes
- /api/board?site=pier returns {items: [{id,title,body,site,shelf,inspections,latest}, ...]} in catalog order. Include batch 12 count and most recent event ID per site/card (newest timestamp, then highest event ID; null when absent).
- /api/search?site=ridge&q=radio returns {hits: [{card,score}, ...], answer: {id,quote} | null}. Up to five hits. The answer ID refers to a returned card at that site. Query length is 1–160 after trimming.
- Both require site=pier or site=ridge. Invalid inputs return 400. A provider failure can return 503.

## Evidence
Run docker compose exec app npm run bench for 12 alternating depot requests on a fresh local server with four concurrent workers. Each worker starts its next request after finishing one. Times cover HTTP through response validation. p95 is the nearest-rank 95th percentile including failures. With 12 samples it is the maximum. Report failures, provider calls, rejections and valid responses/sec too. For a longer run use:

    docker compose exec -e REQUESTS=60 -e CONCURRENCY=4 app npm run bench

Use the same configuration before and after. No internet load tests. Do not extrapolate to production traffic.

The keyword and local model evaluations share the Pier queries. Each row is [split, query, expected ID or null, required quote fragment or null]. Tune on dev. Reserve check for final comparison and disclose if you used it during development. Both sets are public and small.
- top1 counts correct first cards. MRR@5 averages 1/rank of the expected card, zero if absent from the first five.
- grounded counts correct IDs with a verbatim body span containing the expected fragment. abstained counts null answers on unsupported questions.
- These proxies miss some errors. Inspect examples yourself. Keep custom evaluation cases separate.

## Submission
See pages 1 and 5 of Assignment.pdf for the Git workflow and required files. Keep the submission documents outside this public repository. Copy AI-log-template.md to a private location before filling it in.

## Changes to the starter
Each task is one commit. All tests run with docker compose exec app npm test, or one file at a time with docker compose exec app node --test test/NAME.test.ts.

- **B, test/cache.test.ts.** Search results are cached per depot and normalised query in src/cache.ts, with the 64 most recently used entries kept per server. Notes are bundled with the code, so a restart is the only invalidation needed today. If notes become editable, or ranking starts to depend on live data, clear the affected depot when its notes change.
- **C, test/latest.test.ts.** Each new query, depot change or retry aborts the previous request, and only the newest one may update the page. The tests run the real page in jsdom (a development dependency, so rebuild the image after pulling) against an API whose replies are released by hand, in any order.
- **F, test/history.test.ts, db/history.sql.** The next token is the last row's time in microseconds and its event ID, so each page starts from an index position instead of an offset. Apply the index to an existing database with docker compose run --rm seed. It takes a minute or two, about 470 MB, and blocks writes to events while it builds. On the development machine it raised the cost of a 100,000-row insert from about 0.8 to 1.4 seconds.
- **G, test/reserve.test.ts, db/bookings.sql.** A reservation locks its stock row, then checks the key, takes a unit and stores the booking in one transaction, so any number of application processes take turns. A unique index backs this up. If an existing database already holds repeated bookings, the migration keeps the first and moves the others to bookings_repeats for review without changing stock. The tests start two application processes on ports 3101 and 3102 inside the container.
- **A, test/board.test.ts, db/board.sql.** Each board runs one index-only statement alongside its 24 provider calls. All boards on a server share eight provider slots in arrival order. If a call fails, that board returns 503 and its queued calls are dropped, as they are when the browser disconnects. The limit is per process, so several processes sharing one provider would need a shared limit. The queue is unbounded, so under sustained overload cap it and return 503 with Retry-After.
- **D, test/ranking.test.ts, tools/ranking.ts.** Vector similarity leads and a lexical score between 0 and 1 (src/lexical.ts) adjusts it. That score ignores grammar and gives rare words more weight. With the rag profile running, docker compose exec app node tools/ranking.ts compares the starter, vector-only and current rankings on both splits, the paraphrases, six new cases in data/ranking-cases.json and every single-note word. Add --dev to leave out the check split.
- **E, test/evidence.test.ts, test/evidence-page.test.ts, tools/evidence.test.ts.** The model judges each sentence of the two best notes separately, and the answer is written from the best one only if "Yes" is likelier than "No". src/evidence.ts then refuses any reply with an inexact quote, a wrong source, an unsupported word or number, or a changed negation. /api/ask returns null in those cases, with the reason in trace.refused. This refuses some answerable questions, so review those reasons in use. With the rag profile running, docker compose exec app node --test tools/evidence.test.ts tries ten new questions on the real models.
- **Across tasks, test/search.test.ts, test/latest.test.ts, test/abandoned.test.ts.** Search now leaves out notes that match nothing, so an unknown word gives an empty result instead of five unrelated notes and a quick answer. The page keeps the depot and query in its address, so a reload stays at the same depot. It also shows shelves, explains empty and failed searches, and supports dark mode and small screens. Leaving or replacing a local question cancels its remaining model calls.
