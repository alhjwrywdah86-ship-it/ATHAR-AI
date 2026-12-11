import base64
import logging
from datetime import datetime, timedelta, timezone
from typing import Dict, Optional, Tuple
from zoneinfo import ZoneInfo

import httpx
from sqlalchemy import asc, func
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.security import decrypt_social_token
from app.db.models import (
    CardDesign,
    ContentItem,
    PublishLog,
    PublishSchedule,
    SocialAccount,
    Workspace,
)

logger = logging.getLogger("athar.scheduler")


def ensure_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def get_workspace_today_start_utc(tz_name: str) -> datetime:
    tz_label = (tz_name or "Asia/Aden").strip() or "Asia/Aden"
    try:
        tz = ZoneInfo(tz_label)
    except Exception:
        tz = timezone(timedelta(hours=3))  # Asia/Aden UTC+03:00 fallback
    local_now = datetime.now(tz)
    local_midnight = local_now.replace(hour=0, minute=0, second=0, microsecond=0)
    return local_midnight.astimezone(timezone.utc)


def compute_next_schedule(current: datetime, rule: str) -> Optional[datetime]:
    base = ensure_utc(current)
    now = datetime.now(timezone.utc)
    if rule in {"daily", "fajr_adhkar", "morning_adhkar", "evening_adhkar"}:
        nxt = base + timedelta(days=1)
        while nxt <= now:
            nxt += timedelta(days=1)
        return nxt
    if rule in {"weekly", "friday_special"}:
        nxt = base + timedelta(days=7)
        while nxt <= now:
            nxt += timedelta(days=7)
        return nxt
    return None


def format_post_message(content: ContentItem, dedication_note: str) -> str:
    lines = [content.body_text.strip()]
    if content.source_reference:
        suffix = f" ({content.hadith_grade})" if content.hadith_grade else ""
        lines.append(f"— {content.source_reference}{suffix}")
    if dedication_note:
        lines.append(f"\n{dedication_note}")
    return "\n".join(lines)


async def dispatch_to_meta(
    social: SocialAccount,
    message: str,
    rendered_image_url: str = "",
) -> Tuple[bool, str, str]:
    try:
        plain_token = decrypt_social_token(social.encrypted_access_token)
    except ValueError:
        return False, "", "تعذر فك تشفير رمز الوصول الخاص بالصفحة"

    if not plain_token or plain_token == "PENDING_REAL_PAGE_TOKEN":
        return False, "", "لم يتم حفظ رمز وصول حقيقي للصفحة بعد. يرجى إدخال رمز الوصول الممدد وحفظه أولاً."

    if plain_token.startswith(("MOCK_", "TEST_", "DEMO_")):
        sim_id = f"{social.page_id}_{int(datetime.now(timezone.utc).timestamp())}"
        return True, sim_id, ""

    settings = get_settings()
    version = settings.META_GRAPH_API_VERSION
    try:
        async with httpx.AsyncClient(timeout=25.0) as client:
            if rendered_image_url.startswith("data:image/") and "," in rendered_image_url:
                b64_part = rendered_image_url.split(",", 1)[1]
                img_bytes = base64.b64decode(b64_part)
                resp = await client.post(
                    f"https://graph.facebook.com/{version}/{social.page_id}/photos",
                    data={"caption": message, "access_token": plain_token},
                    files={"source": ("athar-card.png", img_bytes, "image/png")},
                )
            elif rendered_image_url.startswith("http"):
                resp = await client.post(
                    f"https://graph.facebook.com/{version}/{social.page_id}/photos",
                    data={"url": rendered_image_url, "caption": message, "access_token": plain_token},
                )
            else:
                resp = await client.post(
                    f"https://graph.facebook.com/{version}/{social.page_id}/feed",
                    data={"message": message, "access_token": plain_token},
                )
            payload = resp.json()
            if resp.status_code >= 400 or "error" in payload:
                err_msg = payload.get("error", {}).get("message", f"Meta HTTP {resp.status_code}")
                return False, "", err_msg
            return True, payload.get("post_id") or payload.get("id") or "", ""
    except Exception as exc:
        return False, "", str(exc)


async def execute_schedule_item(
    db: Session,
    schedule_id: str,
    bypass_engine_check: bool = False,
) -> Tuple[bool, str, str]:
    schedule = db.get(PublishSchedule, schedule_id)
    if not schedule:
        return False, "مهمة الجدولة غير موجودة", ""

    workspace = db.get(Workspace, schedule.workspace_id)
    if not workspace:
        return False, "مساحة العمل غير موجودة", ""

    if not bypass_engine_check and workspace.engine_status != "running":
        return False, "محرك النشر متوقف أو في حالة إيقاف مؤقت", ""

    today_start = get_workspace_today_start_utc(workspace.timezone)
    today_count = (
        db.query(func.count(PublishLog.id))
        .filter(
            PublishLog.workspace_id == workspace.id,
            PublishLog.status == "success",
            PublishLog.published_at >= today_start,
        )
        .scalar()
        or 0
    )
    if today_count >= workspace.daily_post_limit:
        return False, f"تم بلوغ الحد اليومي للنشر ({workspace.daily_post_limit})", ""

    social = (
        db.query(SocialAccount)
        .filter(SocialAccount.id == schedule.social_account_id, SocialAccount.workspace_id == workspace.id)
        .first()
    )
    if not social or social.connection_status != "connected":
        now = datetime.now(timezone.utc)
        schedule.status = "failed"
        schedule.retry_count += 1
        db.add(
            PublishLog(
                workspace_id=workspace.id,
                schedule_id=schedule.id,
                social_account_id=social.id if social else schedule.social_account_id,
                status="failed",
                error_message="الصفحة غير متصلة بعد أو لم يُحفظ رمز الوصول الممدد الحقيقي",
                published_at=now,
            )
        )
        db.commit()
        return False, "الصفحة غير متصلة بعد أو لم يُحفظ رمز الوصول الحقيقي", ""

    content: Optional[ContentItem] = None
    if schedule.content_id:
        content = (
            db.query(ContentItem)
            .filter(ContentItem.id == schedule.content_id, ContentItem.workspace_id == workspace.id)
            .first()
        )
    else:
        content = (
            db.query(ContentItem)
            .filter(ContentItem.workspace_id == workspace.id, ContentItem.verification_status == "verified")
            .order_by(asc(ContentItem.publish_count), asc(ContentItem.last_published_at))
            .first()
        )

    if not content:
        return False, "لا يوجد محتوى موثق متاح للنشر", ""

    now = datetime.now(timezone.utc)
    if content.verification_status != "verified":
        schedule.status = "failed"
        db.add(
            PublishLog(
                workspace_id=workspace.id,
                schedule_id=schedule.id,
                social_account_id=social.id,
                status="failed",
                error_message="ممنوع النشر: المحتوى لم يجتز التدقيق الشرعي ATHAR VERIFY",
                published_at=now,
            )
        )
        db.commit()
        return False, "ممنوع النشر: المحتوى غير موثق شرعياً", ""

    image_url = ""
    if schedule.card_design_id:
        card = db.get(CardDesign, schedule.card_design_id)
        if card and card.rendered_image_url:
            image_url = card.rendered_image_url

    schedule.status = "processing"
    db.commit()

    message = format_post_message(content, workspace.dedication_note)
    ok, post_id, error_msg = await dispatch_to_meta(social, message, image_url)

    if ok:
        schedule.status = "published"
        content.publish_count += 1
        content.last_published_at = now
        db.add(
            PublishLog(
                workspace_id=workspace.id,
                schedule_id=schedule.id,
                social_account_id=social.id,
                platform_post_id=post_id,
                status="success",
                published_at=now,
            )
        )
        next_run = compute_next_schedule(schedule.scheduled_for, schedule.recurrence_rule)
        if next_run:
            db.add(
                PublishSchedule(
                    workspace_id=workspace.id,
                    content_id=None,
                    social_account_id=social.id,
                    scheduled_for=next_run,
                    recurrence_rule=schedule.recurrence_rule,
                    status="pending",
                )
            )
        db.commit()
        logger.info("Published schedule %s to page %s (post_id=%s)", schedule.id, social.page_id, post_id)
        return True, "تم النشر بنجاح", post_id

    schedule.status = "failed"
    schedule.retry_count += 1
    db.add(
        PublishLog(
            workspace_id=workspace.id,
            schedule_id=schedule.id,
            social_account_id=social.id,
            status="failed",
            error_message=error_msg,
            published_at=now,
        )
    )
    db.commit()
    logger.warning("Failed schedule %s for page %s: %s", schedule.id, social.page_id, error_msg)
    return False, error_msg, ""


async def run_due_schedules_tick(db: Session, workspace_id: Optional[str] = None) -> Dict[str, int]:
    now = datetime.now(timezone.utc)
    query = (
        db.query(PublishSchedule)
        .join(Workspace, Workspace.id == PublishSchedule.workspace_id)
        .filter(
            PublishSchedule.status == "pending",
            Workspace.engine_status == "running",
        )
    )
    if workspace_id:
        query = query.filter(PublishSchedule.workspace_id == workspace_id)

    candidates = query.order_by(asc(PublishSchedule.scheduled_for)).limit(25).all()
    due_ids = [row.id for row in candidates if ensure_utc(row.scheduled_for) <= now][:10]

    published = 0
    failed = 0
    for sched_id in due_ids:
        ok, _, _ = await execute_schedule_item(db, sched_id, bypass_engine_check=False)
        if ok:
            published += 1
        else:
            failed += 1

    if due_ids:
        logger.info(
            "Scheduler tick processed=%d published=%d failed=%d",
            len(due_ids),
            published,
            failed,
        )
    return {"processed": len(due_ids), "published": published, "failed": failed}
