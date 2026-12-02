/** Fictional foundation smoke demo, not a production Studio. */
(() => {
  const version = document.getElementById("version");
  const button = document.getElementById("run-check");
  const output = document.getElementById("result");
  if (!(version && button instanceof HTMLButtonElement && output)) {
    throw new Error("Foundation demo markup is incomplete");
  }
  version.textContent = AAIAWCore.VERSION;
  button.addEventListener("click", () => {
    const result = AAIAWCore.success("Foundation check passed. No business data was processed.");
    output.textContent = result.status === "ok" ? result.value : "Foundation check failed.";
  });
})();
