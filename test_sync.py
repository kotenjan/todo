"""Runs the sync against a small imitation of Google Tasks."""
import copy
import itertools
import tempfile
from pathlib import Path

import app
import sync

app.STORE = Path(tempfile.mkdtemp()) / "tasks.json"  # never the real list
app.data = copy.deepcopy(app.EMPTY)
sync.SETTLE = 0
G = {"lists": {"~default": "Moje úkoly", "L1": "Nákup"}, "tasks": {}}
log, fail, numbers = [], set(), itertools.count()


def new(title, where, **more):
    i = f"T{next(numbers)}"
    G["tasks"][i] = {"id": i, "title": title, "taskListId": where, "completed": False, **more}
    return i


def read(complete=True):
    return {"lists": [{"id": i, "title": t} for i, t in G["lists"].items()], "tasks": copy.deepcopy([t for t in G["tasks"].values() if not t["completed"]]), "complete": complete}


def send(calls):
    for c in copy.deepcopy(calls):
        tool, a = c["tool"], c["args"]
        log.append(tool)
        t = G["tasks"].get(a.get("taskId"))
        if tool in fail or ("taskId" in a and not t):
            yield c, None
            continue
        answer = {}
        if tool == "create_task_list":
            answer = {"id": f"L{len(G['lists']) + 1}"}
            G["lists"][answer["id"]] = a["title"]
        elif tool == "update_task_list":
            G["lists"][a["taskListId"]] = a["title"]
        elif tool == "create_task":
            answer = {"id": new(a["title"], a["taskListId"], **({"scheduledDate": a["scheduledDate"]} if "scheduledDate" in a else {}))}
        elif tool == "move_task":
            t["taskListId"] = a["destinationTaskListId"]
        elif tool == "update_task":
            t.update({k: v for k, v in a.items() if k in ("title", "scheduledDate", "deadlineDate")})
        else:
            t["completed"] = tool == "complete_task"
        yield c, answer


sync.read, sync.send = read, send


def run(*expected):
    log.clear()
    app.sync_google()
    assert sorted(log) == sorted(expected), log
    log.clear()
    app.sync_google()
    assert not log or fail, ("a second sync has nothing to do", log)
    here = {(t["title"], t["group"].casefold(), t["due"]) for t in app.data["tasks"] if not t["done"]}
    there = {(t["title"], G["lists"][t["taskListId"]].casefold(), t.get("scheduledDate") or t.get("deadlineDate") or None) for t in G["tasks"].values() if not t["completed"]}
    assert fail or here == there, (here, there)


def do(op, target=None, /, **more):
    change = {"op": op, **more}
    if target:
        change["id"] = next(t["id"] for t in app.data["tasks"] if t["title"] == target)
    assert app.change_all([change]) == (1, 0)


def undo():
    state = copy.deepcopy(app.undo)
    sync.carry(app.data, state)
    app.save(state, app.data)


asked = []
app.run_claude = lambda prompt: (asked.append(app.json.loads(prompt)), ("", [{"op": "edit", "id": t["id"], "group": "Hry"} for t in asked[-1]["tasks"] if t["title"] != "nečitelné"]))[1]
game, milk = new("deskovka", "~default"), new("mléko", "L1")
app.change_all([{"op": "add", "title": "mléko", "group": "nákup"}, {"op": "add", "title": "koncert", "group": "Kultura", "due": "2027-01-30"}])
run("create_task_list", "create_task_list", "create_task", "move_task")  # milk exists on both sides and is only linked
assert len(app.data["tasks"]) == 3 and "Moje úkoly" not in app.data["groups"] and G["lists"][G["tasks"][game]["taskListId"]] == "Hry"
assert [[t["title"] for t in a["tasks"]] for a in asked] == [["deskovka"]], "asked once, only about the inbox"

do("edit", "koncert", title="koncert v sobotu", due="")
run("update_task")
do("edit", "koncert v sobotu", group="Přátelé")
run("create_task_list", "move_task")
do("rename_group", group="Přátelé", to="Parta")
run("update_task_list")
do("done", "mléko")
run("complete_task")
undo()
run("uncomplete_task")

G["tasks"][milk].update(title="mléko 2x", scheduledDate="2027-01-24")
G["tasks"][game]["taskListId"] = "L1"
G["lists"]["L1"] = "Obchod"
bread = new("chleba", "L1", deadlineDate="2027-01-25")
run()
assert "Obchod" in app.data["groups"] and app.undo is None, "a change from Google ends undo"
do("edit", "chleba", due="2027-01-26")
run("update_task")
assert G["tasks"][bread]["deadlineDate"] == "2027-01-26"

G["tasks"][milk]["completed"] = True
run()
assert next(t for t in app.data["tasks"] if t["title"] == "mléko 2x")["done"]
G["tasks"][milk]["completed"] = False
run()
G["tasks"][milk]["taskListId"] = "~default"
run("move_task")  # nothing stays in the inbox
odd = new("nečitelné", "~default")
run("create_task_list", "move_task")
assert G["lists"][G["tasks"][odd]["taskListId"]] == "Ostatní", "without an answer from Claude it does not get lost"
do("delete", "nečitelné")
run("complete_task")
G["tasks"][milk]["title"] = "tam"
do("edit", "mléko 2x", title="tady")
run("update_task")  # changed on both sides: the app wins

do("delete", "chleba")
run("complete_task")
assert G["tasks"][bread]["completed"] and len(app.data["tasks"]) == 3
undo()
run("uncomplete_task")
do("delete", "chleba")
run("complete_task")
G["tasks"][bread]["completed"] = False  # reopened in Google
run()

do("add", title="nový", group="Parta")
run("create_task")
undo()  # undoing an add that Google already has
run("complete_task")
do("delete_group", group="Parta")
run("complete_task")
assert "Parta" not in app.data["groups"]

fail.add("create_task")
do("add", title="později", group="Obchod")
run("create_task")
fail.clear()
run("create_task")

before = len([t for t in app.data["tasks"] if not t["done"]])
sync.read = lambda: {**read(False), "tasks": []}
app.sync_google()
assert before == len([t for t in app.data["tasks"] if not t["done"]]), "an incomplete list must not finish tasks"
sync.read = read

del G["tasks"][bread]
run()
do("undone", "chleba")
fail.add("x")
run("uncomplete_task")
fail.clear()
run()
assert any(t["title"] == "chleba" and not t["completed"] for t in G["tasks"].values()), "created again after it was deleted there"

assert sync.clean("a" * 299 + " b") == "a" * 299, "Google cuts the space off, so the title would be sent again and again"
do("add", title="jednou", group="Obchod")
run("create_task")
do("done", "jednou")
run("complete_task")
do("delete", "jednou")
run()
assert not any(g["title"] == "jednou" for g in app.data["gone"].values()), "finished ones would push out those that still have to be finished there"

G["lists"]["Lx"] = "hračky"  # in the app the same group is called Hračky
do("add", title="lego", group="Hračky")
do("add", title="kolo", group="Sport")
run("create_task", "create_task_list", "create_task")
G["lists"]["Lx"] = "Děti"
run()
assert "Děti" in app.data["groups"] and "Hračky" not in app.data["groups"], "renamed there, although the letter case differed"
do("rename_group", group="Děti", to="Sport")
run("move_task")  # merged: the list stays as it is, only its task moves
sport, bike = next(i for i, t in G["lists"].items() if t == "Sport"), next(t for t in G["tasks"].values() if t["title"] == "kolo")
bike["taskListId"] = "L1"
next(t for t in G["tasks"].values() if t["title"] == "lego")["completed"] = True
del G["lists"][sport]
run()
assert next(t for t in app.data["tasks"] if t["title"] == "kolo")["group"] == "Obchod", "moved there just before its old list was deleted"

init = app.json.dumps({"type": "system", "subtype": "init", "tools": [sync.MCP + "list_task_lists"]})
use = app.json.dumps({"type": "assistant", "message": {"content": [{"type": "tool_use", "id": "a", "name": sync.MCP + "create_task", "input": {"title": "x"}}]}})
result = lambda **r: app.json.dumps({"type": "user", "message": {"content": [{"type": "tool_result", "tool_use_id": "a", **r}]}})
assert sync.parse([init, use, result(content='{"id": "1"}')]) == [("create_task", {"title": "x"}, {"id": "1"})]
assert sync.parse([init, use, result(content="no", is_error=True)])[0][2] is None
try:
    sync.parse([])
    raise SystemExit("a missing connector must be reported")
except RuntimeError:
    print("ok")
