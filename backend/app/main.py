import asyncio
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes import router
from app.core.config import get_settings
from app.db.database import SessionLocal, init_db
from app.services.publisher import run_due_schedules_tick

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("athar.main")


async def scheduler_worker() -> None:
    logger.info("ATHAR ENGINE scheduler worker started (interval=30s)")
    while True:
        try:
            with SessionLocal() as db:
                await run_due_schedules_tick(db)
        except asyncio.CancelledError:
            logger.info("ATHAR ENGINE scheduler worker stopped")
            raise
        except Exception as exc:
            logger.exception("ATHAR ENGINE scheduler worker error: %s", exc)
        await asyncio.sleep(30)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    task = asyncio.create_task(scheduler_worker())
    try:
        yield
    finally:
        task.cancel()
        try:
            await task
        except asyncio.CancelledError:
            pass


settings = get_settings()
app = FastAPI(
    title=settings.APP_NAME,
    description="منصة نشر محتوى إيماني آلي متعدد المساحات كصدقة جارية",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(router)
