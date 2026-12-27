; ============================================================================
; AutoHotkey v2 — Restricted Guest Session Lockdown Script
; Run inside the Windows guest account (e.g., GameGuest) via Startup folder.
;
; Blocks escape hotkeys so players cannot leave the game to the Windows desktop:
;   - Left Win / Right Win (including Win+* shortcuts) & AppsKey
;   - Alt+Tab, Alt+Shift+Tab, Alt+Esc, Alt+Shift+Esc, Alt+F4, Alt+Space
;   - Ctrl+Shift+Esc (Task Manager), Ctrl+Esc (Start Menu), Ctrl+Alt+Tab/Esc/Space
;
; Admin Toggle Shortcut (Lock <-> Normal Mode): Ctrl + L
; Admin Quit Shortcut:                           Ctrl + Alt + L
; (Avoids Ctrl+Alt+Shift+Q, which is Moonlight's Quit Session hotkey.)
; ============================================================================

#Requires AutoHotkey v2.0
#SingleInstance Force
#UseHook true
Persistent(true)
SendMode("Input")

; Keep the script hidden from accidental clicks
A_IconHidden := true

global IsLocked := true

; Toggle Lock <-> Normal Mode: Ctrl + L
^l:: {
    global IsLocked
    IsLocked := !IsLocked
    if IsLocked {
        SoundBeep(1175, 100)
        SoundBeep(880, 140)
        ToolTip("LOCKED — Escape shortcuts disabled. (Ctrl+L to unlock)")
    } else {
        SoundBeep(880, 100)
        SoundBeep(1175, 140)
        ToolTip("NORMAL MODE — All shortcuts restored. (Ctrl+L to re-lock)")
    }
    SetTimer(() => ToolTip(), -2200)
}

; Clean Exit: Ctrl + Alt + L
^!l:: {
    SoundBeep(660, 120)
    ToolTip("Admin quit detected — lockdown.ahk exiting.")
    Sleep(500)
    ToolTip()
    ExitApp()
}

; Block Windows & escape shortcuts ONLY when IsLocked is true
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
