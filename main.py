"""RYVEX Python API — issues short-lived LiveKit room tokens.

Run locally with: uvicorn main:app --reload --port 8000
Keep all LiveKit secrets on this server. Never copy them into assets/config.js.
"""

import os
import re
from typing import Optional

import httpx
from fastapi import FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from livekit import api as livekit_api


SUPABASE_URL = os.getenv("SUPABASE_URL", "").rstrip("/")
SUPABASE_PUBLISHABLE_KEY = os.getenv("SUPABASE_PUBLISHABLE_KEY", "")
LIVEKIT_URL = os.getenv("LIVEKIT_URL", "")
LIVEKIT_API_KEY = os.getenv("LIVEKIT_API_KEY", "")
LIVEKIT_API_SECRET = os.getenv("LIVEKIT_API_SECRET", "")

app = FastAPI(title="RYVEX API", version="1.0.0")

allowed_origins = [
    origin.strip()
    for origin in os.getenv("CORS_ORIGINS", "*").split(",")
    if origin.strip()
]
app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "apikey"],
)


class TokenRequest(BaseModel):
    conversationId: str = Field(min_length=36, max_length=36)
    roomName: str = Field(min_length=1, max_length=100)
    displayName: Optional[str] = Field(default="کاربر رایوکس", max_length=80)


@app.get("/")
async def health():
    return {"service": "RYVEX Python API", "status": "ok"}


@app.post("/api/livekit/token")
async def create_livekit_token(
    payload: TokenRequest,
    authorization: str = Header(default=""),
):
    if not authorization.lower().startswith("bearer "):
        raise HTTPException(status_code=401, detail="ابتدا وارد حساب رایوکس شو.")

    access_token = authorization.split(" ", 1)[1].strip()
    if not all((SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY)):
        raise HTTPException(status_code=503, detail="تنظیمات اتصال Supabase در API پایتون ناقص است.")
    if not all((LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET)):
        raise HTTPException(status_code=503, detail="تنظیمات LiveKit روی سرور پایتون کامل نیست.")

    # The room name is derived on the server and cannot be chosen freely by a client.
    expected_room = f"ryvex-{payload.conversationId}"
    if payload.roomName != expected_room or not re.fullmatch(r"[0-9a-fA-F-]{36}", payload.conversationId):
        raise HTTPException(status_code=400, detail="شناسه گفتگو یا اتاق تماس معتبر نیست.")

    headers = {
        "apikey": SUPABASE_PUBLISHABLE_KEY,
        "Authorization": f"Bearer {access_token}",
        "Accept": "application/json",
    }

    async with httpx.AsyncClient(timeout=15.0) as client:
        # Verify the Supabase session. Do not trust a user ID sent in the request body.
        user_response = await client.get(f"{SUPABASE_URL}/auth/v1/user", headers=headers)
        if user_response.status_code != 200:
            raise HTTPException(status_code=401, detail="نشست ورود معتبر نیست. دوباره وارد شو.")
        user_data = user_response.json()
        user_id = user_data.get("id")
        if not user_id:
            raise HTTPException(status_code=401, detail="اطلاعات حساب قابل تأیید نیست.")

        # Query through the user's own JWT so the database RLS policy checks membership.
        membership_response = await client.get(
            f"{SUPABASE_URL}/rest/v1/conversation_members",
            headers=headers,
            params={
                "select": "conversation_id",
                "conversation_id": f"eq.{payload.conversationId}",
                "user_id": f"eq.{user_id}",
                "limit": "1",
            },
        )
        if membership_response.status_code != 200:
            raise HTTPException(status_code=403, detail="عضویت در گفتگو قابل بررسی نیست.")
        membership = membership_response.json()
        if not membership:
            raise HTTPException(status_code=403, detail="به این گفتگو دسترسی نداری.")

    # LiveKit API credentials never leave this Python process.
    token = (
        livekit_api.AccessToken(LIVEKIT_API_KEY, LIVEKIT_API_SECRET)
        .with_identity(user_id)
        .with_name((payload.displayName or "کاربر رایوکس")[:80])
        .with_grants(
            livekit_api.VideoGrants(
                room_join=True,
                room=expected_room,
                can_publish=True,
                can_subscribe=True,
                can_publish_data=True,
            )
        )
        .to_jwt()
    )
    return {"token": token, "serverUrl": LIVEKIT_URL}
