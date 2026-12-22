"""Installation lifecycle tests use temporary fictional project directories."""

import importlib.util
import json
import os
from pathlib import Path
import stat
import tempfile
import unittest
from unittest import mock


ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location(
    "aaiaw_install_tests", ROOT / "runtime" / "aaiaw_kit" / "install.py"
)
assert SPEC is not None and SPEC.loader is not None
installer = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(installer)


class InstallationTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.project = Path(self.temporary.name) / "project"
        self.project.mkdir()
        self.files = {
            ".aaiaw-kit/kit.py": b"print('fictional kit')\n",
            ".aaiaw-kit/runtime/worker.py": b"VALUE = 1\n",
            ".agents/skills/aaiaw-work/SKILL.md": b"---\nname: aaiaw-work\n---\nWork.\n",
            ".codex/agents/aaiaw-advisor.toml": b'name = "aaiaw-advisor"\n',
        }

    def install(self, **kwargs):
        return installer.install_bundle(
            self.project, self.files, version="0.2.0", clients=["codex"], **kwargs
        )

    def snapshot(self):
        return {
            path.relative_to(self.project).as_posix(): path.read_bytes()
            for path in self.project.rglob("*") if path.is_file()
        }

    def test_dry_run_is_deterministic_and_creates_nothing(self):
        first = self.install(dry_run=True)
        self.assertEqual(first, self.install(dry_run=True))
        self.assertEqual(first["status"], "planned")
        self.assertEqual(list(self.project.iterdir()), [])
        self.assertEqual(len(first["actions"]), len(self.files) + 1)

    def test_install_repeat_and_inspection_are_consistent(self):
        result = self.install()
        before = self.snapshot()
        self.assertEqual(result["status"], "installed")
        self.assertEqual(self.install()["status"], "unchanged")
        self.assertEqual(self.snapshot(), before)
        report = installer.inspect_installation(self.project)
        self.assertEqual(report["status"], "intact")
        self.assertEqual(report["file_count"], len(self.files))
        self.assertEqual(report["issues"], [])
        manifest = json.loads((self.project / installer.MANIFEST_PATH).read_text())
        self.assertEqual(set(manifest["files"]), set(self.files))

    def test_existing_unowned_file_is_never_overwritten_even_when_identical(self):
        target = self.project / ".aaiaw-kit/kit.py"
        target.parent.mkdir()
        target.write_bytes(self.files[".aaiaw-kit/kit.py"])
        before = self.snapshot()
        with self.assertRaises(installer.InstallerError):
            self.install()
        self.assertEqual(before, self.snapshot())
        self.assertFalse((self.project / installer.LOCK_NAME).exists())

    def test_modified_owned_file_blocks_update_and_uninstall_before_changes(self):
        self.install()
        target = self.project / ".aaiaw-kit/runtime/worker.py"
        target.write_bytes(b"USER_CHANGE = True\n")
        before = self.snapshot()
        with self.assertRaises(installer.InstallerError):
            self.install(update=True)
        with self.assertRaises(installer.InstallerError):
            installer.uninstall_bundle(self.project)
        self.assertEqual(self.snapshot(), before)
        self.assertEqual(installer.inspect_installation(self.project)["status"], "modified")

    def test_missing_owned_file_blocks_mutation(self):
        self.install()
        (self.project / ".aaiaw-kit/runtime/worker.py").unlink()
        before = self.snapshot()
        with self.assertRaises(installer.InstallerError):
            installer.uninstall_bundle(self.project)
        self.assertEqual(before, self.snapshot())

    def test_run_receipts_cannot_be_claimed_by_an_installation(self):
        for path in (".aaiaw-kit/runs/report.json", ".aaiaw-kit/RUNS/report.json"):
            with self.subTest(path=path):
                files = dict(self.files)
                files[path] = b"{}\n"
                with self.assertRaises(installer.InstallerError):
                    installer.install_bundle(self.project, files, version="0.2.0", clients=["codex"])
        self.assertEqual(self.snapshot(), {})

    def test_update_changes_only_owned_files_and_removes_obsolete_files(self):
        self.install()
        settings = self.project / ".codex/config.toml"
        settings.write_bytes(b'approval_policy = "untrusted"\n')
        notes = self.project / ".aaiaw-kit/personal-notes.txt"
        notes.write_bytes(b"Keep this unrelated note.\n")
        changed = dict(self.files)
        del changed[".aaiaw-kit/runtime/worker.py"]
        changed[".aaiaw-kit/kit.py"] = b"print('second fictional kit')\n"
        changed[".aaiaw-kit/runtime/new_worker.py"] = b"VALUE = 2\n"
        with self.assertRaises(installer.InstallerError):
            installer.install_bundle(self.project, changed, version="0.2.1", clients=["codex"])
        result = installer.install_bundle(
            self.project, changed, version="0.2.1", clients=["codex"], update=True
        )
        self.assertEqual(result["status"], "updated")
        self.assertEqual(settings.read_bytes(), b'approval_policy = "untrusted"\n')
        self.assertEqual(notes.read_bytes(), b"Keep this unrelated note.\n")
        self.assertFalse((self.project / ".aaiaw-kit/runtime/worker.py").exists())
        self.assertEqual(installer.inspect_installation(self.project)["version"], "0.2.1")

    def test_new_unowned_collision_blocks_the_entire_update(self):
        self.install()
        unrelated = self.project / ".aaiaw-kit/new.py"
        unrelated.write_bytes(b"USER_FILE = True\n")
        changed = dict(self.files, **{".aaiaw-kit/new.py": b"replacement\n"})
        before = self.snapshot()
        with self.assertRaises(installer.InstallerError):
            installer.install_bundle(self.project, changed, version="0.2.1", clients=["codex"], update=True)
        self.assertEqual(self.snapshot(), before)

    def test_uninstall_preserves_unrelated_configuration_and_files(self):
        self.install()
        settings = self.project / ".codex/config.toml"
        settings.write_bytes(b'model = "user-choice"\r\n')
        unrelated = self.project / ".aaiaw-kit/personal-notes.txt"
        unrelated.write_bytes(b"Keep.\n")
        before = self.snapshot()
        plan = installer.uninstall_bundle(self.project, dry_run=True)
        self.assertEqual(plan["status"], "planned")
        self.assertEqual(self.snapshot(), before)
        result = installer.uninstall_bundle(self.project)
        self.assertEqual(result["status"], "uninstalled")
        self.assertEqual(self.snapshot(), {
            ".codex/config.toml": b'model = "user-choice"\r\n',
            ".aaiaw-kit/personal-notes.txt": b"Keep.\n",
        })
        self.assertEqual(installer.uninstall_bundle(self.project)["status"], "not_installed")

    def test_invalid_and_outside_owned_paths_are_rejected(self):
        cases = [
            "../escape", "/absolute", "C:/file", ".aaiaw-kit/../config",
            ".aaiaw-kit\\file.py", ".aaiaw-kit//file.py", ".aaiaw-kit/file.py\n",
            ".aaiaw-kit/file.", ".aaiaw-kit/NUL.txt", ".git/config",
            ".codex/config.toml", ".agents/skills/user-skill/SKILL.md",
            installer.MANIFEST_PATH,
        ]
        for path in cases:
            with self.subTest(path=path), self.assertRaises(installer.InstallerError):
                installer.install_bundle(self.project, {path: b"x"}, version="0.2.0", clients=["codex"])
        self.assertEqual(list(self.project.iterdir()), [])

    def test_bundle_case_and_file_directory_collisions_are_rejected(self):
        for files in (
            {".aaiaw-kit/File.py": b"a", ".aaiaw-kit/file.py": b"b"},
            {".aaiaw-kit/file": b"a", ".aaiaw-kit/file/child.py": b"b"},
            {".aaiaw-kit/Manifest.json": b"a"},
        ):
            with self.subTest(files=list(files)), self.assertRaises(installer.InstallerError):
                installer.install_bundle(self.project, files, version="0.2.0", clients=["codex"])

    def test_existing_case_collision_is_rejected(self):
        (self.project / ".AAIAW-KIT").mkdir()
        with self.assertRaises(installer.InstallerError):
            self.install()

    @unittest.skipUnless(hasattr(os, "symlink"), "symlinks are unavailable")
    def test_symlink_project_parent_and_destination_are_rejected(self):
        elsewhere = Path(self.temporary.name) / "elsewhere"
        elsewhere.mkdir()
        linked_project = Path(self.temporary.name) / "linked"
        linked_project.symlink_to(self.project, target_is_directory=True)
        with self.assertRaises(installer.InstallerError):
            installer.install_bundle(linked_project, self.files, version="0.2.0", clients=["codex"])
        (self.project / ".aaiaw-kit").symlink_to(elsewhere, target_is_directory=True)
        with self.assertRaises(installer.InstallerError):
            self.install()
        self.assertEqual(list(elsewhere.iterdir()), [])

    @unittest.skipUnless(hasattr(os, "symlink"), "symlinks are unavailable")
    def test_owned_file_replaced_with_symlink_blocks_uninstall(self):
        self.install()
        elsewhere = Path(self.temporary.name) / "outside.py"
        elsewhere.write_bytes(b"Do not alter.\n")
        target = self.project / ".aaiaw-kit/kit.py"
        target.unlink()
        target.symlink_to(elsewhere)
        with self.assertRaises(installer.InstallerError):
            installer.uninstall_bundle(self.project)
        self.assertEqual(elsewhere.read_bytes(), b"Do not alter.\n")

    def test_stale_lock_is_reported_and_never_removed(self):
        lock = self.project / installer.LOCK_NAME
        lock.write_text("fictional stale lock")
        with self.assertRaises(installer.InstallerError):
            self.install()
        with self.assertRaises(installer.InstallerError):
            self.install(dry_run=True)
        self.assertEqual(lock.read_text(), "fictional stale lock")
        self.assertEqual(installer.inspect_installation(self.project)["status"], "busy")

    def test_duplicate_and_forged_manifest_paths_are_rejected(self):
        self.install()
        path = self.project / installer.MANIFEST_PATH
        path.write_text('{"schema_version":"1.0","schema_version":"1.0"}')
        self.assertEqual(installer.inspect_installation(self.project)["status"], "invalid")
        with self.assertRaises(installer.InstallerError):
            installer.uninstall_bundle(self.project)
        path.write_text(json.dumps({
            "schema_version": "1.0", "version": "0.2.0", "clients": ["codex"],
            "files": {".git/config": "0" * 64},
        }))
        with self.assertRaises(installer.InstallerError):
            installer.uninstall_bundle(self.project)

    def test_install_failure_rolls_back_created_files(self):
        original = installer.os.replace
        calls = 0

        def fail_once(source, destination):
            nonlocal calls
            calls += 1
            if calls == 2:
                raise OSError("synthetic write failure")
            return original(source, destination)

        with mock.patch.object(installer.os, "replace", side_effect=fail_once):
            with self.assertRaises(installer.InstallerError):
                self.install()
        self.assertEqual(self.snapshot(), {})
        self.assertFalse(any(path.name.startswith(".aaiaw-kit-stage-") for path in self.project.iterdir()))

    def test_update_failure_restores_original_files_and_manifest(self):
        self.install()
        before = self.snapshot()
        changed = {path: content + b"# next\n" for path, content in self.files.items()}
        original = installer.os.replace
        calls = 0

        def fail_once(source, destination):
            nonlocal calls
            calls += 1
            if calls == 4:
                raise OSError("synthetic replacement failure")
            return original(source, destination)

        with mock.patch.object(installer.os, "replace", side_effect=fail_once):
            with self.assertRaises(installer.InstallerError):
                installer.install_bundle(self.project, changed, version="0.2.1", clients=["codex"], update=True)
        self.assertEqual(self.snapshot(), before)
        self.assertEqual(installer.inspect_installation(self.project)["status"], "intact")

    def test_cancel_before_and_after_each_update_move_restores_every_file(self):
        replaced = ".aaiaw-kit/kit.py"
        added = ".aaiaw-kit/nested/new.py"
        removed = ".aaiaw-kit/runtime/worker.py"
        self.install()
        (self.project / "my-notes.txt").write_bytes(b"Unrelated notes.")
        before = self.snapshot()
        changed = dict(self.files)
        changed[replaced], changed[added] = b"next kit", b"new worker"
        del changed[removed]

        def update():
            return installer.install_bundle(
                self.project, changed, version="0.2.1", clients=["codex"], update=True
            )

        replace = os.replace
        # The target is the source when backing up and the destination when installing.
        moves = [(replaced, True), (replaced, False), (added, False), (removed, True),
                 (installer.MANIFEST_PATH, True), (installer.MANIFEST_PATH, False)]
        for relative, backing_up in moves:
            for after_move in (False, True):
                with self.subTest(path=relative, backing_up=backing_up, after_move=after_move):
                    cancelled = False

                    def cancel_once(source, destination):
                        nonlocal cancelled
                        operand = source if backing_up else destination
                        if not cancelled and operand == self.project / relative:
                            cancelled = True
                            if after_move:
                                replace(source, destination)
                            raise KeyboardInterrupt
                        return replace(source, destination)

                    with mock.patch.object(installer.os, "replace", side_effect=cancel_once):
                        with self.assertRaises(KeyboardInterrupt):
                            update()
                    self.assertTrue(cancelled)
                    self.assertEqual(self.snapshot(), before)  # includes the prior manifest
                    self.assertEqual(list(self.project.glob(".aaiaw-kit-stage-*")), [])
                    self.assertFalse((self.project / ".aaiaw-kit/nested").exists())
                    self.assertEqual(installer.inspect_installation(self.project)["status"], "intact")
        self.assertEqual(update()["status"], "updated")  # a normal retry still works
        self.assertEqual((self.project / added).read_bytes(), changed[added])

    def test_rollback_preserves_user_edit_and_named_original(self):
        relative = ".aaiaw-kit/kit.py"
        changed = dict(self.files, **{relative: b"next kit"})
        replace = os.replace
        for after_install in (False, True):
            with self.subTest(after_install=after_install), tempfile.TemporaryDirectory() as tmp:
                project = Path(tmp)
                path = project / relative
                installer.install_bundle(project, self.files, version="0.2.0", clients=["codex"])
                manifest = (project / installer.MANIFEST_PATH).read_bytes()
                # Unrelated bytes after installation, or identical bytes written by
                # someone else while the incoming kit file is still in staging.
                user_edit = b"my edit" if after_install else changed[relative]

                def edit_and_cancel(source, destination):
                    if (after_install and destination == path) or (not after_install and source == path):
                        replace(source, destination)
                        path.write_bytes(user_edit)
                        raise KeyboardInterrupt
                    return replace(source, destination)

                with mock.patch.object(installer.os, "replace", side_effect=edit_and_cancel):
                    with self.assertRaisesRegex(installer.InstallerError, "rollback needs review") as error:
                        installer.install_bundle(project, changed, version="0.2.1", clients=["codex"], update=True)
                stage, = project.glob(".aaiaw-kit-stage-*")
                self.assertIn(stage.name, str(error.exception))
                self.assertIn(relative, str(error.exception))
                self.assertEqual((stage / "originals" / relative).read_bytes(), self.files[relative])
                self.assertEqual(path.read_bytes(), user_edit)
                self.assertEqual((project / installer.MANIFEST_PATH).read_bytes(), manifest)
                self.assertFalse((project / installer.LOCK_NAME).exists())

    def test_failed_or_interrupted_restore_keeps_recovery_files(self):
        relative = ".aaiaw-kit/kit.py"
        changed = dict(self.files, **{relative: b"next kit"})
        replace = os.replace
        for failure in (OSError, KeyboardInterrupt):
            with self.subTest(failure=failure), tempfile.TemporaryDirectory() as tmp:
                project = Path(tmp)
                path = project / relative
                installer.install_bundle(project, self.files, version="0.2.0", clients=["codex"])

                def interrupt_and_refuse_restore(source, destination):
                    if source == path:
                        replace(source, destination)
                        raise KeyboardInterrupt
                    if destination == path:
                        raise failure("synthetic restore failure")
                    return replace(source, destination)

                with mock.patch.object(installer.os, "replace", side_effect=interrupt_and_refuse_restore):
                    with self.assertRaisesRegex(installer.InstallerError, "(?i)recovery files retained") as error:
                        installer.install_bundle(project, changed, version="0.2.1", clients=["codex"], update=True)
                stage, = project.glob(".aaiaw-kit-stage-*")
                self.assertIn(stage.name, str(error.exception))
                self.assertEqual((stage / "originals" / relative).read_bytes(), self.files[relative])
                self.assertFalse(path.exists())
                self.assertFalse((project / installer.LOCK_NAME).exists())

    def test_failure_before_first_replacement_keeps_original_installation(self):
        self.install()
        before = self.snapshot()
        changed = dict(self.files)
        changed[".aaiaw-kit/kit.py"] = b"next\n"
        with mock.patch.object(installer.os, "replace", side_effect=OSError("synthetic first failure")):
            with self.assertRaises(installer.InstallerError):
                installer.install_bundle(self.project, changed, version="0.2.1", clients=["codex"], update=True)
        self.assertEqual(self.snapshot(), before)
        self.assertFalse(any(path.name.startswith(".aaiaw-kit-stage-") for path in self.project.iterdir()))

    @unittest.skipIf(os.name == "nt", "POSIX mode assertions")
    def test_created_files_have_private_permissions(self):
        self.install()
        for relative in list(self.files) + [installer.MANIFEST_PATH]:
            self.assertEqual(stat.S_IMODE((self.project / relative).stat().st_mode), 0o600)

    def test_update_requires_an_existing_installation(self):
        with self.assertRaises(installer.InstallerError):
            self.install(update=True)
        self.assertEqual(self.snapshot(), {})

    def test_staging_failure_uses_the_installer_error_and_releases_lock(self):
        with mock.patch.object(installer.tempfile, "mkdtemp", side_effect=OSError("synthetic disk failure")):
            with self.assertRaises(installer.InstallerError):
                self.install()
        self.assertEqual(list(self.project.iterdir()), [])


if __name__ == "__main__":
    unittest.main()
