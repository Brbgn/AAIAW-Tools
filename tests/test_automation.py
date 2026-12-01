"""Unit tests for the conservative dependency merge policy."""
import unittest
from scripts.performance_budgets import budget_results
from scripts.dependency_merge import REQUIRED, safe_versions, safe_files, safe_commits, safe_checks


class DependencyPolicyTests(unittest.TestCase):
    def manifest(self, a="1.2.3", b="4.5.6"):
        return {"name": "sample", "devDependencies": {"a": a, "b": b}}

    def test_versions(self):
        old = self.manifest()
        for candidate in (self.manifest("1.2.4"), self.manifest("1.3.0", "4.6.0")):
            self.assertTrue(safe_versions(old, candidate))
        for candidate in (
            self.manifest("2.0.0"), self.manifest("1.2.2"),
            self.manifest("^1.3.0"), self.manifest("1.3.0-beta.1"),
            self.manifest("1.3.0", "5.0.0"), old,
            {**self.manifest("1.3.0"), "scripts": {"test": "changed"}},
            {"name": "sample", "devDependencies": {"a": "1.3.0"}},
        ):
            self.assertFalse(safe_versions(old, candidate))
        self.assertFalse(safe_versions(self.manifest("0.1.0"), self.manifest("0.1.1")))

    def test_files(self):
        files = [{"filename": name, "status": "modified"} for name in ("package.json", "package-lock.json")]
        self.assertTrue(safe_files(files))
        self.assertFalse(safe_files(files + [{"filename": "other", "status": "modified"}]))
        self.assertFalse(safe_files(files[:1]))

    def test_commits(self):
        signed = {"author": {"login": "dependabot[bot]"}, "commit": {"verification": {"verified": True}}}
        self.assertTrue(safe_commits([signed]))
        self.assertFalse(safe_commits([]))
        self.assertFalse(safe_commits([signed, {"author": {"login": "someone"}}]))
        self.assertFalse(safe_commits([{"author": signed["author"], "commit": {"verification": {"verified": False}}}]))

    def test_checks(self):
        checks = [{"id": i, "app": {"id": 15368}, "name": name,
                   "status": "completed", "conclusion": "success"}
                  for i, name in enumerate(sorted(REQUIRED))]
        self.assertTrue(safe_checks(checks))
        self.assertFalse(safe_checks(checks[:-1]))
        self.assertFalse(safe_checks([{**c, "app": {"id": 1}} for c in checks]))
        self.assertFalse(safe_checks(checks + [{**checks[0], "id": 99, "conclusion": "failure"}]))
        self.assertFalse(safe_checks(checks + [{**checks[0], "id": 99, "status": "in_progress", "conclusion": None}]))

 
class PerformanceBudgetTests(unittest.TestCase):
    def test_limit_boundary_and_regression(self):
        self.assertTrue(budget_results({"size": 100}, {"size": 100})[0]["passed"])
        self.assertFalse(budget_results({"size": 101}, {"size": 100})[0]["passed"])

    def test_missing_extra_and_invalid_values(self):
        for observed, limits in (
            ({}, {"a": 100}), ({"a": 10, "b": 10}, {"a": 100}),
            ({"a": float("nan")}, {"a": 100}),
            ({"a": -1}, {"a": 100}),
            ({"a": 1}, {"a": 0}),
            ({"a": True}, {"a": 100}),
        ):
            with self.assertRaises(ValueError):
                budget_results(observed, limits)
 

if __name__ == "__main__":
    unittest.main()
