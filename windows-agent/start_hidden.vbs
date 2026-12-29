' CloudRig.np Hidden Auto-Start Launcher
' Starts stream_supervisor.py quietly on Windows login with zero console popups.
Set WshShell = CreateObject("WScript.Shell")
scriptDir = CreateObject("Scripting.FileSystemObject").GetParentFolderName(WScript.ScriptFullName)
pythonw = scriptDir & "\.venv\Scripts\pythonw.exe"
supervisor = scriptDir & "\stream_supervisor.py"
WshShell.CurrentDirectory = scriptDir
WshShell.Run """" & pythonw & """ """ & supervisor & """", 0, False
