"""Run with python scripts/test-challenge-emails.py. Does not send email."""
import importlib.util
from pathlib import Path
from tempfile import TemporaryDirectory
from email import policy
from email.parser import BytesParser
import unittest

spec = importlib.util.spec_from_file_location("emails", Path(__file__).with_name("build-challenge-emails.py"))
emails = importlib.util.module_from_spec(spec)
spec.loader.exec_module(emails)


class PersonalizationTests(unittest.TestCase):
    def test_escapes_username(self):
        self.assertEqual(
            emails.personalize("<p>Hi {{username}},</p>", 'Runner<&"'),
            "<p>Hi Runner&lt;&amp;&quot;,</p>",
        )

    def test_requires_real_value(self):
        for value in [None, "", "  ", "Runner\nInjected"]:
            with self.assertRaises(ValueError):
                emails.personalize("Hi {{username}},", value)

    def test_both_drafts_html_text_and_icon(self):
        with TemporaryDirectory() as directory:
            for stem in ["fayaflex-october-email", "fayaflex-october-5-reminder"]:
                emails.build(stem, "Test subject", "Zoë<&", output_dir=Path(directory))
                preview = (Path(directory) / f"{stem}-preview.html").read_text()
                self.assertIn("Hi Zoë&lt;&amp;,", preview)
                self.assertNotIn("{{username}}", preview)
                self.assertNotIn("FayaRunner", preview)
                for phrase in ["20 active members during the 14 days", "audited for accuracy",
                               "encouraged but not required", "registered challenge entrant",
                               "above zero calories", "after owner audit approval",
                               "no daily participation requirement or per-team minimum", "Individual only",
                               "Team members also compete individually", "6 October"]:
                    self.assertIn(phrase, preview)
                self.assertNotIn("still to be confirmed", preview)
                self.assertNotIn("No team needed", preview)
                message = BytesParser(policy=policy.default).parsebytes((Path(directory) / f"{stem}.eml").read_bytes())
                self.assertIn("Hi Zoë<&,", message.get_body(preferencelist=("plain",)).get_content())
                self.assertIn("Hi Zoë&lt;&amp;,", message.get_body(preferencelist=("html",)).get_content())
                self.assertEqual(message["X-Unsent"], "1")
                self.assertIsNone(message["To"])
                self.assertTrue(any(part["Content-ID"] == "<fayaflex-logo>" for part in message.walk()))


if __name__ == "__main__":
    unittest.main()