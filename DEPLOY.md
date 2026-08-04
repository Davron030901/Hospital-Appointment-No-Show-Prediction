# Deploying

Backend → **Render** (Docker). Frontend → **Vercel** (static build).

The two halves are deployed in a specific order, because each needs the
other's URL:

```
1. Render  → get the API URL
2. Vercel  → build the dashboard against that URL
3. Render  → allow the dashboard's origin through CORS
```

Skipping step 3 produces a dashboard that loads but shows *"Can't reach the
risk service"* — the most common way this goes wrong.

---

## Before you start

**Train the model and commit the artifact.**

```bash
cd backend
python scripts/download_data.py
python -m src.models.train
```

Render builds the image from your git checkout, so
`backend/models/noshow_pipeline.joblib` (1.6 MB) **must be committed**. It is
deliberately not in `.gitignore` for this reason. Without it the API starts
but every prediction returns `503 model_unavailable`.

```bash
git add backend/models/noshow_pipeline.joblib backend/models/evaluation.json
git commit -m "Add trained model artifact"
git push
```

Verify before deploying:

```bash
git ls-files backend/models/    # both files must be listed
```

The raw CSV stays ignored — it is 11 MB and the container never needs it.

---

## 1. Backend on Render

### Option A — Blueprint (recommended)

`render.yaml` is in the repository root.

1. Render dashboard → **New** → **Blueprint**
2. Connect the repository → **Apply**

Render reads the blueprint and creates the service with the Docker runtime,
the correct build context and the `/health` health check already set.

### Option B — manual

**New** → **Web Service** → connect the repository, then:

| Setting | Value |
|---|---|
| Language / Runtime | **Docker** |
| Dockerfile Path | `./backend/Dockerfile` |
| Docker Build Context Directory | `./backend` |
| Health Check Path | `/health` |
| Instance Type | Free (or Starter) |

Both paths matter. Leave the build context at the repository root and
`COPY src/ ./src/` fails, because the Dockerfile's paths are relative to
`backend/`.

### Port binding

Nothing to configure. Render injects `PORT`, and the container's start
command reads it:

```dockerfile
ENV PORT=8000
CMD uvicorn src.api.main:app --host 0.0.0.0 --port ${PORT} --workers 1
```

It is shell form on purpose — the exec form `["uvicorn", ..., "${PORT}"]`
passes the literal string `${PORT}` and the container fails to bind.

### First deploy

The build takes roughly 4–6 minutes (LightGBM, scikit-learn and pandas are
large wheels). When it finishes:

```bash
curl https://YOUR-SERVICE.onrender.com/health
# {"status":"ok","model_loaded":true,"model_version":"0.1.0"}
```

`"model_loaded": false` means the artifact was not committed — go back to
*Before you start*.

Note the service URL. You need it for step 2.

---

## 2. Frontend on Vercel

**Add New** → **Project** → import the repository.

| Setting | Value |
|---|---|
| Framework Preset | Vite |
| **Root Directory** | **`frontend`** |
| Build Command | `npm run build` (default) |
| Output Directory | `dist` (default) |

Setting the root directory is the step people miss. Leave it at the
repository root and Vercel finds no `package.json` and fails immediately.

### Environment variable

Project → **Settings** → **Environment Variables**:

| Key | Value | Environments |
|---|---|---|
| `VITE_API_BASE_URL` | `https://YOUR-SERVICE.onrender.com` | Production, Preview |

No trailing slash. It must be an **absolute URL** — the `/api` value used in
development relies on Vite's dev proxy, which does not exist in a static
build.

Vite inlines `VITE_*` variables **at build time**, so changing this value
requires a redeploy, not just a restart. Deployments → ⋯ → **Redeploy**.

### Omitting it

Leave `VITE_API_BASE_URL` unset and the dashboard deploys in demo mode,
serving the bundled fixtures. This is a legitimate way to publish a
reviewable link without running a backend at all — the side rail says
"Demo data" so nobody mistakes it for live output.

`vercel.json` already handles SPA routing (so `/model` deep-links work rather
than 404), immutable caching for hashed assets, and basic security headers.

---

## 3. Allow the dashboard through CORS

Back on Render → your service → **Environment**:

| Key | Value |
|---|---|
| `CORS_ALLOW_ORIGINS` | `https://your-project.vercel.app` |
| `CORS_ALLOW_ORIGIN_REGEX` | `^https://your-project-[a-z0-9-]+\.vercel\.app$` |

The second one is not optional if you want preview deployments to work.
Vercel gives every branch and every pull request its own hostname
(`your-project-git-feature-yourname.vercel.app`), and a browser treats each
as a distinct origin. An explicit list would need updating on every branch.

Replace `your-project` with your actual Vercel project name in both.

Save — Render restarts the service automatically. Confirm from the logs:

```
INFO CORS configured: ^https://your-project-[a-z0-9-]+\.vercel\.app$
```

Or check a preflight directly:

```bash
curl -i -X OPTIONS https://YOUR-SERVICE.onrender.com/predict \
  -H "Origin: https://your-project.vercel.app" \
  -H "Access-Control-Request-Method: POST"
# 200, with an access-control-allow-origin header
```

Neither variable set → the API falls back to allowing `localhost` only, which
is right for development and wrong for production.

---

## 4. Verify end to end

Open the Vercel URL. You should see:

- **"Live model"** in the side rail (not "Demo data")
- the schedule populated and the triage ribbon drawn
- real figures on the **Model** page — PR-AUC 0.361, ROC-AUC 0.748

Browser dev tools → Network: `POST /predict/batch` returns **200**.

If the Model page shows metrics but the schedule is empty, the batch call
failed — check the response there specifically.

---

## The free tier spins down

Render's free plan suspends a service after ~15 minutes of inactivity. The
next request wakes it, which takes **around 50 seconds**.

The dashboard handles this: requests have a 60-second budget, and a slow
failure says *"It may be waking from idle, which takes up to a minute on free
hosting"* rather than reporting the service as down. But the first visitor
after a quiet period still waits.

For a demo you are presenting live, either:

- open the dashboard a minute before you start, or
- hit `https://YOUR-SERVICE.onrender.com/health` first to wake it, or
- upgrade to Starter, which does not spin down.

Free instances also have 512 MB of RAM. The model plus FastAPI sits well
inside that, but keep `--workers 1` — each worker loads its own copy.

---

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `503 model_unavailable` | Artifact not committed | Commit `backend/models/*.joblib`, redeploy |
| Build: `COPY src/: not found` | Wrong build context | Set Docker context to `./backend` |
| Vercel: no `package.json` | Wrong root directory | Set root directory to `frontend` |
| Dashboard says "Demo data" | `VITE_API_BASE_URL` unset, or set after the build | Set it, then **redeploy** |
| CORS error in the console | Origin not allowed | Set both CORS variables on Render |
| Preview deploys blocked, production fine | Only the explicit list is set | Add `CORS_ALLOW_ORIGIN_REGEX` |
| `/model` 404s on refresh | SPA rewrite missing | `vercel.json` handles it — confirm it is committed |
| First load times out | Free instance waking | Wait ~50s and retry, or upgrade |
| Container exits at boot | Exec-form `CMD` with `${PORT}` | Keep the shell form in the Dockerfile |

---

## Running the whole thing locally instead

```bash
docker compose up --build     # API :8000, dashboard :5173
```

`docker-compose.yml` puts nginx in front of the dashboard and proxies `/api`
to the API container, so both share an origin and CORS never enters the
picture. That is why the compose setup needs no CORS configuration while the
split deployment does.

---

## What is not covered here

This is a prototype deployment: a single free instance, no autoscaling, no
CDN in front of the API, no secrets management, no model registry. The model
is baked into the image, so **updating the model means rebuilding and
redeploying**. For anything beyond a demo, move the artifact to object
storage and load it at startup, so a retrain does not require a new image.

There is also no authentication. The API is public and accepts predictions
from anyone who finds the URL. It returns no patient data — inputs are
supplied by the caller and nothing is stored — but it should sit behind auth
before it goes anywhere near real scheduling data.
