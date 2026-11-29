import re
import unittest
from pathlib import Path

MIGRATIONS = Path(__file__).resolve().parents[1] / "supabase" / "migrations"
FUNCTION_BLOCK = re.compile(
    r"create\\s+(?:or\\s+replace\\s+)?function\\b.*?\\$\\$;",
    re.IGNORECASE | re.DOTALL,
)


class SecurityDefinerSearchPathTests(unittest.TestCase):
    def test_every_security_definer_migration_function_pins_an_empty_search_path(self):
        checked = []
        for path in sorted(MIGRATIONS.glob("*.sql")):
            sql = path.read_text(encoding="utf-8")
            for block in FUNCTION_BLOCK.findall(sql):
                if re.search(r"\\bsecurity\\s+definer\\b", block, re.IGNORECASE):
                    checked.append(f"{path.name}: {block.splitlines()[0].strip()}")
                    self.assertRegex(
                        block,
                        re.compile(r"\\bset\\s+search_path\\s*=\\s*''", re.IGNORECASE),
                        f"{path.name} contains SECURITY DEFINER without an empty search_path",
                    )
        self.assertGreaterEqual(len(checked), 2, "Expected the outage-alert and AI-quota SECURITY DEFINER functions to be audited")


if __name__ == "__main__":
    unittest.main()
