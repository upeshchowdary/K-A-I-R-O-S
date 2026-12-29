# Putting KAIROS online for free

Two services:

- **Vercel** (free plan) shows the site: the `frontend` folder, served from Mumbai.
- **Render** (free plan) runs the Python backend that reads the government's mandi prices. It falls asleep after 15 minutes without a visitor and needs up to a minute to wake.

The site wakes the backend by itself when somebody opens a page. Until it answers, the site shows the last prices it knows, with their own dates.

## 1. The backend on Render

1. Deploy the backend as before and set `OGD_API_KEY` there.
2. Open `/api/v1/health/live` on its address. It must answer.
3. Open `/api/v1/market-report?day=current` on its address. It must show prices. Do this before the first Vercel build: the build keeps a copy of these prices for the first visitor.

## 2. The site on Vercel

1. In Vercel choose **Add New, Project** and pick the GitHub repository. Deploy from GitHub, not from this computer: a build from this computer would also upload files that are not in Git.
2. Set **Root Directory** to `frontend`. Leave the build settings alone: `frontend/vercel.json` holds them.
3. Under **Environment Variables** add the names below, for Production and Preview.
4. Press **Deploy**. In the build log look for the lines that start with `price-snapshot:`. They say how many prices were kept.
5. Open the site, then the Prices page.

A changed variable counts only after a new deploy.

## Environment variables on Vercel

| Name | Needed? | Without it |
|---|---|---|
| `KAIROS_PRICES_URL` | needed | No mandi prices, and the backend is not woken. The address of the backend, starting with `https://`, with nothing after the host name. |
| `GROQ_API_KEY` or `GROQ_API_KEYS` | needed for Ask KAIROS | The assistant says it is not set up. Eye loses one of its models. |
| `GEMINI_API_KEY` | needed for Eye | Eye uses the other models it has a key for. With none it says it is not set up. |
| `OPENROUTER_API_KEY` | optional | Eye has one spare model less. |
| `CDSE_CLIENT_ID`, `CDSE_CLIENT_SECRET` | optional | No satellite search, no greenness of a field, and no own map layers from the build. The base maps still work. |
| `KAIROS_CLOUD_ASR` = `on` | needed for calls | No Call button. Each spoken sentence goes to Sarvam (Telugu) or Groq (English) to be turned into words. |
| `SARVAM_API_KEY` | needed for good Telugu | Telugu is heard by Groq's Whisper, which misspells it. The free credit is small; when it is gone, the site goes on without it. |
| `KAIROS_CLOUD_TTS` = `sarvam` | optional | Replies are read by the visitor's own device, when it has the voice. |
| `EE_PROJECT_ID`, `EE_SERVICE_ACCOUNT_JSON` | optional | No Earth Engine layers. The second one holds the whole text of the key file. |
| `CESIUM_ION_TOKEN` | optional | The 3D button on Maps shows the older photograph on the hills. A token from ion.cesium.com with only `assets:read`; the account needs the asset Google Photorealistic 3D Tiles. The free plan is for personal use and trying out, with 1,000 openings a month: read its terms before many people use the site. |
| `OPENAQ_API_KEY` | optional | No readings from air stations. |
| `PLANET_API_KEY` | optional | No Planet pictures. |
| `GROQ_MODEL`, `GROQ_FALLBACK_MODELS` | optional | The usual models are used. |
| `NEXT_PUBLIC_API_BASE_URL` | optional | Nothing is lost while `KAIROS_PRICES_URL` is set. On Vercel it is the second choice for the same address. |

### Needed for signing in

Without these nobody can have an account; the farm pages still open with Try the demo on the sign-in page. How to get each one: `docs/frontend/ACCOUNTS.md`.

| Name | Without it |
|---|---|
| `AUTH_SECRET` (at least 32 letters), `AUTH_DATABASE_URL` | No accounts at all: the sign-in page says so and offers the demo. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | No Google button. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | No "Forgot password?", because its code travels by email. Signing up and in work without it. |
| `AUTH_URL` | On Vercel the project's own production address is used. Set it when the site gets another address. |

### Leave these unset on Vercel

| Name | Why |
|---|---|
| `EE_SERVICE_ACCOUNT_KEY_FILE` | It names a file on this computer. It wins over `EE_SERVICE_ACCOUNT_JSON`, and then Earth Engine fails. |
| `KAIROS_PYTHON`, `KAIROS_BACKEND_FILE`, `KAIROS_LOCAL_VOICE`, `KAIROS_LOCAL_TTS` | They belong to programs on this computer. |
| `EYE_M04` | The leaf model is not in Git and is left out of the build. |
| `DATABASE_URL` | No page of the site uses it. Accounts have their own address, `AUTH_DATABASE_URL`. |
| `OGD_API_KEY` | Only the backend reads the government's site. It belongs on Render. |

## What to know

- **Who reads the prices.** With `KAIROS_PRICES_URL` set, the backend does. On Vercel without it, the backend at `NEXT_PUBLIC_API_BASE_URL`. Anywhere else, the Python script on the same computer, as before.
- **Prices look old.** The page says so and asks again every 20 seconds, six times. If they stay old, open the backend's `/api/v1/health/live` and then its log on Render.
- **Going back.** In Vercel open **Deployments**, pick the last good one and choose **Promote**.
- **The old site on Render** still builds with `scripts/render-build.sh`. It reads prices with its own Python.
- **Protect the allowance.** In Vercel, **Firewall**, one rate-limit rule covers `/api/assistant`, `/api/eye`, `/api/maps/satellite/stats`, `/api/maps/world` (to be added by hand), `/api/voice/asr` and `/api/voice/tts`: 60 requests a minute per IP address (a call uses about 20). The site also limits each visitor by itself, but only within one running copy.
