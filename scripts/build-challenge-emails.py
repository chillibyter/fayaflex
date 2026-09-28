"""Build self-contained previews and MIME drafts. Never sends or schedules mail."""
import base64
from email.message import EmailMessage
from email.policy import SMTP
from html import unescape
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]
ICON = ROOT / "client/public/fayaflex-logo.png"


def build(stem: str, subject: str) -> None:
    source = (ROOT / "exports" / f"{stem}.html").read_text()
    icon = ICON.read_bytes()
    preview = source.replace("cid:fayaflex-logo", "data:image/png;base64," + base64.b64encode(icon).decode())
    (ROOT / "exports" / f"{stem}-preview.html").write_text(preview)
    # Email clients often block data URLs. Attach the real PNG with a matching
    # Content-ID in a multipart/related MIME draft instead.
    draft = EmailMessage(policy=SMTP)
    draft["Subject"] = subject
    draft["X-Unsent"] = "1"
    text = re.sub(r"<(?:br|/p|/h[1-6]|/td)[^>]*>", "\n", source)
    text = unescape(re.sub(r"<[^>]+>", "", text))
    draft.set_content(text)
    draft.add_alternative(source, subtype="html")
    draft.get_payload()[1].add_related(
        icon, maintype="image", subtype="png",
        cid="<fayaflex-logo>", filename="fayaflex-icon.png", disposition="inline",
    )
    (ROOT / "exports" / f"{stem}.eml").write_bytes(draft.as_bytes())
    print(f"Built {stem}: self-contained HTML preview and unsent MIME draft")


if __name__ == "__main__":
    build("fayaflex-october-email", "Join the October 14-Day Challenge — enter by 6 October")
    build("fayaflex-october-5-reminder", "Last chance to join: registration closes tomorrow — FayaFlex")