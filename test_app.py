import tempfile
import threading
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path

import app

app.STORE = Path(tempfile.mkdtemp()) / "tasks.json"  # never the real list
app.data, app.undo = app.copy.deepcopy(app.EMPTY), None


def titles(**match):
    return [t["title"] for t in app.data["tasks"] if all(t[k] == v for k, v in match.items())]


def refused(change):
    before = app.json.dumps(app.data)
    assert app.change_all([change]) == (0, 1), change
    assert app.json.dumps(app.data) == before, "a refused change must change nothing"


assert app.change_all([{"op": "add", "title": " mléko ", "group": "nákup"}, {"op": "add", "title": "balík", "group": "Práce", "due": "2027-01-28"},
                       {"op": "add", "title": "chleba", "group": "NÁKUP", "due": ""}]) == (3, 0)
assert list(app.data["groups"].items()) == [("Nákup", "#4fc3c7"), ("Práce", "#33b679")], "one group whatever the letter case, in its known colour"
assert titles(group="Nákup", due=None) == ["mléko", "chleba"]
milk = app.data["tasks"][0]["id"]

for bad in ({"op": "add", "title": "", "group": "Práce"}, {"op": "add", "title": "x"}, {"op": "add", "title": "x", "group": "Nová", "due": "zítra"},
            {"op": "done", "id": "nope"}, {"op": "explode", "id": milk}, {"op": "edit", "id": milk, "group": "Nová", "due": "32"},
            {"op": "delete_group", "group": "není"}, {}, "text", None):
    refused(bad)

app.change_all([{"op": "done", "id": milk}])
assert titles(done=None) == ["balík", "chleba"]
app.change_all([{"op": "undone", "id": milk}, {"op": "edit", "id": milk, "title": "mléko 2x", "due": "2027-01-24", "group": "Domácnost"}])
assert titles(due="2027-01-24", group="Domácnost", done=None) == ["mléko 2x"]
app.change_all([{"op": "rename_group", "group": "domácnost", "to": "nákup"}])
assert list(app.data["groups"]) == ["Nákup", "Práce"] and len(titles(group="Nákup")) == 2, "renaming to an existing group merges them"
app.change_all([{"op": "delete_group", "group": "Nákup"}])
assert titles() == ["balík"]
with app.lock:
    app.save(app.undo, None)
assert len(titles()) == 3, "undo brings back a deleted group"
assert app.json.loads(app.STORE.read_text()) == app.data, "the file holds what the server shows"

server = ThreadingHTTPServer(("127.0.0.1", 0), app.Handler)
threading.Thread(target=server.serve_forever, daemon=True).start()


def post(path, **sent):
    with urllib.request.urlopen(urllib.request.Request(f"http://127.0.0.1:{server.server_port}{path}", app.json.dumps(sent).encode(), {"Content-Type": "application/json"})) as r:
        return app.json.load(r)


first, second = (post("/change", changes=[{"op": "add", "title": t, "group": "Práce"}])["undo"] for t in ("dříve", "později"))
assert not post("/undo", undo=first)["ok"] and not post("/undo")["ok"] and "později" in titles(), "an older „Vrátit“ must not take back a later change"
assert post("/undo", undo=second)["ok"] and "později" not in titles() and "dříve" in titles()

app.run_claude = lambda prompt: ("Hotovo.", [{"op": "add", "title": "a", "group": "Projekt"}, {"op": "done", "id": "nope"}])
out = app.ask("přidej a")
assert (out["ok"], out["made"]) == (True, 1) and "Nepovedlo" in out["reply"] and app.data["groups"]["Projekt"] == app.SPARE[0]
app.run_claude = lambda prompt: None
assert not app.ask("x")["ok"]


def expired(*_):
    raise app.claude_why.Unavailable("Vypršelo přihlášení.")


app.run_claude = expired
assert app.ask("x") == {"ok": False, "reply": "Vypršelo přihlášení. Nic se nezměnilo.", "made": 0}
assert (app.HERE / "widget.js").read_text(encoding="utf-8").strip() in (app.HERE / "README.md").read_text(encoding="utf-8"), "the README shows the widget as it is"
print("ok")
