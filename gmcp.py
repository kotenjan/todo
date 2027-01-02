"""Calls Google's MCP servers for Calendar and Tasks directly, with the user's own OAuth login and without Claude.

The same file is in calendar-chat and todo. The login page is /google of the todo app.
"""
import base64
import hashlib
import json
import os
import secrets
import time
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import parse_qs, urlencode
from urllib.request import Request, urlopen

STORE = Path(__file__).with_name("login.json")  # secret: client_id, client_secret, refresh_token
SCOPES = ("https://www.googleapis.com/auth/tasks", "https://www.googleapis.com/auth/calendar.events.readonly")
SERVERS = {"tasks": "https://tasksmcp.googleapis.com/mcp/v1self", "calendar": "https://calendarmcp.googleapis.com/mcp/v1"}
access = {"token": None, "until": 0.0, "login": None}
pending = {}  # state: what finish() needs


class Refused(Exception):
    """Google understood the call and said no."""


def stored():
    try:
        return json.loads(STORE.read_text())
    except (OSError, ValueError):
        return {}


def save(login):
    part = STORE.with_suffix(".part")
    part.unlink(missing_ok=True)
    with open(os.open(part, os.O_WRONLY | os.O_CREAT, 0o600), "w") as f:
        json.dump(login, f)
    os.replace(part, STORE)


def connected():
    return bool(stored().get("refresh_token"))


def post(url, body, headers):
    """(HTTP status, parsed answer)"""
    try:
        with urlopen(Request(url, body, headers), timeout=30) as r:
            return r.status, json.loads(r.read())
    except HTTPError as e:
        try:
            return e.code, json.loads(e.read())
        except ValueError:
            return e.code, {}


def token():
    login = stored()
    if access["login"] == login.get("refresh_token") and time.time() < access["until"]:
        return access["token"]
    status, answer = post("https://oauth2.googleapis.com/token", urlencode({**login, "grant_type": "refresh_token"}).encode(), {})
    if answer.get("error") == "invalid_grant":  # expired or withdrawn: both apps go back to reading through Claude
        save({k: v for k, v in login.items() if k != "refresh_token"})
        raise RuntimeError("přihlášení ke Googlu vypršelo, obnov ho na stránce /google")
    if status != 200:
        raise RuntimeError(f"Google nevydal přístup ({answer.get('error', status)})")
    access.update(token=answer["access_token"], until=time.time() + answer["expires_in"] - 120, login=login["refresh_token"])
    return access["token"]


def call(server, tool, args, bearer=None):
    for _ in range(1 if bearer else 2):
        status, answer = post(SERVERS[server], json.dumps({"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": tool, "arguments": args}}).encode(),
                              {"Authorization": f"Bearer {bearer or token()}", "Content-Type": "application/json", "Accept": "application/json, text/event-stream"})
        if status != 401:
            break
        access["until"] = 0  # Google now and then drops a token before its time; nothing was done, so once more with a new one
    result = answer.get("result") or {}
    text = "".join(c.get("text", "") for c in result.get("content", []))
    if status in (200, 400, 404) and result.get("isError"):
        raise Refused(text[:300])
    if status != 200 or "result" not in answer:
        raise RuntimeError(f"Google odpověděl chybou {status}: {(text or json.dumps(answer))[:300]}")
    return json.loads(text or "{}")


def start(client_id, client_secret, redirect):
    """The address where the user approves the access. redirect is where Google sends the browser back."""
    state, verifier = secrets.token_urlsafe(24), secrets.token_urlsafe(48)
    pending.clear()
    pending[state] = {"client_id": client_id, "client_secret": client_secret, "code_verifier": verifier, "redirect_uri": redirect}
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()
    return "https://accounts.google.com/o/oauth2/v2/auth?" + urlencode({
        "client_id": client_id, "redirect_uri": redirect, "response_type": "code", "scope": " ".join(SCOPES), "state": state,
        "access_type": "offline", "prompt": "consent", "code_challenge": challenge, "code_challenge_method": "S256"})


def finish(query):
    """Handles the return from Google. Raises RuntimeError with a message for the user."""
    given = {k: v[0] for k, v in parse_qs(query).items()}
    asked = pending.pop(given.get("state"), None)
    if not asked:
        raise RuntimeError("Přihlášení nezačalo na téhle stránce nebo mezitím vypršelo. Zkus to znovu.")
    if "code" not in given:
        raise RuntimeError("Google přístup nepovolil: " + given.get("error", "neznámý důvod")[:100])
    status, answer = post("https://oauth2.googleapis.com/token", urlencode(
        {**asked, "code": given["code"], "grant_type": "authorization_code"}).encode(), {})
    if status != 200 or not answer.get("refresh_token"):
        raise RuntimeError("Google přihlášení nepřijal: " + str(answer.get("error_description") or answer.get("error") or status)[:200])
    if not set(SCOPES) <= set(answer.get("scope", "").split()):
        raise RuntimeError("Při povolování je potřeba zaškrtnout úkoly i kalendář. Zkus to znovu.")
    for server, tool in (("tasks", "list_task_lists"), ("calendar", "list_events")):
        try:
            call(server, tool, {"pageSize": 1}, answer["access_token"])
        except (Refused, RuntimeError) as e:
            raise RuntimeError(f"Přihlášení prošlo, ale {'Úkoly neodpovídají' if server == 'tasks' else 'Kalendář neodpovídá'}. Je v projektu zapnuté potřebné API? ({e})")
    save({"client_id": asked["client_id"], "client_secret": asked["client_secret"], "refresh_token": answer["refresh_token"]})
