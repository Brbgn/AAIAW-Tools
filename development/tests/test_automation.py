"""Tests for repository automation, safe dependency updates and workflow policy."""
import io
import json
import os
import posixpath
import re
import subprocess
import tempfile
import unittest
from html import escape
from html.parser import HTMLParser
from urllib.parse import urlsplit
import zipfile
from pathlib import Path

from development.release.package import (
    add_files, add_member, allowlisted_members, collection_members, episode_files, expected_assets,
    standalone_zip_members, tracked_files,
)
from development.scripts.appearance import MASTHEAD
from development.scripts.performance_budgets import budget_results
from development.scripts.generate_catalog import load, offline_pages, outputs, SITE, RELEASE
from development.scripts.validation_scope import docs_only, choose_scope, published_release, validated_base
from development.scripts.dependency_merge import REQUIRED, safe_versions, safe_files, safe_commits, safe_checks


class CommunityLinkTests(unittest.TestCase):
    def test_relative_and_malformed_community_links_are_rejected(self):
        from development.tests.check_repository import community_link_error
        for link in ("../AGENTS.md", "SECURITY.md", "/docs/DESIGN_SYSTEM.md",
                     "//github.com/Brbgn/AAIAW-Tools/blob/main/AGENTS.md",
                     "https://github.com/Brbgn/AAIAW-Tools/tree/AGENTS.md",
                     "https://github.com/Brbgn/AAIAW-Tools/blob/main"):
            with self.subTest(link=link):
                self.assertIsNotNone(community_link_error(link))

    def test_absolute_community_links_are_allowed(self):
        from development.tests.check_repository import community_link_error
        for link in ("https://github.com/Brbgn/AAIAW-Tools/blob/main/AGENTS.md",
                     "https://github.com/Brbgn/AAIAW-Tools/blob/main/.github/SECURITY.md#reporting-vulnerabilities",
                     "https://github.com/Brbgn/AAIAW-Tools/tree/main/docs",
                     "https://github.com/Brbgn/AAIAW-Tools/issues/new/choose",
                     "https://github.com/Brbgn/AAIAW-Tools/releases/latest"):
            with self.subTest(link=link):
                self.assertIsNone(community_link_error(link))


class ReleasePackagingTests(unittest.TestCase):
    def test_kit_uses_only_allowed_tracked_episode_inputs(self):
        with tempfile.TemporaryDirectory() as work:
            root = Path(work).resolve()
            episode = "04-Sample-Kit"
            (root / episode).mkdir()
            (root / episode / "index.html").write_text("fictional kit", encoding="utf-8")
            (root / episode / "README.md").write_text("fictional guide", encoding="utf-8")
            (root / episode / "CHANGELOG.md").write_text("fictional history", encoding="utf-8")
            (root / episode / "sample.csv").write_text("fictional data", encoding="utf-8")
            (root / episode / "scratch.txt").write_text("test-only notes", encoding="utf-8")
            (root / episode / ".draft").write_text("hidden draft", encoding="utf-8")
            (root / episode / "draft.txt").write_text("tracked draft", encoding="utf-8")
            (root / "LICENSE").write_text("test license", encoding="utf-8")
            (root / "README.md").write_text("unrelated tracked guide", encoding="utf-8")
            subprocess.run(["git", "init", "--quiet"], cwd=root, check=True)
            allowed = ["index.html", "README.md", "CHANGELOG.md", "sample.csv"]
            subprocess.run(
                ["git", "add", "-f", *[f"{episode}/{name}" for name in [*allowed, ".draft", "draft.txt"]],
                 "README.md", "LICENSE"], cwd=root, check=True
            )
            app = {"slug": episode, "archive_resources": ["sample.csv"]}
            tracked = tracked_files(root)
            self.assertEqual(set(allowlisted_members(tracked, episode_files(app), root)),
                             {f"{episode}/{name}" for name in allowed})
            with self.assertRaisesRegex(ValueError, "must be tracked"):
                allowlisted_members(tracked, [Path(episode, "scratch.txt")], root)
            with self.assertRaisesRegex(ValueError, "Duplicate"):
                allowlisted_members(tracked, [Path("LICENSE"), Path("LICENSE")], root)
            with self.assertRaisesRegex(ValueError, "Invalid release resource"):
                episode_files({**app, "archive_resources": ["../README.md"]})


    def test_additive_archives_preserve_every_primary_asset(self):
        apps = load()
        names = expected_assets(apps)
        self.assertIn("SOP-Knowledge-Kit.zip", names)
        self.assertIn("AAIAW-Complete-Collection.zip", names)
        self.assertIn("SHA256SUMS.txt", names)
        for app in apps:
            with self.subTest(episode=app["episode"]):
                self.assertIn(app["asset"], names)
                self.assertIn(app["screenshot"], names)
                if app["package"] == "html":
                    self.assertEqual(app["zip_asset"], app["asset"].removesuffix(".html") + ".zip")
                    self.assertIn(app["zip_asset"], names)
                else:
                    self.assertNotIn("zip_asset", app)
        with self.assertRaises(ValueError):
            expected_assets([{**apps[0], "zip_asset": "../unrelated.zip"}])
        with self.assertRaises(ValueError):
            expected_assets([apps[0], apps[0]])

    def test_standalone_zip_contains_exact_local_app_and_reproducible_metadata(self):
        for app in load():
            if app["package"] != "html":
                continue
            with self.subTest(episode=app["episode"]):
                members = standalone_zip_members(app)
                names = {"index.html", "LICENSE"}
                if app["episode"] in (3, 6):
                    names |= {"docs/policies/THIRD_PARTY_NOTICES.md", "development/config/vendor-runtime.json"}
                self.assertEqual(set(members), names)
                source = (Path(app["slug"]) / "index.html").read_bytes().decode("utf-8")
                download = members["index.html"].decode("utf-8")
                self.assertIn(f'class="aa-brand" href="{SITE}"', download)
                self.assertIn("<span>AAIAW tools (online)</span></a>", download)
                # App logic and policy metadata outside the masthead are byte-for-byte unchanged.
                self.assertEqual(MASTHEAD.sub("", source), MASTHEAD.sub("", download))
                output = io.BytesIO()
                with zipfile.ZipFile(output, "w") as archive:
                    for name, content in members.items():
                        add_member(archive, name, content)
                with zipfile.ZipFile(output) as archive:
                    self.assertIsNone(archive.testzip())
                    self.assertEqual({name: archive.read(name) for name in archive.namelist()}, members)
                    self.assertTrue(all(info.date_time == (1980, 1, 1, 0, 0, 0) for info in archive.infolist()))

    def test_unchanged_files_build_identical_archives_across_checkout_mtimes(self):
        with tempfile.TemporaryDirectory() as work:
            root = Path(work).resolve()
            source = root / "index.html"
            source.write_text("unchanged", encoding="utf-8")
            builds = []
            for timestamp in (1_500_000_000, 1_800_000_000):
                os.utime(source, (timestamp, timestamp))
                output = io.BytesIO()
                with zipfile.ZipFile(output, "w") as archive:
                    add_files(archive, [Path("index.html")], root)
                builds.append(output.getvalue())
            self.assertEqual(*builds)

    def test_release_versions_match_app_entrypoints_and_guides(self):
        manifest = json.loads(Path("development/release/manifest.json").read_text(encoding="utf-8"))
        notes = Path(manifest["notes"]).read_text(encoding="utf-8")
        self.assertIn(f"## AAIAW Tools v{manifest['version']}", notes)
        for app in load():
            with self.subTest(episode=app["episode"]):
                version = re.escape(app["version"])
                episode = f"{app['episode']:02}"
                entrypoint = (Path(app["slug"]) / "index.html").read_text(encoding="utf-8")
                self.assertRegex(entrypoint, rf"(?i)\bepisode\s+#?{episode}\s+·\s+v{version}\b")
                guide = Path(app["guide"]).read_text(encoding="utf-8")
                self.assertRegex(guide, rf"\b{version}\b")
                changelog = (Path(app["slug"]) / "CHANGELOG.md").read_text(encoding="utf-8")
                self.assertRegex(changelog.split("## ", 1)[1], rf"^{version}\b")
                self.assertRegex(notes, rf"(?m)^\|\s*{re.escape(app['name'])}\s*\|\s*{version}\b")

    def test_collection_guides_are_local_and_only_updates_need_the_internet(self):
        class Links(HTMLParser):
            def __init__(self, content):
                super().__init__()
                self.links, self.ids = [], set()
                self.feed(content)

            def handle_starttag(self, tag, attrs):
                attrs = dict(attrs)
                if tag == "a" and "href" in attrs:
                    self.links.append(attrs["href"])
                if "id" in attrs:
                    self.ids.add(attrs["id"])

        apps = load()
        pages = offline_pages(apps)
        home, tutorials = map(lambda name: Links(pages[name]), ("index.html", "tutorials.html"))
        tracked = {path.as_posix() for path in tracked_files()}
        for app in apps:
            anchor = f'episode-{app["episode"]:02}'
            tool = app["slug"] + "/index.html"
            self.assertIn(f"tutorials.html#{anchor}", home.links)
            self.assertIn(anchor, tutorials.ids)
            self.assertIn(tool, home.links)
            self.assertIn(tool, tutorials.links)
            self.assertIn(app["guide"], tutorials.links)
        self.assertIn("Check for updates (online)", pages["index.html"])
        self.assertEqual([link for link in home.links + tutorials.links if urlsplit(link).netloc],
                         [SITE + "downloads.html"])
        for link in home.links + tutorials.links:
            target = urlsplit(link)
            if not target.netloc and target.path:
                self.assertIn(target.path, tracked, link)

    def test_collection_contains_only_released_user_resources_with_no_broken_local_links(self):
        class Links(HTMLParser):
            def __init__(self, content):
                super().__init__()
                self.links = []
                self.feed(content)

            def handle_starttag(self, tag, attrs):
                self.links.extend(value for key, value in attrs if key in ("href", "src") and value)

        apps = load()
        members = collection_members(apps, tracked_files(), b"test SBOM")
        for excluded in ("AGENTS.md", "package.json", "service-worker.js", "manifest.webmanifest",
                         "assets/pwa.js", "development/release/package.py"):
            self.assertNotIn(excluded, members)
        self.assertEqual({name for name in members if name.startswith("development/")},
                         {"development/config/vendor-runtime.json"})
        for name in members:
            parts = name.split("/")
            self.assertNotIn("tests", parts, name)
            self.assertNotIn("src", parts, name)
            self.assertNotIn("AGENTS.md", parts, name)
            self.assertNotIn("aaiaw-core", parts, name)
            self.assertFalse(name.startswith(".github/workflows/"), name)
        for name in (
            "03-Excel-Difference-Detective/Sample_Original.xlsx",
            "04-SOP-Knowledge-Kit/Source_Pack/04_Process_Owner_Decision.md",
            "04-SOP-Knowledge-Kit/FIN-001_Expense_Reimbursement.docx",
            "05-Meeting-Intelligence-Tracker/examples/demo-workspace.json",
            "docs/policies/THIRD_PARTY_NOTICES.md",
        ):
            self.assertEqual(members[name], Path(name).read_bytes())
        self.assertEqual(members["runtime-sbom.cdx.json"], b"test SBOM")
        for app in apps:
            name = app["slug"] + "/index.html"
            source, offline = Path(name).read_bytes().decode("utf-8"), members[name].decode("utf-8")
            self.assertIn('class="aa-brand" href="../index.html"', offline)
            self.assertIn("<span>All tools (offline)</span></a>", offline)
            self.assertEqual(MASTHEAD.sub("", source), MASTHEAD.sub("", offline))
            self.assertIn(app["guide"], members)
            self.assertIn(f'docs/build-with-ai/{app["episode"]:02}.md', members)
        for name, content in members.items():
            if name.endswith(".html"):
                links = Links(content.decode("utf-8")).links
            elif name.endswith(".md"):
                links = re.findall(r"\]\(([^ )]+)\)", content.decode("utf-8"))
            else:
                continue
            for link in links:
                url = urlsplit(link)
                if url.scheme or url.netloc or not url.path:
                    continue
                dest = posixpath.normpath(posixpath.join(posixpath.dirname(name), url.path))
                self.assertTrue(dest in members or (url.path.endswith("/") and dest + "/index.html" in members),
                                f"{name} -> {link} is missing from the collection")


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
 

class ValidationScopeTests(unittest.TestCase):
    def raw(self, name="docs/AUTOMATION.md", mode="100644", status="M"):
        return (f":100644 {mode} {'a' * 40} {'b' * 40} {status}\0{name}\0").encode()

    def test_only_explicit_existing_documentation(self):
        self.assertTrue(docs_only(self.raw()))
        self.assertTrue(docs_only(self.raw() + self.raw("README.md")))
        for raw in (None, b"", b"bad", self.raw("new.md"),
                    self.raw("SECURITY.md"), self.raw("docs/PRIVACY.md"),
                    self.raw("development/release/NOTES.md"), self.raw("aaiaw-core/README.md"),
                    self.raw("04-SOP-Knowledge-Kit/Source_Pack/README.md"),
                    self.raw("package-lock.json"), self.raw(".github/workflows/validate.yml"),
                    self.raw("index.html"), self.raw("docs/../README.md"),
                    self.raw(mode="120000"), self.raw(mode="100755"),
                    self.raw(status="A"), self.raw(status="D"), self.raw(status="R100"),
                    self.raw() + self.raw(), self.raw()[:-1],
                    self.raw() + self.raw("aaiaw-core/src/import.ts")):
            with self.subTest(raw=raw):
                self.assertFalse(docs_only(raw))

    def test_relocated_community_paths(self):
        for name in ("CONTRIBUTING.md", "SUPPORT.md", "CODE_OF_CONDUCT.md"):
            canonical = ".github/" + name
            with self.subTest(path=canonical):
                self.assertTrue(docs_only(self.raw(canonical)))
                self.assertFalse(docs_only(self.raw(name)))
                for status in ("A", "D", "R100"):
                    self.assertFalse(docs_only(self.raw(canonical, status=status)))
                self.assertFalse(docs_only(self.raw(canonical, mode="100755")))
                self.assertEqual(choose_scope("pull_request",
                    self.raw(name, status="D") + self.raw(canonical, status="A"),
                    True, True, True), "full")
        self.assertFalse(docs_only(self.raw(".github/SECURITY.md")))
        self.assertFalse(docs_only(self.raw(".github/OTHER.md")))

    def test_project_and_policy_documents_remain_full_scope(self):
        for name in ("docs/policies/ACCESSIBILITY.md",
                     "docs/policies/THIRD_PARTY_NOTICES.md",
                     "docs/project/CHANGELOG.md", "docs/README.md"):
            with self.subTest(path=name):
                self.assertFalse(docs_only(self.raw(name)))
                self.assertEqual(choose_scope("pull_request", self.raw(name),
                                              True, True, True), "full")
                self.assertFalse(docs_only(self.raw(name, status="A")))

    def test_relocated_development_paths_require_full_validation(self):
        for name in ("development/config/apps.json",
                     "development/config/performance-budgets.json",
                     "development/release/manifest.json",
                     "development/release/NOTES.md",
                     "development/scripts/generate_catalog.py",
                     "development/scripts/dependency_merge.py",
                     "development/tests/browser.test.cjs",
                     "development/templates/application-starter/README.md"):
            with self.subTest(path=name):
                self.assertFalse(docs_only(self.raw(name)))
                self.assertEqual(choose_scope("pull_request", self.raw(name),
                                              True, True, True), "full")
        self.assertEqual(choose_scope("push", self.raw("README.md"),
                                      True, True, True), "docs-only")

    def test_full_is_default(self):
        raw = self.raw()
        for event in ("pull_request", "push"):
            self.assertEqual(choose_scope(event, raw, True, True, True), "docs-only")
            for flags in ((False, True, True), (True, False, True),
                          (True, True, False), (True, None, True),
                          (1, True, True)):
                self.assertEqual(choose_scope(event, raw, *flags), "full")
        self.assertEqual(choose_scope("workflow_dispatch", raw, True, True, True), "full")
        self.assertEqual(choose_scope("push", self.raw("development/release/manifest.json"),
                                      True, True, True), "full")

    def test_release_confirmation_requires_complete_published_assets(self):
        from unittest.mock import patch
        release = {"tag_name": "v1.3.0", "draft": False, "prerelease": False,
                   "published_at": "2026-12-02T00:00:00Z",
                   "assets": [{"name": "a", "state": "uploaded", "size": 1}]}
        with patch("development.scripts.validation_scope.api", return_value=release):
            self.assertTrue(published_release("owner/repo", "1.3.0", {"a"}))
            self.assertFalse(published_release("owner/repo", "1.3.0", {"a", "b"}))
            self.assertFalse(published_release("owner/repo", "1.3.1", {"a"}))
            self.assertFalse(published_release("owner/repo", "bad", {"a"}))
        for changes in ({"draft": True}, {"prerelease": True}, {"published_at": None},
                        {"assets": [{"name": "a", "state": "uploaded", "size": 0}]}):
            with patch("development.scripts.validation_scope.api", return_value={**release, **changes}):
                self.assertFalse(published_release("owner/repo", "1.3.0", {"a"}))

    def test_baseline_requires_exact_successful_main_push(self):
        from unittest.mock import patch
        base = "a" * 40
        run = {"head_sha": base, "head_branch": "main", "event": "push",
               "status": "completed", "conclusion": "success"}
        with patch("development.scripts.validation_scope.api", return_value={"workflow_runs": [run]}):
            self.assertTrue(validated_base("owner/repo", base))
        for changes in ({"head_sha": "b" * 40}, {"event": "pull_request"},
                        {"head_branch": "other"}, {"conclusion": "failure"},
                        {"status": "in_progress"}):
            with patch("development.scripts.validation_scope.api", return_value={"workflow_runs": [{**run, **changes}]}):
                self.assertFalse(validated_base("owner/repo", base))


class CatalogPresentationTests(unittest.TestCase):
    def test_status_names_tools_and_points_to_quality_artifacts(self):
        apps = load()
        status = outputs(apps)["status.html"]
        for app in apps:
            with self.subTest(episode=app["episode"]):
                tool = escape(app["name"], quote=True)
                self.assertIn(f'href="{app["slug"]}/" aria-label="Open tool: {tool}"', status)
        self.assertIn("quality workflow’s report artifacts", status)
        self.assertIn("This page does not monitor uptime.", status)
        self.assertIn('/actions/workflows/quality.yml">Quality and benchmark runs</a>', status)

    def test_reader_catalog_preserves_links_and_episode_order(self):
        apps = load()
        readme = outputs(apps)["README.md"]
        catalog = readme.split("<!-- BEGIN APP_CATALOG -->")[1].split("<!-- END APP_CATALOG -->")[0]
        details = readme.split("<!-- BEGIN APP_DETAILS -->")[1].split("<!-- END APP_DETAILS -->")[0]
        screenshots = readme.split("<!-- BEGIN APP_SCREENSHOTS -->")[1].split("<!-- END APP_SCREENSHOTS -->")[0]
        positions = []
        for app in apps:
            heading = f'## AAIAW #{app["episode"]:02}: {app["name"]}'
            positions.append(details.index(heading))
            with self.subTest(episode=app["episode"]):
                self.assertEqual(details.count(heading), 1)
                self.assertIn(SITE + app["slug"] + "/", catalog)
                self.assertIn(SITE + app["slug"] + "/", details)
                self.assertIn("(" + app["guide"] + ")", details)
                self.assertIn(RELEASE + app["asset"], details)
                self.assertIn(RELEASE + app["screenshot"], screenshots)
                self.assertIn(app["description"], details)
                self.assertNotIn(app["description"], catalog)
                if "early public preview" in app["kind"].lower():
                    self.assertIn("**Early public preview**", details.split(heading)[1].split("## AAIAW #")[0])
        self.assertEqual(positions, sorted(positions))
        self.assertEqual([app["episode"] for app in apps], sorted((app["episode"] for app in apps), reverse=True))


class WorkflowSecurityTests(unittest.TestCase):
    root = Path(__file__).resolve().parents[2]

    def test_external_actions_are_pinned_to_full_commit_shas(self):
        files = sorted((self.root / ".github/workflows").glob("*.y*ml"))
        files += sorted((self.root / ".github/actions").glob("**/action.y*ml"))
        external = []
        for path in files:
            text = path.read_text(encoding="utf-8")
            for ref in re.findall(r"^\s*(?:-\s*)?uses:\s*[\x27\x22]?([^\s#\x27\x22]+)", text, re.MULTILINE):
                if not ref.startswith("./"):
                    external.append(ref)
                    with self.subTest(path=path, ref=ref):
                        self.assertRegex(ref, r"^[^@]+@[0-9a-f]{40}$")
        self.assertTrue(external, "No external action references were inspected")

    def test_live_smoke_issue_write_is_isolated_and_requires_verification_failure(self):
        text = (self.root / ".github/workflows/live-smoke.yml").read_text(encoding="utf-8")
        workflow, jobs = text.split("\njobs:\n", 1)
        smoke, report = jobs.split("\n  report:\n", 1)
        self.assertIn("permissions:\n  contents: read\n", workflow)
        self.assertNotIn("issues: write", workflow + smoke)
        self.assertNotIn("GH_TOKEN:", workflow + smoke)
        self.assertIn("verification_outcome: ${{ steps.verify.outcome }}", smoke)
        self.assertIn("id: verify", smoke)
        self.assertIn("  push:\n    branches: [main]", workflow)
        self.assertIn("id: pages", smoke)
        self.assertIn("permissions:\n      contents: read\n      deployments: read\n", smoke)
        self.assertNotIn(": write", smoke)
        before_gate, after_gate = smoke.split("id: pages", 1)
        gate, verify = after_gate.split("name: Verify published applications", 1)
        self.assertIn("AAIAW_DEPLOYMENTS_TOKEN: ${{ github.token }}", gate)
        self.assertNotIn("AAIAW_DEPLOYMENTS_TOKEN", before_gate + verify + report)
        self.assertIn("steps.pages.outputs.ready == 'true'", smoke)
        self.assertLess(smoke.index("id: pages"), smoke.index("id: verify"))
        self.assertIn("needs: smoke", report)
        self.assertIn(
            "if: ${{ always() && !cancelled() && needs.smoke.result == 'failure' "
            "&& needs.smoke.outputs.verification_outcome == 'failure' }}",
            report,
        )
        self.assertIn("permissions:\n      issues: write\n", report)
        self.assertNotIn("uses:", report)


class RuntimeAdvisoryTests(unittest.TestCase):
    def lookup(self, result):
        import json
        from development.scripts.runtime_advisories import ENDPOINT, query_inventory

        def request(req, timeout):
            self.assertEqual(req.full_url, ENDPOINT)
            self.assertEqual(req.method, "POST")
            self.assertEqual(timeout, 30)
            self.assertEqual(json.loads(req.data), {"queries": [
                {"package": {"name": "jszip", "ecosystem": "npm"}, "version": "3.10.1"},
                {"package": {"name": "pako", "ecosystem": "npm"}, "version": "1.0.5"},
            ]})
            return io.BytesIO(json.dumps(result).encode())

        return query_inventory({"pako": {"version": "1.0.5"}, "jszip": {"version": "3.10.1"}},
                               open_url=request)

    def test_exact_pins_and_advisory_matching(self):
        self.assertEqual(self.lookup({"results": [{"vulns": [{"id": "CVE-fixture"}]}, {}]}),
                         {("jszip", "3.10.1"): ["CVE-fixture"], ("pako", "1.0.5"): []})

    def test_lookup_rejects_incomplete_response(self):
        for result in ({"results": [{}]}, {"results": [{"next_page_token": "fixture"}, {}]},
                       {"results": [{"vulns": [{"id": "bad\nID"}]}, {}]}):
            with self.assertRaises(ValueError):
                self.lookup(result)


    def test_workflow_distinguishes_matches_from_python_crashes(self):
        workflow = (Path(__file__).resolve().parents[2] /
                    ".github/workflows/runtime-advisories.yml").read_text(encoding="utf-8")
        run = "\n".join(line[10:] for line in workflow.split("        run: |\n", 1)[1].splitlines())
        with tempfile.TemporaryDirectory() as work:
            for status, expected, marker in ((0, 0, ""), (10, 0, "::warning::"),
                                             (1, 1, "::error::"), (2, 2, "::error::")):
                script = (f'python3() {{ return {status}; }}\n'
                          f'export RUNNER_TEMP="{work}" GITHUB_STEP_SUMMARY="{work}/summary"\n' + run)
                result = subprocess.run(["bash", "-e", "-o", "pipefail", "-c", script],
                                        capture_output=True, text=True)
                self.assertEqual(result.returncode, expected, result)
                if marker:
                    self.assertIn(marker, result.stdout)
                else:
                    self.assertNotIn("::", result.stdout)

    def test_checker_reserves_match_status_for_completed_lookup(self):
        from contextlib import redirect_stderr, redirect_stdout
        from unittest.mock import patch
        from development.scripts import runtime_advisories

        package = ("jszip", "3.10.1")
        with redirect_stdout(io.StringIO()), redirect_stderr(io.StringIO()):
            with patch.object(runtime_advisories, "query_inventory", return_value={package: ["CVE-fixture"]}):
                self.assertEqual(runtime_advisories.main(), 10)
            with patch.object(runtime_advisories, "query_inventory", return_value={package: []}):
                self.assertEqual(runtime_advisories.main(), 0)
            with patch.object(runtime_advisories, "query_inventory", side_effect=ValueError):
                self.assertEqual(runtime_advisories.main(), 2)


if __name__ == "__main__":
    unittest.main()
