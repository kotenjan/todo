import json
import tempfile
import threading
import time
from datetime import datetime, timedelta
from pathlib import Path

from chatlog import KEPT, Chat

path = Path(tempfile.mkdtemp()) / "chat.json"
chat, runs = Chat(path), []


def work(ok=True, **more):
    def run():
        assert chat.view()["messages"][-1]["state"] == "wait" and json.loads(path.read_text())[-1]["state"] == "wait", "saved before Claude is asked"
        runs.append(1)
        return {"ok": ok, "reply": "Hotovo." if ok else "Nejde to.", "made": 1, **more}
    return run


sent = {"id": "a", "message": " kup mléko ", "group": "Domácnost", "images": []}
assert chat.answer(sent, work())["made"] == 1
assert chat.answer(sent, work()) == {"ok": True, "reply": "Hotovo.", "made": 0} and len(runs) == 1, "sent twice, done once"
assert not chat.answer({"id": "b", "message": "x", "images": ["1", "2"]}, work(ok=False))["ok"]
assert [(m["id"], m["state"], m["photos"]) for m in chat.view()["messages"]] == [("a", "done", 0), ("b", "failed", 2)]
assert chat.view()["messages"][0]["context"] == {"group": "Domácnost"} and chat.view()["messages"][0]["text"] == "kup mléko"
assert [m["user"] for m in chat.recent()] == ["kup mléko"], "what failed never happened"
assert chat.answer({"id": "b", "message": "x"}, work())["ok"] and len(runs) == 3 and len(chat.messages) == 2, "a failed one can be tried again"


def broken():
    raise ValueError


try:
    chat.answer({"message": "bez id"}, broken)
    raise AssertionError
except ValueError:
    assert chat.messages[-1]["state"] == "failed" and chat.messages[-1]["reply"]
assert path.stat().st_mode & 0o777 == 0o600
assert Chat(path).messages == chat.messages, "a restart keeps it"
chat.messages[-1]["state"] = "wait"
chat.save()
assert Chat(path).messages[-1]["state"] == "failed", "nobody answers it any more after a restart"
assert [m["state"] for m in chat.forget({})["messages"]] == ["wait"]

chat = Chat(path.with_name("other.json"))
assert chat.session() is None
chat.answer({"id": "s", "message": "x"}, work(session="s1", events=[]), keep=("events", "session"))
chat.answer({"id": "t", "message": "x"}, work(ok=False, session=None), keep=("events", "session"))
assert chat.session() == "s1" and "session" not in chat.view()["messages"][0]
chat.messages[0]["at"] = (datetime.now() - timedelta(hours=3)).isoformat()
assert chat.session() is None
assert [m["id"] for m in chat.forget({"id": "t"})["messages"]] == ["s"]
for n in range(KEPT + 5):
    chat.answer({"message": str(n)}, lambda: {"ok": True, "reply": ""})
assert len(chat.messages) == KEPT and chat.messages[-1]["text"] == str(KEPT + 4)

# sent one after another while Claude works: answered in this order, each knows the previous ones, a crash blocks nobody
chat, order = Chat(path.with_name("turns.json")), []


def slow(name, fail=False):
    def run():
        order.append((name, [m["user"] for m in chat.recent()]))
        time.sleep(0.05)
        if fail:
            raise ValueError
        return {"ok": True, "reply": "."}
    return run


def send(name, fail):
    try:
        chat.answer({"id": name, "message": name}, slow(name, fail))
    except ValueError:
        pass


threads = [threading.Thread(target=send, args=(n, n == "2")) for n in "1234"]
for t in threads:
    t.start()
    time.sleep(0.01)
assert [m["state"] for m in chat.forget({})["messages"]] == ["wait"] * 4, "clearing the history does not lose what waits"
assert chat.answer({"id": "1", "message": "1"}, slow("again")) == {"ok": False, "reply": "", "made": 0}, "the page asks again about one that runs"
for t in threads:
    t.join(5)
assert order == [("1", []), ("2", ["1"]), ("3", ["1"]), ("4", ["1", "3"])], order
assert [m["state"] for m in chat.messages] == ["done", "failed", "done", "done"]
before = chat.view()["version"]
chat.path.with_name("index.html").write_text("new")
assert chat.view()["version"] != before, "an open window learns of a new page"
print("chatlog ok")
