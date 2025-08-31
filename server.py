# server.py
# ----------------------------
# Real-time chat server using FastAPI WebSockets
# Fixed handshake issue (accept immediately in ws_endpoint).
# ----------------------------

from typing import Dict, Set
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel
import json

app = FastAPI(title="Real-Time Chat (FastAPI WebSockets)")

# Serve static files (HTML/JS/CSS) from /public
app.mount("/static", StaticFiles(directory="public"), name="static")

# Root: deliver the chat client
@app.get("/")
async def root():
    return FileResponse("public/index.html")


class ChatEvent(BaseModel):
    type: str   # "join" | "chat" | "typing" | "stop_typing" | "system"
    room: str
    user: str
    text: str = ""


class RoomState:
    """Tracks who is connected in each room and lets us broadcast safely."""
    def __init__(self) -> None:
        self.connections: Dict[str, Set[WebSocket]] = {}
        self.users: Dict[str, Set[str]] = {}

    async def connect(self, room: str, user: str, ws: WebSocket):
        # We no longer accept here (done in ws_endpoint)
        self.connections.setdefault(room, set()).add(ws)
        self.users.setdefault(room, set()).add(user)
        # announce join
        await self.broadcast(
            room,
            {
                "type": "system",
                "room": room,
                "user": user,
                "text": f"{user} joined",
                "users": sorted(list(self.users[room])),
            },
        )

    async def disconnect(self, room: str, user: str, ws: WebSocket):
        try:
            if room in self.connections and ws in self.connections[room]:
                self.connections[room].remove(ws)
            if room in self.users and user in self.users[room]:
                self.users[room].remove(user)
        finally:
            await self.broadcast(
                room,
                {
                    "type": "system",
                    "room": room,
                    "user": user,
                    "text": f"{user} left",
                    "users": sorted(list(self.users.get(room, set()))),
                },
            )

    async def broadcast(self, room: str, payload: dict):
        """Send a JSON message to every client in the room."""
        dead = []
        for ws in list(self.connections.get(room, [])):
            try:
                await ws.send_text(json.dumps(payload))
            except Exception:
                dead.append(ws)
        for ws in dead:
            self.connections[room].discard(ws)


rooms = RoomState()


@app.websocket("/ws")
async def ws_endpoint(websocket: WebSocket):
    room = None
    user = None

    # ✅ Accept immediately to complete handshake
    await websocket.accept()

    try:
        # Wait for the first message to learn room/user
        raw = await websocket.receive_text()
        init = json.loads(raw)

        if not isinstance(init, dict) or init.get("type") != "join":
            await websocket.close(code=1002)
            return

        room = (init.get("room") or "lobby").strip()[:32] or "lobby"
        user = (init.get("user") or "guest").strip()[:24] or "guest"

        # Register user into the room
        await rooms.connect(room, user, websocket)

        # Notify the new user
        await websocket.send_text(
            json.dumps(
                {
                    "type": "system",
                    "room": room,
                    "user": user,
                    "text": f"Welcome {user}! You joined #{room}",
                    "users": sorted(list(rooms.users.get(room, set()))),
                }
            )
        )

        # Main loop
        while True:
            data = await websocket.receive_text()
            payload = json.loads(data)
            event = ChatEvent(**payload)

            if event.type == "chat":
                await rooms.broadcast(
                    event.room,
                    {
                        "type": "chat",
                        "room": event.room,
                        "user": event.user,
                        "text": event.text[:2000],
                    },
                )
            elif event.type in ("typing", "stop_typing"):
                await rooms.broadcast(
                    event.room,
                    {
                        "type": event.type,
                        "room": event.room,
                        "user": event.user,
                        "text": "",
                    },
                )

    except WebSocketDisconnect:
        pass
    except Exception:
        pass
    finally:
        if room and user:
            await rooms.disconnect(room, user, websocket)
