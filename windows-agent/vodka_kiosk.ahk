; ============================================================================
; AutoHotkey v2 — VODKA-Only Kiosk Launcher & Toggleable Desktop Lockdown
;
; What this does when launched from Duo Stream / Moonlight:
;   1. Starts in KIOSK MODE (Locked):
;        - Hides the Windows taskbar so players cannot open Start Menu / apps.
;        - Displays a full-screen pure-black backdrop behind VODKA to hide your
;          desktop wallpaper & icons at all times.
;        - Blocks Win keys (LWin/RWin & Win+* combos), AppsKey, Alt+Tab,
;          Alt+Shift+Tab, Alt+Esc, Alt+Shift+Esc, Alt+F4, Alt+Space,
;          Ctrl+Shift+Esc (Task Manager), Ctrl+Esc, Ctrl+Alt+Tab, Ctrl+Alt+Esc,
;          and Ctrl+Alt+Space.
;        - Keeps only vodka.exe / vodka-launcher.exe active & minimizes any
;          other window that tries to come to the front.
;        - Auto-relaunches vodka-launcher.exe if a player closes the game.
;   2. Toggle Shortcut Key — Ctrl + L:
;        - Switch to NORMAL MODE: restores taskbar, hides black backdrop,
;          disables ALL hotkey blocks, stops auto-relaunch/minimizing.
;        - Press Ctrl + L again to re-enable KIOSK MODE.
;   3. Quit Shortcut Key — Ctrl + Alt + L:
;        - Cleanly exits this script and restores normal Windows behavior.
;        (Avoids Ctrl+Alt+Shift+Q, which is Moonlight's Quit Session hotkey.)
;   4. Respects stop_kiosk.flag written by host_agent.py (timer end / Force Stop).
; ============================================================================

#Requires AutoHotkey v2.0
#SingleInstance Force
#UseHook true
Persistent(true)
A_IconHidden := true
SendMode("Input")

global GameDir           := "C:\Users\prince\AppData\Local\VODKA"
global LauncherExe       := GameDir "\vodka-launcher.exe"
global StopFlag          := A_ScriptDir "\stop_kiosk.flag"
global BackdropGui       := ""
global StatusText        := ""
global BackdropState     := "hidden" ; "hidden" | "top" | "behind"
global IsLocked          := true
global IsExiting         := false
global GameEverRan       := false
global PendingRelaunchAt := 0

; Always restore taskbar & backdrop when this script exits
OnExit(CleanupAndRestore)

; Clear stale stop flag when launching fresh
if FileExist(StopFlag) {
    try FileDelete(StopFlag)
}

; Build fullscreen black backdrop covering desktop icons & wallpaper
BackdropGui := Gui("+AlwaysOnTop -Caption +ToolWindow +E0x08000000") ; WS_EX_NOACTIVATE
BackdropGui.BackColor := "000000"
BackdropGui.MarginX := 0
BackdropGui.MarginY := 0
BackdropGui.SetFont("s16 c94A3B8", "Segoe UI")
StatusText := BackdropGui.Add("Text", "w" A_ScreenWidth " Center y" Integer(A_ScreenHeight * 0.48), "Starting VODKA — please wait...")

; Enter Kiosk Mode immediately and launch VODKA
HideTaskbar()
ShowBackdropTop("Starting VODKA — please wait...")
LaunchVodka()

; Monitor game, foreground window, & stop flag every 500ms
SetTimer(MonitorLoop, 500)

; ----------------------------------------------------------------------------
; Admin Shortcut Keys (ALWAYS active, even in Kiosk Mode)
; ----------------------------------------------------------------------------
; Toggle Kiosk Mode <-> Normal Mode (disables/re-enables all blocked shortcuts)
^l:: ToggleLockMode()

; Completely quit kiosk script and restore normal Windows
; (Avoids Ctrl+Alt+Shift+Q which is Moonlight's Quit Session hotkey)
^!l:: {
    global IsExiting
    IsExiting := true
    SoundBeep(660, 120)
    ShowToast("Kiosk exited — Windows is back to normal.", 1800)
    Sleep(250)
    ExitApp()
}

; ----------------------------------------------------------------------------
; Blocked Escape Hotkeys (ONLY active while IsLocked = true)
; ----------------------------------------------------------------------------
#HotIf IsLocked
*LWin::return
*RWin::return
*AppsKey::return
*!Tab::return
*!+Tab::return
*!Esc::return
*!+Esc::return
*!F4::return
*!Space::return
^Esc::return
^+Esc::return
^!Tab::return
^!Esc::return
^!Space::return
#HotIf

; ----------------------------------------------------------------------------
; Functions
; ----------------------------------------------------------------------------
ToggleLockMode() {
    global IsLocked, PendingRelaunchAt

    IsLocked := !IsLocked
    PendingRelaunchAt := 0

    if IsLocked {
        ; Re-lock into VODKA-only Kiosk Mode
        HideTaskbar()
        if GetGamePid() {
            hwnd := GetBestVisibleGameWindow()
            if hwnd {
                PlaceBackdropBehind(hwnd)
                RestoreAndFocus(hwnd)
            } else {
                ShowBackdropTop("Starting VODKA — please wait...")
            }
        } else {
            ShowBackdropTop("Starting VODKA — please wait...")
            LaunchVodka()
        }
        SoundBeep(1175, 100)
        SoundBeep(880, 140)
        ShowToast("KIOSK MODE ON — Only VODKA & shortcuts locked. (Ctrl+L to unlock)", 2500)
    } else {
        ; Switch to Normal Mode — disable all blocks & restore desktop
        ShowTaskbar()
        HideBackdrop()
        SoundBeep(880, 100)
        SoundBeep(1175, 140)
        ShowToast("NORMAL MODE — All shortcuts & desktop restored. (Ctrl+L to re-lock)", 2500)
    }
}

ShowToast(msg, durationMs := 2000) {
    ToolTip(msg)
    SetTimer(() => ToolTip(), -durationMs)
}

HideTaskbar() {
    try WinHide("ahk_class Shell_TrayWnd")
    try WinHide("ahk_class Shell_SecondaryTrayWnd")
}

ShowTaskbar() {
    try WinShow("ahk_class Shell_TrayWnd")
    try WinShow("ahk_class Shell_SecondaryTrayWnd")
}

ShowBackdropTop(text := "") {
    global BackdropGui, StatusText, BackdropState
    if !IsObject(BackdropGui)
        return
    try {
        if (StatusText.Value != text)
            StatusText.Value := text
        if (BackdropState != "top") {
            BackdropGui.Opt("+AlwaysOnTop")
            BackdropGui.Show("x0 y0 w" A_ScreenWidth " h" A_ScreenHeight " NoActivate")
            BackdropState := "top"
        }
    }
}

PlaceBackdropBehind(gameHwnd) {
    global BackdropGui, StatusText, BackdropState
    if !IsObject(BackdropGui)
        return
    try {
        if (StatusText.Value != "")
            StatusText.Value := ""
        if (BackdropState != "behind") {
            BackdropGui.Opt("-AlwaysOnTop")
            BackdropGui.Show("x0 y0 w" A_ScreenWidth " h" A_ScreenHeight " NoActivate")
            BackdropState := "behind"
        }
        ; Keep backdrop strictly behind the active game window (SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE = 0x13)
        DllCall("SetWindowPos", "Ptr", BackdropGui.Hwnd, "Ptr", gameHwnd, "Int", 0, "Int", 0, "Int", 0, "Int", 0, "UInt", 0x0013)
    }
}

HideBackdrop() {
    global BackdropGui, BackdropState
    if IsObject(BackdropGui) {
        try BackdropGui.Hide()
        BackdropState := "hidden"
    }
}

LaunchVodka() {
    if FileExist(LauncherExe) {
        try Run('"' LauncherExe '"', GameDir)
    }
}

GetGamePid() {
    pid := ProcessExist("vodka.exe")
    if pid
        return pid
    return ProcessExist("vodka-launcher.exe")
}

GetBestVisibleWindowForExe(exeName) {
    bestHwnd := 0
    bestArea := 0
    try {
        for hwnd in WinGetList("ahk_exe " exeName) {
            try {
                style := WinGetStyle("ahk_id " hwnd)
                if !(style & 0x10000000) ; WS_VISIBLE
                    continue
                WinGetPos(, , &w, &h, "ahk_id " hwnd)
                if (w < 100 || h < 80)
                    continue
                area := w * h
                if (area > bestArea) {
                    bestArea := area
                    bestHwnd := hwnd
                }
            }
        }
    }
    return bestHwnd
}

GetBestVisibleGameWindow() {
    hwnd := GetBestVisibleWindowForExe("vodka.exe")
    if hwnd
        return hwnd
    return GetBestVisibleWindowForExe("vodka-launcher.exe")
}

RestoreAndFocus(hwnd) {
    try {
        if (WinGetMinMax("ahk_id " hwnd) = -1)
            WinRestore("ahk_id " hwnd)
        if !WinActive("ahk_id " hwnd)
            WinActivate("ahk_id " hwnd)
    }
}

MinimizeForeignForegroundWindow(allowedHwnd) {
    global BackdropGui
    try {
        activeHwnd := WinExist("A")
        if (!activeHwnd || activeHwnd = allowedHwnd)
            return
        if (IsObject(BackdropGui) && activeHwnd = BackdropGui.Hwnd)
            return

        cls := WinGetClass("ahk_id " activeHwnd)
        if (cls = "Progman" || cls = "WorkerW" || cls = "Shell_TrayWnd" || cls = "Shell_SecondaryTrayWnd" || cls = "tooltips_class32")
            return

        proc := StrLower(WinGetProcessName("ahk_id " activeHwnd))
        if (proc = "vodka.exe" || proc = "vodka-launcher.exe")
            return

        WinMinimize("ahk_id " activeHwnd)
    }
}

MonitorLoop() {
    global IsLocked, IsExiting, StopFlag, GameEverRan, PendingRelaunchAt

    if IsExiting
        return

    ; Respect stop signal from host_agent.py (Force Stop or timer expired)
    if FileExist(StopFlag) {
        IsExiting := true
        ExitApp()
        return
    }

    ; In Normal Mode, do not touch windows, taskbar, or game lifecycle
    if !IsLocked
        return

    ; Keep taskbar hidden in case Explorer restarts
    HideTaskbar()

    targetPid := GetGamePid()
    if targetPid {
        GameEverRan := true
        PendingRelaunchAt := 0

        hwnd := GetBestVisibleGameWindow()
        if hwnd {
            MinimizeForeignForegroundWindow(hwnd)
            RestoreAndFocus(hwnd)
            PlaceBackdropBehind(hwnd)
        } else {
            ; Process is starting up (no visible window yet) — keep desktop hidden
            MinimizeForeignForegroundWindow(0)
            ShowBackdropTop("Starting VODKA — please wait...")
        }
    } else {
        ; VODKA is not running — keep desktop covered and relaunch non-blockingly
        MinimizeForeignForegroundWindow(0)
        if GameEverRan {
            ShowBackdropTop("Restarting VODKA...")
            if (PendingRelaunchAt = 0) {
                PendingRelaunchAt := A_TickCount + 1500
            } else if (A_TickCount >= PendingRelaunchAt) {
                PendingRelaunchAt := 0
                LaunchVodka()
            }
        } else {
            ShowBackdropTop("Starting VODKA — please wait...")
            if (PendingRelaunchAt = 0) {
                PendingRelaunchAt := A_TickCount + 4000
            } else if (A_TickCount >= PendingRelaunchAt) {
                PendingRelaunchAt := 0
                LaunchVodka()
            }
        }
    }
}

CleanupAndRestore(ExitReason, ExitCode) {
    global BackdropGui
    ShowTaskbar()
    if IsObject(BackdropGui) {
        try BackdropGui.Destroy()
    }
}
