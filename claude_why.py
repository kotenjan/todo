"""Why headless Claude gave no answer, in Czech. Used by calendar-chat, todo, finance and recipes."""
import json
import re


class Unavailable(RuntimeError):
    """Claude could not run at all; the text is for the user."""


# The first match wins: a 401 about a token may also mention a limit.
REASONS = (
    (r"claude subscription|credit balance|billing", "Claude nejde použít: skončilo předplatné nebo neprošla platba. Zkontroluj https://claude.ai/settings/billing, po zaplacení to za chvíli zkus znovu."),
    (r"/login|\b401\b|authenticat|oauth", "Vypršelo přihlášení Clauda. Tam, kde appka běží, spusť v terminálu „claude auth login“."),
    (r"\b429\b|limit", "Limit Clauda je teď vyčerpaný."),
    (r"\b5\d\d\b|overloaded", "Claude má teď výpadek, zkus to za chvíli."),
    (r"connect|network|econn|enotfound|eai_again|timed? ?out", "Appka se teď nedostane ke Claudovi, asi vypadl internet."),
)


def why(lines):
    """lines: what claude printed with --output-format json or stream-json. None when it does not report an error."""
    for line in reversed(lines):
        try:
            m = json.loads(line)
        except ValueError:
            continue
        if not isinstance(m, dict) or m.get("type") != "result":
            continue
        if not m.get("is_error"):
            return None
        said = " ".join(str(m.get("result") or m.get("subtype") or "").split())[:200]
        found = next((czech for pattern, czech in REASONS if re.search(pattern, f"{m.get('api_error_status')} {said}", re.I)), "Claude hlásí chybu.")
        return found if found.startswith(("Claude nejde", "Vypršelo")) else f"{found} ({said})"  # the rest says when a limit resets
    return None


def check(lines):
    if reason := why(lines):
        raise Unavailable(reason)
