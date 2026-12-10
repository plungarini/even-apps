# Runs $env:HIDDEN_CMD on a separate, never shown Windows desktop, so the windows of the program
# and of its children (the Even Hub simulator) cannot appear or take focus. Output goes to stdout.
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class Hidden {
	[StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
	struct STARTUPINFO {
		public int cb; public string lpReserved; public string lpDesktop; public string lpTitle;
		public int dwX, dwY, dwXSize, dwYSize, dwXCountChars, dwYCountChars, dwFillAttribute, dwFlags;
		public short wShowWindow, cbReserved2; public IntPtr lpReserved2, hStdInput, hStdOutput, hStdError;
	}
	[StructLayout(LayoutKind.Sequential)]
	struct PROCESS_INFORMATION { public IntPtr hProcess, hThread; public int dwProcessId, dwThreadId; }
	[DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
	static extern IntPtr CreateDesktopW(string name, IntPtr device, IntPtr devmode, int flags, uint access, IntPtr sa);
	[DllImport("user32.dll")] static extern bool CloseDesktop(IntPtr desktop);
	[DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
	static extern bool CreateProcessW(string app, string cmd, IntPtr pa, IntPtr ta, bool inherit, uint flags,
		IntPtr env, string cwd, ref STARTUPINFO si, out PROCESS_INFORMATION pi);
	[DllImport("kernel32.dll")] static extern uint WaitForSingleObject(IntPtr handle, uint ms);
	[DllImport("kernel32.dll")] static extern bool GetExitCodeProcess(IntPtr handle, out uint code);
	[DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);

	public static int Run(string command, string cwd) {
		string name = "sim-" + System.Diagnostics.Process.GetCurrentProcess().Id;
		IntPtr desktop = CreateDesktopW(name, IntPtr.Zero, IntPtr.Zero, 0, 0x10000000, IntPtr.Zero);
		if (desktop == IntPtr.Zero) throw new System.ComponentModel.Win32Exception();
		try {
			var si = new STARTUPINFO();
			si.cb = Marshal.SizeOf(si);
			si.lpDesktop = name;
			PROCESS_INFORMATION pi;
			if (!CreateProcessW(null, command, IntPtr.Zero, IntPtr.Zero, false, 0x08000000, IntPtr.Zero, cwd, ref si, out pi))
				throw new System.ComponentModel.Win32Exception();
			WaitForSingleObject(pi.hProcess, 0xFFFFFFFF);
			uint code;
			GetExitCodeProcess(pi.hProcess, out code);
			CloseHandle(pi.hThread);
			CloseHandle(pi.hProcess);
			return (int)code;
		} finally { CloseDesktop(desktop); }
	}
}
'@

$log = [IO.Path]::GetTempFileName()
try {
	$code = [Hidden]::Run("cmd.exe /d /s /c `"$env:HIDDEN_CMD > `"$log`" 2>&1`"", (Get-Location).Path)
	Get-Content -Raw -Encoding UTF8 $log
	exit $code
} finally {
	Remove-Item $log -ErrorAction SilentlyContinue
}
