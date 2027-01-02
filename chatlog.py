"""The chat of one app, kept in chat.json next to it. chat.js shows it. Used by calendar-chat, todo, finance and recipes."""
import json
import os
import secrets
import threading
from datetime import datetime, timedelta
from pathlib import Path

JS = Path(__file__).resolve().parent / "chat.js"
KEPT = 200
CONTEXT = ("day", "group", "recipe")  # what the page had open, sent again with "Zkusit znovu"


class Chat:
    def __init__(self, path):
        self.path, self.lock = Path(path), threading.RLock()
        self.turn = threading.Condition(self.lock)
        try:
            self.messages = json.loads(self.path.read_text())
        except (OSError, ValueError):
            self.messages = []
        for m in self.messages:
            if m["state"] == "wait":
                m |= {"state": "failed", "reply": "Appka se mezitím restartovala. Než to zkusíš znovu, zkontroluj, jestli se změna neprovedla."}

    def save(self):
        del self.messages[:-KEPT]
        draft = self.path.with_suffix(".tmp")
        with open(os.open(draft, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w") as f:
            json.dump(self.messages, f, ensure_ascii=False)
        draft.replace(self.path)

    def answer(self, sent, work, keep=()):
        """Remembers the message at once and its answer when work() is done, so nothing is lost when the phone closes the page.
        A message is known by the id from the page: one that runs or is done never runs again, a failed one does.
        Messages sent while Claude works are answered one after another, because the next may build on the previous."""
        mine = {"id": str(sent.get("id") or secrets.token_hex(8))[:40], "at": datetime.now().astimezone().isoformat(timespec="seconds"), "text": sent["message"].strip(),
                "photos": len(sent.get("images", [])), "context": {k: sent[k] for k in CONTEXT if sent.get(k)}, "state": "wait", "reply": ""}
        with self.lock:
            old = next((m for m in self.messages if m["id"] == mine["id"]), None)
            if old and old["state"] != "failed":
                return {"ok": old["state"] == "done", "reply": old["reply"], "made": 0}
            if old:
                self.messages.remove(old)
            self.messages.append(mine)
        out = {"ok": False, "reply": "Něco se pokazilo. Než to zkusíš znovu, zkontroluj, jestli se změna neprovedla."}
        try:
            with self.lock:
                self.save()
                self.turn.wait_for(lambda: next(m for m in self.messages if m["state"] == "wait") is mine)
            out = work()
        finally:
            with self.lock:
                mine |= {"state": "done" if out["ok"] else "failed", "reply": out["reply"], **{k: out[k] for k in keep if out.get(k)}}
                self.turn.notify_all()
                self.save()
        return out

    def recent(self, count=6):
        """The last messages for Claude's prompt."""
        with self.lock:
            done = [m for m in self.messages if m["state"] == "done"][-count:]
        return [{"at": m["at"], "user": (f"[photos: {m['photos']}] " if m["photos"] else "") + m["text"][:2000], "you": m["reply"][:2000]} for m in done]

    def session(self, hours=2):
        """The Claude session to go on with, unless the last talk is long over."""
        with self.lock:
            last = next((m for m in reversed(self.messages) if m.get("session")), None)
        return last["session"] if last and datetime.now().astimezone() - datetime.fromisoformat(last["at"]).astimezone() < timedelta(hours=hours) else None

    def view(self):
        with self.lock:
            return {"version": self.version(), "messages": [{k: v for k, v in m.items() if k != "session"} for m in self.messages]}

    def version(self):
        """Of the page, so that an open window notices a newer one."""
        return max((f.stat().st_mtime_ns // 1_000_000 for f in (JS, self.path.with_name("index.html")) if f.exists()), default=0)

    def forget(self, sent):
        """Deletes the message with the given id, or everything that is not being answered."""
        with self.lock:
            self.messages = [m for m in self.messages if m["state"] == "wait" or sent.get("id") not in (None, m["id"])]
            self.save()
            return self.view()
