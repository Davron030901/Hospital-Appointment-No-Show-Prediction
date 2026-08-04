"""FastAPI application exposing no-show risk to clinic operations tooling.

Endpoints
    GET  /health        liveness + whether a model is loaded
    GET  /model/info    version, training date, headline metrics
    GET  /reference     dropdown values the frontend needs
    POST /predict       one appointment
    POST /predict/batch a whole day's schedule

The service scores appointments. It never writes to a scheduling system,
never cancels anything and never makes a clinical decision.
"""

from __future__ import annotations

import logging
import os

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from src import config
from src.api import service
from src.api.schemas import (
    AppointmentIn,
    BatchIn,
    BatchOut,
    HealthOut,
    ModelInfoOut,
    PredictionOut,
)

logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
logger = logging.getLogger("noshow-api")

app = FastAPI(
    title="No-Show Risk API",
    version="0.1.0",
    description=(
        "Estimates how likely a scheduled outpatient appointment is to become "
        "a no-show, so clinic staff can prioritise reminders and follow-up. "
        "Decision support only."
    ),
)

# Origins allowed to call the API from a browser.
#
# Three ways to configure, checked in order:
#
#   CORS_ALLOW_ORIGIN_REGEX  a pattern -- needed for Vercel, where every
#                            preview deployment gets a fresh hostname, e.g.
#                            ^https://noshow-[a-z0-9-]+\.vercel\.app$
#   CORS_ALLOW_ORIGINS       an explicit comma-separated list
#   (neither)                development default: any localhost / 127.0.0.1
#                            port, since Vite picks the port and a browser
#                            treats those two hostnames as different origins
_origin_regex = os.getenv("CORS_ALLOW_ORIGIN_REGEX", "").strip()
_configured_origins = os.getenv("CORS_ALLOW_ORIGINS", "").strip()

_cors_kwargs: dict = {
    "allow_credentials": False,
    "allow_methods": ["GET", "POST"],
    "allow_headers": ["*"],
}

if _origin_regex:
    _cors_kwargs["allow_origin_regex"] = _origin_regex
    if _configured_origins:
        # Both set: the fixed production domain plus the preview pattern.
        _cors_kwargs["allow_origins"] = [
            o.strip() for o in _configured_origins.split(",") if o.strip()
        ]
elif _configured_origins:
    _cors_kwargs["allow_origins"] = [
        o.strip() for o in _configured_origins.split(",") if o.strip()
    ]
else:
    _cors_kwargs["allow_origin_regex"] = r"^http://(localhost|127\.0\.0\.1)(:\d+)?$"

app.add_middleware(CORSMiddleware, **_cors_kwargs)
logger.info("CORS configured: %s", _origin_regex or _configured_origins or "local development")


@app.exception_handler(ValueError)
async def _value_error_handler(request: Request, exc: ValueError):
    """A bad appointment is the caller's problem, not a server fault."""
    return JSONResponse(
        status_code=422,
        content={"error": "invalid_input", "detail": str(exc)},
    )


@app.exception_handler(service.ModelNotLoaded)
async def _model_missing_handler(request: Request, exc: service.ModelNotLoaded):
    return JSONResponse(
        status_code=503,
        content={"error": "model_unavailable", "detail": str(exc)},
    )


def _pipeline():
    try:
        return service.load_pipeline()
    except service.ModelNotLoaded as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


# --------------------------------------------------------------------------
# Meta
# --------------------------------------------------------------------------
@app.get("/health", response_model=HealthOut, tags=["meta"])
def health() -> HealthOut:
    try:
        pipeline = service.load_pipeline()
    except service.ModelNotLoaded:
        return HealthOut(status="degraded", model_loaded=False)
    return HealthOut(status="ok", model_loaded=True, model_version=pipeline.model_version)


@app.get("/model/info", response_model=ModelInfoOut, tags=["meta"])
def model_info() -> ModelInfoOut:
    return ModelInfoOut(**_pipeline().info())


@app.get("/reference", tags=["meta"])
def reference() -> dict:
    """Values the frontend needs to build its forms without hard-coding them."""
    pipeline = _pipeline()
    return {
        "neighbourhoods": sorted(pipeline.categories["neighbourhood"]),
        "tiers": [config.TIER_HIGH, config.TIER_MEDIUM, config.TIER_LOW],
        "disclaimer": config.DISCLAIMER,
    }


# --------------------------------------------------------------------------
# Prediction
# --------------------------------------------------------------------------
@app.post("/predict", response_model=PredictionOut, tags=["prediction"])
def predict_one(appointment: AppointmentIn) -> PredictionOut:
    return service.predict([appointment], _pipeline())[0]


@app.post("/predict/batch", response_model=BatchOut, tags=["prediction"])
def predict_batch(payload: BatchIn) -> BatchOut:
    predictions = service.predict(payload.appointments, _pipeline())
    return BatchOut(
        count=len(predictions),
        predictions=predictions,
        summary=service.summarise(predictions),
    )


@app.get("/", include_in_schema=False)
def root() -> dict:
    return {"service": "No-Show Risk API", "docs": "/docs", "health": "/health"}
