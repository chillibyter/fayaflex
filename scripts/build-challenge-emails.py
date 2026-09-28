"""Build self-contained previews and MIME drafts. Never sends or schedules mail."""
import base64
import argparse
from email.message import EmailMessage
from email.policy import SMTP
from html import escape, unescape
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]
ICON = ROOT / "client/public/fayaflex-logo.png"


def personalize(source: str, username: str) -> str:
    """Use the recipient's users.username value, never an email-derived name."""
    if not isinstance(username, str) or not username.strip():
        raise ValueError("A FayaFlex username is required to build a recipient draft.")
    if any(ord(char) < 32 or ord(char) == 127 for char in username):
        raise ValueError("Username cannot contain control characters.")
    if "{{username}}" not in source:
        raise ValueError("Email template is missing its username placeholder.")
    return source.replace("{{username}}", escape(username.strip(), quote=True))


def build(stem: str, subject: str, username: str, *, example: bool = False, output_dir: Path | None = None) -> None:
    source = (ROOT / "exports" / f"{stem}.html").read_text()
    source = personalize(source, username)
    output_dir = output_dir or ROOT / "exports"
    output_dir.mkdir(parents=True, exist_ok=True)
    if example:
        source = source.replace(
            '<table role="presentation" width="100%"',
            '<p style="margin:0;padding:12px;text-align:center;font:12px Arial;color:#526159">SAMPLE PREVIEW — FayaRunner is an example username, not a recipient.</p><table role="presentation" width="100%"',
            1,
        )
    icon = ICON.read_bytes()
    preview = source.replace("cid:fayaflex-logo", "data:image/png;base64," + base64.b64encode(icon).decode())
    (output_dir / f"{stem}-preview.html").write_text(preview)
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
    (output_dir / f"{stem}.eml").write_bytes(draft.as_bytes())
    print(f"Built {stem}: self-contained HTML preview and unsent MIME draft")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--username", help="Recipient's exact FayaFlex users.username value (not their email or first name)")
    mode.add_argument("--preview", action="store_true", help="Build clearly labelled examples using the fictional username FayaRunner")
    parser.add_argument("--output-dir", type=Path, help="Separate directory for this recipient's drafts")
    args = parser.parse_args()
    username = "FayaRunner" if args.preview else args.username
    build("fayaflex-october-email", "Team up or go solo — join the FayaFlex October Challenge", username, example=args.preview, output_dir=args.output_dir)
    build("fayaflex-october-5-reminder", "Bring your team or join solo — registration closes tomorrow", username, example=args.preview, output_dir=args.output_dir)