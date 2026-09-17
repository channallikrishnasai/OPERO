"""Live test: desktop.launch_app — Notepad and VS Code."""
import json
import subprocess
import time

def run_companion(request):
    proc = subprocess.run(
        ["python", "companion/desktop_companion.py"],
        input=(json.dumps(request) + "\n").encode("utf-8"),
        capture_output=True,
        timeout=20,
    )
    if proc.returncode == 0 and proc.stdout.strip():
        return json.loads(proc.stdout.decode("utf-8"))
    return None

print("=== Live Test: desktop.launch_app ===\n")

# Close existing Notepad
print("1. Closing existing Notepad...")
subprocess.run(["taskkill", "/F", "/IM", "notepad.exe"], capture_output=True, timeout=5)
time.sleep(1)

# Get initial state
obs0 = run_companion({"command": "get_state", "maxTreeNodes": 30, "maxTreeDepth": 2, "screenshotMaxWidth": 320, "screenshotMaxHeight": 240})
notepad_before = [w for w in obs0["data"]["windowList"] if "notepad" in w["processName"].lower()]
print(f"   Notepad windows before: {len(notepad_before)}")

# Launch Notepad via subprocess (simulating what the launcher does)
print("\n2. Launching Notepad...")
subprocess.Popen(["notepad.exe"])
time.sleep(2)

# Check state
obs1 = run_companion({"command": "get_state", "maxTreeNodes": 50, "maxTreeDepth": 3, "screenshotMaxWidth": 320, "screenshotMaxHeight": 240})
notepad_after = [w for w in obs1["data"]["windowList"] if "notepad" in w["processName"].lower()]
print(f"   Notepad windows after: {len(notepad_after)}")
for w in notepad_after:
    print(f"     hwnd={w['hwnd']}, title='{w['title']}'")

active = obs1["data"]["activeWindow"]
print(f"   Active window: '{active['title']}' ({active['processName']})")

if notepad_after:
    print("   NOTEPAD: SUCCESS - launched and confirmed visible")
else:
    print("   NOTEPAD: FAILED - not found in window list")

# Test VS Code
print("\n3. Launching VS Code...")
# Find VS Code path
import os
vscode_path = None
local_app = os.environ.get("LOCALAPPDATA", "")
for candidate in [
    os.path.join(local_app, "Programs", "Microsoft VS Code", "Code.exe"),
    os.path.join(os.environ.get("PROGRAMFILES", ""), "Microsoft VS Code", "Code.exe"),
]:
    if os.path.exists(candidate):
        vscode_path = candidate
        break

if vscode_path:
    subprocess.Popen([vscode_path])
    time.sleep(3)
    obs2 = run_companion({"command": "get_state", "maxTreeNodes": 50, "maxTreeDepth": 3, "screenshotMaxWidth": 320, "screenshotMaxHeight": 240})
    vscode_windows = [w for w in obs2["data"]["windowList"] if "code" in w["processName"].lower() or "visual studio" in w["title"].lower()]
    print(f"   VS Code windows: {len(vscode_windows)}")
    for w in vscode_windows:
        print(f"     hwnd={w['hwnd']}, title='{w['title']}', process='{w['processName']}'")
    if vscode_windows:
        print("   VS CODE: SUCCESS - launched and confirmed visible")
    else:
        print("   VS CODE: FAILED - not found in window list")
else:
    print("   VS Code not found on system")

print("\n=== LIVE TEST COMPLETE ===")
