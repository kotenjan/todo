import json

from claude_why import Unavailable, check, why

say = lambda text, status=None, error=True: ["not json", json.dumps({"type": "system"}), json.dumps({"type": "result", "is_error": error, "subtype": "success", "api_error_status": status, "result": text})]
# Messages of the CLI 2.1.358 and what the user gets to read.
for text, status, start in (
        ("Claude Code can't use your Claude subscription, usually because your plan has ended or a payment is past due · Pay or renew at https://claude.ai/settings/billing (if you just paid, try again shortly)", None, "Claude nejde použít"),
        ("Not logged in · Please run /login", None, "Vypršelo"),
        ("Failed to authenticate. API Error: 401 OAuth access token is invalid.", 401, "Vypršelo"),
        ("API Error: Connection refused — a firewall or proxy may be blocking it (ECONNREFUSED)", None, "Appka se teď nedostane"),
        ("You've hit your limit · resets 9pm", 429, "Limit"),
        ("API Error: 529 Overloaded", 529, "Claude má teď výpadek"),
        ("něco nového", None, "Claude hlásí chybu. (něco nového)")):
    assert why(say(text, status)).startswith(start), (text, why(say(text, status)))
assert "resets 9pm" in why(say("You've hit your limit · resets 9pm", 429))
assert why(say("Limit na jídlo je 401 Kč, /login", error=False)) is None and why([]) is None and why(["[]", "1"]) is None
try:
    check(say("Not logged in · Please run /login"))
    raise AssertionError
except Unavailable:
    pass
print("claude_why ok")
