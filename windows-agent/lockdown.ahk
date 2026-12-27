; ============================================================================
; AutoHotkey v2 — Restricted Guest Session Lockdown Script
; Run inside the Windows guest account (e.g., GameGuest) via Startup folder.
;
; Blocks escape hotkeys so players cannot leave the game to the Windows desktop:
;   - Left Win / Right Win (including Win+* shortcuts)
;   - Alt+Tab, Alt+Esc, Alt+F4
;   - Ctrl+Shift+Esc (Task Manager), Ctrl+Esc (Start Menu)
;
; Secret Admin Exit Hotkey: Ctrl + Alt + Shift + F12
; ============================================================================

#Requires AutoHotkey v2.0
#SingleInstance Force
Persistent(true)

; Keep the script hidden from accidental clicks
A_IconHidden := true

; Block Left and Right Windows keys (prevents Start Menu, Win+R, Win+E, Win+D, etc.)
*LWin::return
*RWin::return

; Block common Windows escape / switching / close shortcuts
!Tab::return      ; Alt + Tab
!+Tab::return     ; Alt + Shift + Tab
!Esc::return      ; Alt + Esc
!+Esc::return     ; Alt + Shift + Esc
!F4::return       ; Alt + F4 (close game/window)
^+Esc::return     ; Ctrl + Shift + Esc (Task Manager)
^Esc::return      ; Ctrl + Esc (Start Menu)

; Secret Admin Maintenance Exit: Ctrl + Alt + Shift + F12
^+!F12:: {
    SoundBeep(880, 120)
    ToolTip("Admin unlock detected — lockdown.ahk exiting.")
    Sleep(800)
    ToolTip()
    ExitApp()
}
