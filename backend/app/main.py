"""GeoLint — FastAPI application entry point."""
from __future__ import annotations

import logging

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, FileResponse
from fastapi.staticfiles import StaticFiles
from pathlib import Path

from app.api import api_router
from app.config.settings import get_settings

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(name)s %(message)s",
)
logger = logging.getLogger(__name__)


def create_app() -> FastAPI:
    settings = get_settings()

    app = FastAPI(
        title="GeoLint",
        description=(
            "Geospatial file measurement API. "
            "Upload KML or Shapefile ZIP archives and get accurate spatial measurements."
        ),
        version="1.0.0",
        docs_url="/docs",
        redoc_url="/redoc",
    )

    # CORS — allow all origins in development; restrict in production
    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"] if settings.app_env == "development" else [],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    # Global exception handler — never expose raw stack traces to clients
    @app.exception_handler(Exception)
    async def global_exception_handler(request: Request, exc: Exception) -> JSONResponse:
        logger.exception("Unhandled exception for %s %s", request.method, request.url)
        return JSONResponse(
            status_code=500,
            content={"detail": "An internal server error occurred. Please try again later."},
        )

    # Include API routes
    app.include_router(api_router)

    @app.get("/health", tags=["health"])
    async def health_check() -> dict:
        return {"status": "ok", "service": "GeoLint"}

    candidate_dirs = [
        Path(__file__).resolve().parent.parent.parent / "frontend",
        Path("/frontend"),
        Path(__file__).resolve().parent.parent / "frontend",
    ]
    frontend_dir = next((d for d in candidate_dirs if (d / "index.html").is_file()), None)

    if frontend_dir is not None:
        if (frontend_dir / "css").is_dir():
            app.mount("/css", StaticFiles(directory=str(frontend_dir / "css")), name="frontend-css")
        if (frontend_dir / "js").is_dir():
            app.mount("/js", StaticFiles(directory=str(frontend_dir / "js")), name="frontend-js")
        if (frontend_dir / "assets").is_dir():
            app.mount("/assets", StaticFiles(directory=str(frontend_dir / "assets")), name="frontend-assets")

        @app.get("/favicon.svg", include_in_schema=False)
        async def serve_favicon():
            favicon_file = frontend_dir / "favicon.svg"
            if favicon_file.is_file():
                return FileResponse(str(favicon_file), media_type="image/svg+xml")
            return JSONResponse(status_code=404, content={"detail": "Favicon not found"})

    @app.get("/", include_in_schema=False)
    async def serve_frontend():
        if frontend_dir is not None:
            return FileResponse(str(frontend_dir / "index.html"))
        return JSONResponse(status_code=404, content={"detail": "Frontend not found"})

    return app


app = create_app()
