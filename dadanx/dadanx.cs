// dadanx.exe for PowerShell and cmd: starts dadanx.mjs with the arguments exactly as they came.
// A .cmd file would let cmd.exe read & and %NAME% in them as commands and variables.
// Build: C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe /nologo /out:%USERPROFILE%\.local\bin\dadanx.exe %USERPROFILE%\.dadanx\dadanx.cs
using System;
using System.Diagnostics;
using System.IO;

static class Dadanx {
  static int Main() {
    // Everything after this program's own name, untouched.
    string all = Environment.CommandLine;
    int end = all.StartsWith("\"") ? all.IndexOf('"', 1) + 1 : all.IndexOfAny(new[] { ' ', '\t' });
    string rest = end <= 0 ? "" : all.Substring(end);
    string script = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), ".dadanx", "dadanx.mjs");
    Console.CancelKeyPress += (s, e) => e.Cancel = true; // node gets Ctrl+C too, and decides
    var p = Process.Start(new ProcessStartInfo("node.exe", "\"" + script + "\" " + rest) { UseShellExecute = false });
    p.WaitForExit();
    return p.ExitCode;
  }
}
