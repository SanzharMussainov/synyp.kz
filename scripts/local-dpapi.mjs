import { execFileSync } from "node:child_process";
export function dpapi(method, bytes) {
  if (!["Protect", "Unprotect"].includes(method))
    throw Error("Invalid DPAPI operation");
  const script =
    "Add-Type -AssemblyName System.Security; $ErrorActionPreference='Stop';" +
    "$b=[Convert]::FromBase64String([Console]::In.ReadToEnd());" +
    `[Console]::Write([Convert]::ToBase64String([Security.Cryptography.ProtectedData]::${method}($b,$null,'CurrentUser')))`;
  return Buffer.from(
    execFileSync(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", script],
      {
        input: bytes.toString("base64"),
        stdio: ["pipe", "pipe", "pipe"],
        maxBuffer: 256 * 1024 * 1024,
        windowsHide: true,
      },
    ).toString(),
    "base64",
  );
}
