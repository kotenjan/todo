import json
import tempfile
import time
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

import gmcp

gmcp.STORE = Path(tempfile.mkdtemp()) / "login.json"
answers, sent = [], []
gmcp.post = lambda url, body, headers: (sent.append((url, body, headers)), answers.pop(0))[1]
ok = lambda x: (200, {"result": {"content": [{"type": "text", "text": json.dumps(x)}]}})


def fails(kind, f, *args):
    try:
        f(*args)
    except kind as e:
        return str(e)
    raise AssertionError("did not fail")


state = lambda: parse_qs(urlsplit(gmcp.start("id", "tajne", "https://a.b/google/callback")).query)["state"][0]
granted = {"refresh_token": "r", "access_token": "a", "expires_in": 3600, "scope": " ".join(gmcp.SCOPES)}
assert not gmcp.connected()
fails(RuntimeError, gmcp.finish, "state=cizi&code=x")
s = state()
answers[:] = [(200, {**granted, "scope": gmcp.SCOPES[0]})]
assert "zaškrtnout" in fails(RuntimeError, gmcp.finish, f"state={s}&code=x")
fails(RuntimeError, gmcp.finish, f"state={s}&code=x")  # a state works once
s = state()
answers[:] = [(200, granted), ok({}), (403, {"result": {"content": [{"text": "API disabled"}], "isError": True}})]
assert "Kalendář" in fails(RuntimeError, gmcp.finish, f"state={s}&code=x") and not gmcp.connected()
s = state()
answers[:] = [(200, granted), ok({}), ok({})]
gmcp.finish(f"state={s}&code=x")
assert parse_qs(sent[-3][1].decode())["redirect_uri"] == ["https://a.b/google/callback"], "Google wants the same address again"
assert gmcp.connected() and gmcp.STORE.stat().st_mode & 0o777 == 0o600

answers[:] = [(200, {"access_token": "b", "expires_in": 3600}), ok({"n": 1}), ok({"n": 2})]
assert [gmcp.call("tasks", "t", {})["n"] for _ in "ab"] == [1, 2], "one token serves an hour"
assert sent[-1][2]["Authorization"] == "Bearer b"
answers[:] = [(200, {"result": {"content": [{"text": "not found"}], "isError": True}})]
fails(gmcp.Refused, gmcp.call, "tasks", "t", {})
new = (200, {"access_token": "c", "expires_in": 3600})
answers[:] = [(401, {}), new, ok({"n": 3})]
assert gmcp.call("tasks", "t", {}) == {"n": 3} and sent[-1][2]["Authorization"] == "Bearer c", "a dropped token is replaced at once"
answers[:] = [(401, {}), new, (401, {})]
assert "401" in fails(RuntimeError, gmcp.call, "tasks", "t", {}) and not answers, "but only once"
answers[:] = [new, (503, {})]
fails(RuntimeError, gmcp.call, "tasks", "t", {})  # an outage is not a refusal
gmcp.access["until"] = time.time() - 1
answers[:] = [(400, {"error": "invalid_grant"})]
assert "vypršelo" in fails(RuntimeError, gmcp.call, "tasks", "t", {})
assert not gmcp.connected() and gmcp.stored()["client_id"] == "id", "logging in again needs no new client"
print("ok")
