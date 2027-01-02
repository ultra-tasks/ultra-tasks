#!/bin/bash
# Temporary check of close to tray in the real Tauri app on a GitHub Mac.
set -u
app=$1
out=$PWD/tray-check-out; mkdir -p "$out"
exe=$(/usr/libexec/PlistBuddy -c 'Print CFBundleExecutable' "$app/Contents/Info.plist")
failed=0
cat > /tmp/windows.swift <<'S'
import CoreGraphics
let pid = Int(CommandLine.arguments[1])!
let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly], kCGNullWindowID) as! [[String: Any]]
print(list.filter { w in
  let b = w["kCGWindowBounds"] as! [String: Any]
  return (w["kCGWindowOwnerPID"] as! Int) == pid && (w["kCGWindowLayer"] as! Int) == 0
    && (b["Height"] as! Double) > 300
}.count)
S
swiftc /tmp/windows.swift -o /tmp/windows
pid() { pgrep -x "$exe" | head -1; }
shown() { /tmp/windows "$(pid)"; }
check() { if [ "$2" = "$3" ]; then echo "PASS $1"; else echo "FAIL $1: got '$2', wanted '$3'"; failed=$((failed+1)); fi; }
ui() { osascript -e "tell application \"System Events\" to tell (first process whose unix id is $(pid)) to $1" 2>&1; }
shot() { screencapture -x "$out/$1.png"; }
press_close() { ui 'click (first button of window 1 whose subrole is "AXCloseButton")'; sleep "${1:-3}"; }

open -n "$app"; sleep 20
first=$(pid); shot tauri-1-start
check "starts visible" "$(shown)" 1
press_close; shot tauri-2-closed
check "close hides the window" "$(shown)" 0
check "close keeps the app running" "$(pid)" "$first"
open "$app"; sleep 4; shot tauri-3-reopened
check "opening the app again shows the window" "$(shown)" 1
check "it is the same app" "$(pid)" "$first"
ui 'set frontmost to true' >/dev/null
osascript -e 'tell application "System Events" to keystroke "w" using command down'; sleep 3
check "Cmd+W hides the window" "$(shown)" 0
open "$app"; sleep 4
check "reopens after Cmd+W" "$(shown)" 1
ui 'set value of attribute "AXFullScreen" of window 1 to true'; sleep 5; shot tauri-4-full-screen
ui 'set frontmost to true' >/dev/null
osascript -e 'tell application "System Events" to keystroke "w" using command down'; sleep 5; shot tauri-5-full-screen-closed
check "close hides a full-screen window" "$(shown)" 0
open "$app"; sleep 5; shot tauri-6-full-screen-reopened
check "reopens after full screen" "$(shown)" 1
ui 'get value of attribute "AXFullScreen" of window 1'
ui 'set value of attribute "AXFullScreen" of window 1 to false'; sleep 4
press_close
check "hidden before quit" "$(shown)" 0
ui 'get name of every menu bar item of menu bar 2'
at=$(ui 'get {position, size} of menu bar item 1 of menu bar 2'); echo "icon at $at"
x=$(echo "$at" | awk -F', ' '{print int($1+$3/2)}'); y=$(echo "$at" | awk -F', ' '{print int($2+$4/2)}')
cat > /tmp/click.swift <<'S'
import CoreGraphics
import Foundation
let p = CGPoint(x: Double(CommandLine.arguments[1])!, y: Double(CommandLine.arguments[2])!)
for t in [CGEventType.mouseMoved, .leftMouseDown, .leftMouseUp] {
  CGEvent(mouseEventSource: nil, mouseType: t, mouseCursorPosition: p, mouseButton: .left)!.post(tap: .cghidEventTap)
  usleep(150000)
}
S
swiftc /tmp/click.swift -o /tmp/click
/tmp/click "$x" "$y"; sleep 2; shot tauri-7-menu
osascript -e 'tell application "System Events" to keystroke "Quit"' -e 'delay 0.5' -e 'tell application "System Events" to key code 36'; sleep 5
check "Quit in the menu bar icon quits while hidden" "$(pid)" ""
open "$app"; sleep 15
check "starts again" "$(shown)" 1
press_close
osascript -e "tell application \"$app\" to quit" 2>&1; sleep 6
check "a normal quit works while hidden" "$(pid)" ""
pkill -x "$exe"
[ $failed = 0 ] && echo "all checks passed" || { echo "$failed checks failed"; exit 1; }
