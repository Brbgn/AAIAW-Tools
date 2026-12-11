"""Subprocess integration tests use fictional executable fixtures, never models."""

import json
import os
from pathlib import Path
import signal
import subprocess
import sys
import tempfile
import time
import unittest
from unittest import mock

RUNTIME = Path(__file__).resolve().parents[1] / "runtime"
sys.path.insert(0, str(RUNTIME))
from aaiaw_kit import adapters
from aaiaw_kit import process_supervisor as supervisor


FAKE_CLIENT = r'''
import json,os,subprocess,sys,time
args=sys.argv[1:]
if args==["child-sleeper"]:
    time.sleep(60);sys.exit()
if args==["nested-helper"]:
    child=subprocess.Popen([sys.executable,__file__,"child-sleeper"],start_new_session=True)
    with open(os.environ["FAKE_CHILD_PID"],"w") as f:f.write(str(child.pid))
    time.sleep(60);sys.exit()
claude=os.environ.get("FAKE_CLIENT")=="claude"
if args==["--version"]:
    print("2.1.333 (Claude Code)" if claude else "codex-cli 0.172.0-alpha.2");sys.exit()
if args in (["--help"],["exec","--help"]):
    print("--model --config --sandbox --ephemeral --json --output-schema --effort --tools "
          "--disallowedTools --output-format --no-session-persistence --max-turns --json-schema "
          "--max-budget-usd");sys.exit()
if args in (["login","status"],["auth","status"]):
    if os.environ.get("FAKE_NO_AUTH"):
        print('{"loggedIn":false,"authMethod":"none"}' if claude else "Not logged in")
        sys.exit(1)
    if claude: print(json.dumps({"loggedIn":True,"authMethod":"claude.ai","private":"fixture-secret"}))
    else: print("Logged in using ChatGPT")
    sys.exit()
if args[:3]==["mcp","list","--json"]:
    print(json.dumps([{"name":name,"transport":{"env":{"SECRET":"fixture-secret"}}}
                      for name in json.loads(os.environ.get("FAKE_MCP_NAMES","[]"))]))
    sys.exit()
if args[:2]==["features","list"]:
    features={"shell_tool":True,"apps":True,"plugins":True,"memories":True,
              "request_permissions_tool":True,"image_generation":True,
              "multi_agent":True,"multi_agent_v2":False}
    for arg in args:
        if arg.startswith("features.") and "=" in arg:
            name,value=arg[9:].split("=",1)
            if name in features and os.environ.get("FAKE_IGNORE_FEATURE")!=name:
                features[name]=value=="true"
    for name,value in features.items(): print(name,"stable",str(value).lower())
    sys.exit()
if args[:2]==["app-server","--print-startup-config"]:
    if "--strict-config" in args:
        print(json.dumps({"error":{"message":"fictional unrelated legacy field"}}));sys.exit(1)
    if os.environ.get("FAKE_POLICY_CONFLICT") and 'sandbox_mode="read-only"' in args:
        print(json.dumps({"error":{"message":"fictional managed restriction"}}));sys.exit(1)
    print(json.dumps({"appServerVersion":"fixture","configRequirements":None}));sys.exit()
mode=os.environ.get("FAKE_MODE","echo")
if mode=="sleep":
    child=subprocess.Popen([sys.executable,__file__,"child-sleeper"])
    with open(os.environ["FAKE_CHILD_PID"],"w") as f:f.write(str(child.pid))
    print("started",flush=True);time.sleep(60);sys.exit()
if mode=="detached":
    subprocess.Popen([sys.executable,__file__,"nested-helper"])
    print("helper started",flush=True);time.sleep(60);sys.exit()
if mode=="exit-detached":
    child=subprocess.Popen([sys.executable,__file__,"child-sleeper"],start_new_session=True,
                           stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    print(child.pid,flush=True);sys.exit()
if mode=="flood":
    sys.stdout.write("x"*1048576);sys.stdout.flush();time.sleep(60);sys.exit()
if mode=="both":
    sys.stdout.write("o"*131072);sys.stdout.flush()
    sys.stderr.write("e"*131072);sys.stderr.flush();sys.exit()
print(json.dumps({"prompt":sys.stdin.read(),"argv":args,"cwd":os.getcwd(),
                  "role":os.environ.get("AAIAW_ROLE"),
                  "advisor_disabled":os.environ.get("CLAUDE_CODE_DISABLE_ADVISOR_TOOL"),
                  "scrub":os.environ.get("CLAUDE_CODE_SUBPROCESS_ENV_SCRUB"),
                  "marker":os.environ.get("AAIAW_TEST_MARKER")}))
'''


class AdapterTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.fake = self.root / "fake_client.py"
        self.fake.write_text(f"#!{sys.executable}\n" + FAKE_CLIENT)
        self.fake.chmod(0o700)
        self.env_patch = mock.patch.dict(os.environ, {
            "FAKE_CLIENT": "codex", "FAKE_MODE": "echo", "FAKE_MCP_NAMES": "[]",
        })
        self.env_patch.start()
        for name in ("FAKE_NO_AUTH", "FAKE_IGNORE_FEATURE", "FAKE_POLICY_CONFLICT",
                     "CLAUDE_CODE_EFFORT_LEVEL", "CLAUDE_CODE_SUBAGENT_MODEL_FORCE"):
            self.env_patch.in_dict.pop(name, None)

    def tearDown(self):
        self.env_patch.stop()
        self.temp.cleanup()

    def probe(self, client="codex"):
        return adapters.probe_client(client, executable=str(self.fake), project=self.root)

    @unittest.skipIf(os.name == "nt", "POSIX fixture executable; Windows launch behavior is mocked separately")
    def test_metadata_probe_is_authenticated_and_does_not_infer(self):
        result = self.probe()
        self.assertTrue(result["ready_for_advisor"])
        self.assertTrue(result["ready_for_worker"])
        self.assertTrue(result["authenticated"])
        self.assertEqual(result["version"], "0.172.0-alpha.2")
        self.assertTrue(any("Strict configuration" in warning for warning in result["warnings"]))
        self.assertNotIn("fixture-secret", json.dumps(result))

    @unittest.skipIf(os.name == "nt", "POSIX fixture executable")
    def test_project_scoped_controls_are_probed_at_requested_cwd(self):
        other = self.root / "other-project"
        other.mkdir()
        result = adapters.probe_client("codex", executable=str(self.fake), project=other)
        self.assertEqual(result["project"], str(other.resolve()))
        self.assertTrue(result["ready_for_worker"])

    @unittest.skipIf(os.name == "nt", "POSIX fixture executable")
    def test_ignored_capability_restriction_blocks_advisor(self):
        with mock.patch.dict(os.environ, {"FAKE_IGNORE_FEATURE": "apps"}):
            result = self.probe()
        self.assertFalse(result["ready_for_advisor"])
        self.assertTrue(any("restrictions" in item for item in result["issues"]))

    @unittest.skipIf(os.name == "nt", "POSIX fixture executable")
    def test_managed_readonly_conflict_is_not_bypassed(self):
        with mock.patch.dict(os.environ, {"FAKE_POLICY_CONFLICT": "1"}):
            result = self.probe()
        self.assertFalse(result["ready_for_advisor"])
        self.assertTrue(result["ready_for_worker"])

    @unittest.skipIf(os.name == "nt", "POSIX fixture executable")
    def test_mcp_names_are_safely_enumerated_without_values(self):
        with mock.patch.dict(os.environ, {"FAKE_MCP_NAMES": '["github","docs_v2"]'}):
            result = self.probe()
        self.assertEqual(result["mcp_names"], ["docs_v2", "github"])
        command = adapters.build_command("codex", role="advisor", model="gpt-6.2-sol", preflight=result)
        self.assertIn("mcp_servers.github.enabled=false", command["argv"])
        self.assertIn("mcp_servers.docs_v2.enabled=false", command["argv"])
        self.assertNotIn("fixture-secret", json.dumps(result))

    @unittest.skipIf(os.name == "nt", "POSIX fixture executable")
    def test_ambiguous_mcp_override_identifier_blocks_launch(self):
        with mock.patch.dict(os.environ, {"FAKE_MCP_NAMES": '["unsafe.server"]'}):
            result = self.probe()
        self.assertFalse(result["ready_for_advisor"])
        self.assertTrue(any("safely enumerated" in item for item in result["issues"]))

    @unittest.skipIf(os.name == "nt", "POSIX fixture executable")
    def test_missing_auth_blocks_model_calls(self):
        with mock.patch.dict(os.environ, {"FAKE_NO_AUTH": "1"}):
            result = self.probe()
        self.assertFalse(result["authenticated"])
        self.assertFalse(result["ready_for_worker"])
        with mock.patch.object(adapters, "_execute") as execute:
            run = adapters.run_client("codex", role="orchestrator", project=self.root,
                                      prompt="fictional", model="gpt-6.1-terra", preflight=result)
        self.assertEqual(run["returncode"], 125)
        execute.assert_not_called()

    def test_codex_advisor_uses_restricted_argv_without_bypass(self):
        command = adapters.build_command("codex", role="advisor", model="gpt-6.2-sol")
        argv = command["argv"]
        self.assertEqual(argv[argv.index("--sandbox") + 1], "read-only")
        for value in ("agents.enabled=false", "features.shell_tool=false",
                      "features.apps=false", "features.plugins=false",
                      "features.memories=false", 'web_search="disabled"'):
            self.assertIn(value, argv)
        self.assertIn("--ephemeral", argv)
        self.assertEqual(argv[-1], "-")
        self.assertFalse(any("dangerously" in part or "ignore-rules" in part for part in argv))

    def test_worker_keeps_filesystem_tools_and_disables_native_delegation(self):
        argv = adapters.build_command("codex", role="orchestrator", model="gpt-6.1-terra")["argv"]
        self.assertEqual(argv[argv.index("--sandbox") + 1], "workspace-write")
        self.assertIn("agents.enabled=false", argv)
        self.assertNotIn("features.shell_tool=false", argv)
        self.assertNotIn("--trust", argv)

    def test_claude_advisor_is_tool_free_and_native_advice_disabled(self):
        command = adapters.build_command("claude_code", role="advisor", model="opus",
                                         max_turns=3, max_budget_usd=0.25)
        argv = command["argv"]
        self.assertEqual(argv[argv.index("--tools") + 1], "")
        self.assertEqual(argv[argv.index("--disallowedTools") + 1], "Agent,mcp__*")
        self.assertEqual(command["env_updates"]["CLAUDE_CODE_DISABLE_ADVISOR_TOOL"], "1")
        self.assertIn("--no-session-persistence", argv)
        self.assertIn("--max-budget-usd", argv)
        self.assertNotIn("--permission-mode", argv)

    def test_claude_schema_is_an_argument_without_shell_interpolation(self):
        path = self.root / "schema & literal.json"
        path.write_text('{"type":"object","properties":{"a":{"type":"string"}}}')
        argv = adapters.build_command("claude_code", role="advisor", model="opus", schema_path=path)["argv"]
        self.assertEqual(json.loads(argv[argv.index("--json-schema") + 1])["type"], "object")
        with self.assertRaises(ValueError):
            adapters.build_command("codex", role="advisor", model="sol; echo unsafe")

    @unittest.skipIf(os.name == "nt", "POSIX fixture executable")
    def test_effort_override_conflict_is_visible(self):
        with mock.patch.dict(os.environ, {"FAKE_CLIENT": "claude", "CLAUDE_CODE_EFFORT_LEVEL": "low"}):
            result = self.probe("claude_code")
        self.assertFalse(result["ready_for_advisor"])
        self.assertTrue(any("effort override" in item for item in result["issues"]))

    @unittest.skipIf(os.name == "nt", "POSIX fixture executable")
    def test_prompt_uses_stdin_and_environment_changes_are_local(self):
        with mock.patch.dict(os.environ, {"AAIAW_ROLE": "original", "AAIAW_TEST_MARKER": "before"}):
            result = adapters.run_client(
                "codex", role="advisor", project=self.root,
                prompt="Fictional $(do-not-run) & prompt", model="gpt-6.2-sol",
                executable=str(self.fake), env_updates={"AAIAW_TEST_MARKER": "child"},
            )
            self.assertEqual(os.environ["AAIAW_ROLE"], "original")
            self.assertEqual(os.environ["AAIAW_TEST_MARKER"], "before")
        self.assertEqual(result["returncode"], 0)
        response = json.loads(result["stdout"])
        self.assertEqual(response["prompt"], "Fictional $(do-not-run) & prompt")
        self.assertEqual(response["role"], "advisor")
        self.assertEqual(response["marker"], "child")
        self.assertNotIn(response["prompt"], result["argv"])

    @unittest.skipIf(os.name == "nt", "POSIX fixture executable")
    def test_claude_preserves_security_environment_and_redacts_schema_arg(self):
        path = self.root / "output.json"
        path.write_text('{"type":"object","properties":{"ok":{"type":"boolean"}}}')
        with mock.patch.dict(os.environ, {
            "FAKE_CLIENT": "claude", "CLAUDE_CODE_SUBPROCESS_ENV_SCRUB": "1",
        }):
            result = adapters.run_client(
                "claude_code", role="advisor", project=self.root, prompt="fictional",
                model="opus", schema_path=path, executable=str(self.fake),
            )
        response = json.loads(result["stdout"])
        self.assertEqual(response["scrub"], "1")
        self.assertEqual(response["advisor_disabled"], "1")
        self.assertIn("<output-schema-json>", result["argv"])
        self.assertIn("--json-schema", response["argv"])

    @unittest.skipIf(os.name == "nt", "POSIX fixture executable")
    def test_both_output_pipes_are_drained_without_deadlock(self):
        with mock.patch.dict(os.environ, {"FAKE_MODE": "both"}):
            result = adapters._execute([str(self.fake)], cwd=self.root, env=dict(os.environ), timeout=3)
        self.assertEqual(result["returncode"], 0)
        self.assertEqual(len(result["stdout"]), 131072)
        self.assertEqual(len(result["stderr"]), 131072)

    @unittest.skipIf(os.name == "nt", "POSIX fixture executable")
    def test_output_flood_is_bounded_and_stopped(self):
        with mock.patch.dict(os.environ, {"FAKE_MODE": "flood"}):
            result = adapters._execute([str(self.fake)], cwd=self.root, env=dict(os.environ),
                                       timeout=3, max_output_bytes=4096)
        self.assertTrue(result["output_limited"])
        self.assertLessEqual(len(result["stdout"]) + len(result["stderr"]), 4096)
        self.assertLess(result["elapsed_ms"], 2500)

    @unittest.skipIf(os.name == "nt", "POSIX process groups; Windows cleanup is mocked separately")
    def test_timeout_stops_owned_child_process_group(self):
        pid_file = self.root / "child.pid"
        with mock.patch.dict(os.environ, {"FAKE_MODE": "sleep", "FAKE_CHILD_PID": str(pid_file)}):
            result = adapters._execute([str(self.fake)], cwd=self.root, env=dict(os.environ), timeout=0.3)
        self.assertTrue(result["timed_out"])
        self.assertLess(result["elapsed_ms"], 2000)
        child_pid = int(pid_file.read_text())
        try:
            os.kill(child_pid, 0)
        except ProcessLookupError:
            return
        stat = Path(f"/proc/{child_pid}/stat")
        if stat.exists():
            self.assertEqual(stat.read_text().split()[2], "Z")
        else:
            self.fail("owned child remains alive after timeout")

    @unittest.skipIf(os.name == "nt", "POSIX detached sessions; Windows cleanup is mocked separately")
    def test_timeout_stops_nested_child_in_a_new_session(self):
        pid_file = self.root / "detached-child.pid"
        with mock.patch.dict(os.environ, {"FAKE_MODE": "detached", "FAKE_CHILD_PID": str(pid_file)}):
            result = adapters._execute([str(self.fake)], cwd=self.root, env=dict(os.environ), timeout=0.4)
        self.assertTrue(result["timed_out"])
        self.assertLess(result["elapsed_ms"], 2500)
        child_pid = int(pid_file.read_text())
        try:
            os.kill(child_pid, 0)
        except ProcessLookupError:
            return
        stat = Path(f"/proc/{child_pid}/stat")
        if stat.exists():
            self.assertEqual(stat.read_text().split()[2], "Z")
        else:
            self.fail("detached advisor remains alive after timeout")

    @unittest.skipUnless(sys.platform.startswith("linux"), "Linux subreaper integration")
    def test_normal_exit_cleans_detached_child_with_redirected_pipes(self):
        with mock.patch.dict(os.environ, {"FAKE_MODE": "exit-detached"}):
            result = adapters._execute([str(self.fake)], cwd=self.root, env=dict(os.environ), timeout=1)
        self.assertFalse(result["timed_out"])
        self.assertEqual(result["returncode"], 0)
        self.assertEqual(result["lifetime_control"], "linux_subreaper")
        child_pid = int(result["stdout"].strip())
        with self.assertRaises(ProcessLookupError):
            os.kill(child_pid, 0)

    @unittest.skipUnless(sys.platform.startswith("linux"), "Linux subreaper integration")
    def test_supervisor_does_not_signal_an_unrelated_child(self):
        unrelated = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(20)"])
        try:
            result = adapters._execute([sys.executable, "-c", "print('fictional')"],
                                       cwd=self.root, env=dict(os.environ), timeout=1)
            self.assertEqual(result["returncode"], 0)
            self.assertIsNone(unrelated.poll())
        finally:
            unrelated.terminate()
            unrelated.wait(timeout=2)

    @unittest.skipUnless(sys.platform.startswith("linux"), "Linux supervisor parent-death integration")
    def test_supervisor_cleans_children_after_its_calling_process_exits(self):
        pid_file = self.root / "parent-death-child.pid"
        code = (
            "import os,subprocess,sys,time; "
            "subprocess.Popen([sys.executable,'-I',sys.argv[1],'--parent-pid',str(os.getpid()),'--',"
            "sys.executable,sys.argv[2]],stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,"
            "stderr=subprocess.DEVNULL,start_new_session=True); "
            "deadline=time.monotonic()+3; "
            "\nwhile not os.path.exists(sys.argv[3]) and time.monotonic()<deadline: time.sleep(.01)\n"
        )
        env = dict(os.environ, FAKE_MODE="sleep", FAKE_CHILD_PID=str(pid_file))
        parent = subprocess.run([sys.executable, "-c", code, supervisor.__file__, str(self.fake), str(pid_file)],
                                env=env, timeout=4, capture_output=True)
        self.assertEqual(parent.returncode, 0)
        self.assertTrue(pid_file.exists())
        child_pid = int(pid_file.read_text())
        deadline = time.monotonic() + 2
        while time.monotonic() < deadline:
            try:
                os.kill(child_pid, 0)
            except ProcessLookupError:
                return
            time.sleep(0.02)
        self.fail("owned descendant survived its calling process")

    @unittest.skipUnless(sys.platform.startswith("linux"), "Linux kernel ownership mock")
    def test_linux_cleanup_only_signals_kernel_owned_direct_children(self):
        with mock.patch.object(supervisor, "_linux_children", return_value=[101]), \
                mock.patch.object(supervisor.os, "kill") as kill, \
                mock.patch.object(supervisor.os, "waitpid", side_effect=ChildProcessError):
            self.assertTrue(supervisor._linux_cleanup())
        self.assertEqual(kill.call_args.args[0], 101)

    def test_denied_cleanup_is_reported_without_permission_bypass(self):
        process = mock.Mock(pid=100)
        process.poll.return_value = None
        process.wait.side_effect = subprocess.TimeoutExpired("fictional", 0)
        process.terminate.side_effect = PermissionError()
        process.kill.side_effect = PermissionError()
        warnings = adapters._terminate_supervisor(process)
        self.assertTrue(any("permissions prevented" in item for item in warnings))
        self.assertTrue(any("external cleanup" in item for item in warnings))

    def test_termination_targets_only_the_owned_supervisor(self):
        process = mock.Mock(pid=12345)
        process.poll.return_value = None
        adapters._terminate_supervisor(process)
        process.terminate.assert_called_once()
        process.kill.assert_not_called()
        invalid = mock.Mock(pid=0)
        adapters._terminate_supervisor(invalid)
        invalid.terminate.assert_not_called()

    def test_unsupported_platform_blocks_before_launch(self):
        with mock.patch.object(adapters.sys, "platform", "darwin"), \
                mock.patch.object(adapters.subprocess, "Popen") as launch:
            result = adapters._execute(["fictional"], cwd=self.root, env={})
        self.assertEqual(result["returncode"], 125)
        self.assertTrue(any("unsupported" in item for item in result["diagnostics"]))
        launch.assert_not_called()

    def windows_api(self, *, assignment=True):
        api = mock.Mock()
        api.OpenProcess.return_value = 10
        api.WaitForSingleObject.return_value = 258
        api.GetCurrentProcess.return_value = 11
        api.CreateJobObjectW.return_value = 20
        api.GetStdHandle.return_value = 30
        api.ResumeThread.return_value = 1
        api.WaitForMultipleObjects.return_value = 0
        api.AssignProcessToJobObject.return_value = assignment

        def create(*args):
            info = args[-1]._obj
            info.process, info.thread, info.pid, info.tid = 40, 41, 400, 401
            return True

        def times(_handle, creation, *_unused):
            creation._obj.low = 1
            return True

        def status(_handle, code):
            code._obj.value = 0
            return True

        def query(_job, _kind, info, *_unused):
            info._obj.active_processes = 0
            return True

        api.CreateProcessW.side_effect = create
        api.GetProcessTimes.side_effect = times
        api.GetExitCodeProcess.side_effect = status
        api.QueryInformationJobObject.side_effect = query
        return api

    def test_windows_job_assigns_suspended_client_before_resume_and_closes(self):
        api = self.windows_api()
        with mock.patch.object(supervisor, "_windows_api", return_value=api):
            code = supervisor._windows_run([r"C:\Tools & Work\codex.exe", "literal & argument"], 123)
        self.assertEqual(code, 0)
        calls = [call[0] for call in api.mock_calls]
        self.assertLess(calls.index("CreateProcessW"), calls.index("AssignProcessToJobObject"))
        self.assertLess(calls.index("AssignProcessToJobObject"), calls.index("ResumeThread"))
        self.assertLess(calls.index("TerminateJobObject"), calls.index("CloseHandle"))
        self.assertEqual(api.CreateProcessW.call_args.args[5], 4)
        limits = api.SetInformationJobObject.call_args.args[2]._obj
        self.assertEqual(limits.basic.flags, 0x2000)
        self.assertEqual(api.CreateJobObjectW.call_args.args, (None, None))
        self.assertIn(mock.call(20), api.CloseHandle.call_args_list)

    def test_windows_denied_job_assignment_never_resumes_unowned_client(self):
        api = self.windows_api(assignment=False)
        with mock.patch.object(supervisor, "_windows_api", return_value=api), \
                mock.patch.object(supervisor, "_report") as report:
            code = supervisor._windows_run(["codex.exe"], 123)
        self.assertEqual(code, 125)
        api.ResumeThread.assert_not_called()
        api.TerminateProcess.assert_called_once_with(40, 125)
        self.assertTrue(report.called)

    def test_windows_parent_death_terminates_the_job(self):
        api = self.windows_api()
        api.WaitForMultipleObjects.return_value = 1
        with mock.patch.object(supervisor, "_windows_api", return_value=api):
            code = supervisor._windows_run(["codex.exe"], 123)
        self.assertEqual(code, 125)
        api.TerminateJobObject.assert_called_once_with(20, 125)

    def test_windows_recycled_parent_pid_blocks_before_client_creation(self):
        api = self.windows_api()
        with mock.patch.object(supervisor, "_windows_api", return_value=api), \
                mock.patch.object(supervisor, "_creation_time", side_effect=[2, 1]), \
                mock.patch.object(supervisor, "_report"):
            code = supervisor._windows_run(["codex.exe"], 123)
        self.assertEqual(code, 125)
        api.CreateProcessW.assert_not_called()

    @unittest.skipUnless(sys.platform == "win32", "native Windows Job Object integration")
    def test_native_windows_normal_exit_cleans_detached_child(self):
        import ctypes
        code = (
            "import subprocess,sys; p=subprocess.Popen([sys.executable,'-c',"
            "'import time; time.sleep(20)'],creationflags=subprocess.CREATE_NEW_PROCESS_GROUP,"
            "stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); "
            "print(p.pid,flush=True)"
        )
        result = adapters._execute([sys.executable, "-c", code], cwd=self.root,
                                   env=dict(os.environ), timeout=3)
        self.assertEqual(result["returncode"], 0, result["stderr"])
        self.assertEqual(result["lifetime_control"], "windows_job")
        child_pid = int(result["stdout"].strip())
        api = supervisor._windows_api()
        handle = api.OpenProcess(0x00100000 | 0x1000 | 1, False, child_pid)
        if not handle:
            self.assertEqual(ctypes.get_last_error(), 87)  # ERROR_INVALID_PARAMETER: PID is gone.
            return
        try:
            stopped = api.WaitForSingleObject(handle, 1000)
            if stopped != 0:
                api.TerminateProcess(handle, 125)
            self.assertEqual(stopped, 0, "owned detached Windows child remained alive")
        finally:
            api.CloseHandle(handle)

    @unittest.skipUnless(sys.platform == "win32", "native Windows Job Object integration")
    def test_native_windows_timeout_is_bounded(self):
        result = adapters._execute([sys.executable, "-c", "import time; time.sleep(20)"],
                                   cwd=self.root, env=dict(os.environ), timeout=0.5)
        self.assertTrue(result["timed_out"])
        self.assertLess(result["elapsed_ms"], 5000)

    def test_batch_shim_without_known_entrypoint_is_rejected(self):
        shim = self.root / "codex.cmd"
        shim.write_text("@echo fictional")
        prefix, error = adapters._resolve_launch("codex", str(shim), dict(os.environ))
        self.assertEqual(prefix, [])
        self.assertIn("shell shim", error)
        with self.assertRaises(ValueError):
            adapters.build_command("codex", role="advisor", model="gpt-6.2-sol", executable=str(shim))

    def test_batch_shim_uses_known_node_entrypoint_as_argv(self):
        shim = self.root / "codex.cmd"
        shim.write_text("@echo fictional")
        entry = self.root / "node_modules/@openai/codex/bin/codex.js"
        entry.parent.mkdir(parents=True)
        entry.write_text("// fictional npm entrypoint")
        fake_node = self.root / "node.exe"
        fake_node.write_text("fictional native executable")
        with mock.patch.object(adapters.shutil, "which", return_value=str(fake_node)):
            prefix, error = adapters._resolve_launch("codex", str(shim), dict(os.environ))
        self.assertIsNone(error)
        self.assertEqual(prefix, [str(fake_node.resolve()), str(entry.resolve())])

    def test_native_executable_is_preferred_over_shell_shim(self):
        shim = self.root / "claude.cmd"
        shim.write_text("@echo fictional")
        native = self.root / "claude.exe"
        native.write_text("fictional native executable")
        prefix, error = adapters._resolve_launch("claude_code", str(shim), dict(os.environ))
        self.assertIsNone(error)
        self.assertEqual(prefix, [str(native.resolve())])

    def test_current_claude_npm_native_entry_bypasses_the_batch_shim(self):
        shim = self.root / "claude.cmd"
        shim.write_text("@echo fictional")
        native = self.root / "node_modules/@anthropic-ai/claude-code/bin/claude.exe"
        native.parent.mkdir(parents=True)
        native.write_bytes(b"MZ fictional native fixture")
        prefix, error = adapters._resolve_launch("claude_code", str(shim), dict(os.environ))
        self.assertIsNone(error)
        self.assertEqual(prefix, [str(native.resolve())])

    def test_current_claude_npm_wrapper_is_a_known_node_entry(self):
        shim = self.root / "claude.cmd"
        shim.write_text("@echo fictional")
        package = self.root / "node_modules/@anthropic-ai/claude-code"
        (package / "bin").mkdir(parents=True)
        (package / "bin/claude.exe").write_text("echo fictional uninstalled placeholder")
        entry = package / "cli-wrapper.cjs"
        entry.write_text("// fictional official-layout wrapper")
        node = self.root / "node.exe"
        node.write_text("fictional native Node")
        with mock.patch.object(adapters.shutil, "which", return_value=str(node)):
            prefix, error = adapters._resolve_launch("claude_code", str(shim), dict(os.environ))
        self.assertIsNone(error)
        self.assertEqual(prefix, [str(node.resolve()), str(entry.resolve())])

    def test_invalid_budget_turn_and_role_inputs_do_not_launch(self):
        for kwargs in ({"max_budget_usd": float("nan")}, {"max_turns": True}, {"max_turns": 0}):
            with self.subTest(kwargs=kwargs), self.assertRaises(ValueError):
                adapters.build_command("claude_code", role="advisor", model="opus", **kwargs)
        with self.assertRaises(ValueError):
            adapters.build_command("codex", role="escalation", model="gpt-6.2-astra")

    def test_failure_classifier_returns_only_fixed_categories(self):
        cases = {
            "Authentication failed for fictional private-account": "authentication",
            "The model fictional-model is not supported on this account": "model_access",
            "error sending request to https://private.invalid/?key=fictional-secret": "network",
            "Permission denied: /fictional/private/path": "sandbox_or_permission",
            "error: unexpected argument '--fictional' found": "invalid_command_or_schema",
            "AAIAW supervisor: fictional cleanup failure": "supervision",
            "fictional-secret without a recognized failure": "unknown",
        }
        for stderr, expected in cases.items():
            with self.subTest(expected=expected):
                category = adapters.classify_failure(stderr)
                self.assertEqual(category, expected)
                self.assertNotIn("fictional", category)
                self.assertNotIn("private", category)

    def test_classifier_uses_structured_errors_but_ignores_assistant_text(self):
        trace = '\n'.join([
            json.dumps({"type": "item.completed", "item": {
                "type": "agent_message", "text": "Authentication failed in this fictional example",
            }}),
            json.dumps({"type": "turn.failed", "error": {
                "message": "The fictional model does not exist",
            }}),
        ])
        self.assertEqual(adapters.classify_failure("", trace), "model_access")
        normal = json.dumps({"type": "result", "is_error": False,
                             "result": "Authentication failed in the fictional example"})
        self.assertEqual(adapters.classify_failure("", normal), "unknown")
        actual_error = json.dumps({"type": "result", "is_error": True,
                                   "errors": ["TLS handshake failed"]})
        self.assertEqual(adapters.classify_failure("", actual_error), "network")

    def test_classifier_bounds_input_and_tolerates_malformed_error_data(self):
        oversized = "x" * (adapters.MAX_DIAGNOSTIC_CHARACTERS + 1) + "authentication failed"
        self.assertEqual(adapters.classify_failure(oversized), "unknown")
        for malformed in ('{"type":[]}', '[[' * 5000, 'not json', '{"type":"error","error":[]}'):
            with self.subTest(malformed=malformed[:32]):
                self.assertEqual(adapters.classify_failure("", malformed), "unknown")

    @unittest.skipUnless(sys.platform.startswith("linux") or sys.platform == "win32",
                         "managed lifetime platform")
    def test_failed_execution_keeps_counts_and_fixed_hint_without_excerpt(self):
        stderr = "error sending request: https://private.invalid/fictional-secret\n"
        code = "import sys; sys.stderr.buffer.write(" + repr(stderr.encode("utf-8")) + "); sys.exit(7)"
        result = adapters._execute([sys.executable, "-c", code], cwd=self.root,
                                   env=dict(os.environ), timeout=3)
        self.assertEqual(result["returncode"], 7)
        self.assertEqual(result["failure_category"], "network")
        self.assertEqual(result["stdout_bytes"], 0)
        self.assertEqual(result["stderr_bytes"], len(stderr.encode("utf-8")))
        diagnostics = json.dumps(result["diagnostics"])
        self.assertIn("does not establish a cause", diagnostics)
        for private in ("private.invalid", "fictional-secret", "https://"):
            self.assertNotIn(private, diagnostics)

    def test_successful_execution_is_not_assigned_a_failure_hint(self):
        result = {"returncode": 0, "stderr": "Authentication failed in a fictional example",
                  "stdout": "", "diagnostics": []}
        adapters._failure_hint(result)
        self.assertIsNone(result["failure_category"])
        self.assertEqual(result["diagnostics"], [])

    def test_zero_exit_with_structured_terminal_failure_gets_a_hint(self):
        for event in (
            {"type": "turn.failed", "error": {"message": "Connection refused"}},
            {"type": "result", "is_error": True, "errors": ["Connection refused"]},
            {"type": "error", "message": "Connection refused"},
        ):
            with self.subTest(kind=event["type"]):
                result = {"returncode": 0, "stderr": "", "stdout": json.dumps(event),
                          "diagnostics": []}
                adapters._failure_hint(result)
                self.assertEqual(result["failure_category"], "network")

    def test_recovered_structured_error_does_not_override_later_success(self):
        for padding in ([], [json.dumps({"type": "item.completed", "text": "x" * 1024})] * 100):
            result = {"returncode": 0, "stderr": "", "diagnostics": [], "stdout": '\n'.join([
                json.dumps({"type": "error", "message": "Connection refused"}),
                *padding,
                json.dumps({"type": "turn.completed", "usage": {}}),
            ])}
            adapters._failure_hint(result)
            self.assertIsNone(result["failure_category"])
            self.assertEqual(result["diagnostics"], [])


if __name__ == "__main__":
    unittest.main()
