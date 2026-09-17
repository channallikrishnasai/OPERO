"""OPERO Desktop Companion — Windows desktop observation and interaction.

Commands:
  get_state  — Read-only desktop observation (active window, windows, UIA tree, screenshot)
  click      — Click a desktop element by UIA index or screen coordinates
  type_text  — Type text into a desktop text field by UIA index

Communicates via JSON over stdin/stdout.
"""

import ctypes
import ctypes.wintypes as wintypes
import json
import os
import queue
import struct
import sys
import tempfile
import threading
import time
import base64
import zlib

# ---------------------------------------------------------------------------
# Win32 constants
# ---------------------------------------------------------------------------
SW_SHOW = 5
GW_OWNER = 4
SM_CXSCREEN = 0
SM_CYSCREEN = 1
DIB_RGB_COLORS = 0
SRCCOPY = 0x00CC0020
BI_RGB = 0
WM_GETTEXT = 0x000D
WM_GETTEXTLENGTH = 0x000E

# Input type for SendInput
INPUT_MOUSE = 0
MOUSEEVENTF_LEFTDOWN = 0x0002
MOUSEEVENTF_LEFTUP = 0x0004
MOUSEEVENTF_ABSOLUTE = 0x8000
MOUSEEVENTF_VIRTUALDESK = 0x4000

# ---------------------------------------------------------------------------
# Win32 API bindings
# ---------------------------------------------------------------------------
user32 = ctypes.windll.user32
gdi32 = ctypes.windll.gdi32
kernel32 = ctypes.windll.kernel32

user32.GetSystemMetrics.restype = ctypes.c_int
user32.GetSystemMetrics.argtypes = [ctypes.c_int]

user32.GetForegroundWindow.restype = wintypes.HWND
user32.GetWindow.restype = wintypes.HWND
user32.GetWindow.argtypes = [wintypes.HWND, ctypes.c_uint]

user32.GetWindowTextW.restype = ctypes.c_int
user32.GetWindowTextW.argtypes = [wintypes.HWND, wintypes.LPWSTR, ctypes.c_int]

user32.IsWindowVisible.restype = wintypes.BOOL
user32.IsWindowVisible.argtypes = [wintypes.HWND]

user32.GetWindowRect.restype = wintypes.BOOL
user32.GetWindowRect.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.RECT)]

user32.GetWindowThreadProcessId.restype = ctypes.c_uint
user32.GetWindowThreadProcessId.argtypes = [wintypes.HWND, ctypes.POINTER(ctypes.c_uint)]

user32.GetDesktopWindow.restype = wintypes.HWND
user32.GetDC.restype = wintypes.HDC
user32.GetDC.argtypes = [wintypes.HWND]
user32.ReleaseDC.argtypes = [wintypes.HWND, wintypes.HDC]

gdi32.CreateCompatibleDC.restype = wintypes.HDC
gdi32.CreateCompatibleDC.argtypes = [wintypes.HDC]
gdi32.CreateCompatibleBitmap.restype = wintypes.HBITMAP
gdi32.CreateCompatibleBitmap.argtypes = [wintypes.HDC, ctypes.c_int, ctypes.c_int]
gdi32.SelectObject.restype = wintypes.HGDIOBJ
gdi32.SelectObject.argtypes = [wintypes.HDC, wintypes.HGDIOBJ]
gdi32.BitBlt.restype = wintypes.BOOL
gdi32.BitBlt.argtypes = [wintypes.HDC, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, wintypes.HDC, ctypes.c_int, ctypes.c_int, ctypes.c_uint32]
gdi32.StretchBlt.restype = wintypes.BOOL
gdi32.StretchBlt.argtypes = [wintypes.HDC, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, wintypes.HDC, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_uint32]
gdi32.GetDIBits.restype = ctypes.c_int
gdi32.GetDIBits.argtypes = [wintypes.HDC, wintypes.HBITMAP, ctypes.c_uint, ctypes.c_uint, ctypes.c_void_p, ctypes.c_void_p, ctypes.c_uint]
gdi32.DeleteObject.restype = wintypes.BOOL
gdi32.DeleteObject.argtypes = [wintypes.HGDIOBJ]
gdi32.DeleteDC.restype = wintypes.BOOL
gdi32.DeleteDC.argtypes = [wintypes.HDC]

kernel32.OpenProcess.restype = wintypes.HANDLE
kernel32.OpenProcess.argtypes = [ctypes.c_uint32, wintypes.BOOL, ctypes.c_uint]
kernel32.CloseHandle.restype = wintypes.BOOL

PROCESS_QUERY_LIMITED_INFORMATION = 0x1000


# ---------------------------------------------------------------------------
# SendInput for mouse click
# ---------------------------------------------------------------------------
class MOUSEINPUT(ctypes.Structure):
    _fields_ = [
        ("dx", ctypes.c_long),
        ("dy", ctypes.c_long),
        ("mouseData", ctypes.c_ulong),
        ("dwFlags", ctypes.c_ulong),
        ("time", ctypes.c_ulong),
        ("dwExtraInfo", ctypes.POINTER(ctypes.c_ulong)),
    ]


class KEYBDINPUT(ctypes.Structure):
    _fields_ = [
        ("wVk", ctypes.c_ushort),
        ("wScan", ctypes.c_ushort),
        ("dwFlags", ctypes.c_ulong),
        ("time", ctypes.c_ulong),
        ("dwExtraInfo", ctypes.POINTER(ctypes.c_ulong)),
    ]


class INPUT(ctypes.Structure):
    class _INPUT_UNION(ctypes.Union):
        _fields_ = [
            ("mi", MOUSEINPUT),
            ("ki", KEYBDINPUT),
        ]
    _fields_ = [
        ("type", ctypes.c_ulong),
        ("union", _INPUT_UNION),
    ]


user32.SendInput.restype = ctypes.c_uint
user32.SendInput.argtypes = [ctypes.c_uint, ctypes.POINTER(INPUT), ctypes.c_int]

# GetSystemMetrics for screen dimensions (already bound above)


def click_at_coordinates(x, y):
    """Click at absolute screen coordinates using SendInput."""
    screen_w = user32.GetSystemMetrics(SM_CXSCREEN)
    screen_h = user32.GetSystemMetrics(SM_CYSCREEN)

    # Convert to absolute coordinates (0-65535 range)
    abs_x = int(x * 65535 / max(screen_w - 1, 1))
    abs_y = int(y * 65535 / max(screen_h - 1, 1))

    # Move to position
    move = INPUT()
    move.type = INPUT_MOUSE
    move.union.mi.dx = abs_x
    move.union.mi.dy = abs_y
    move.union.mi.dwFlags = MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK

    # Mouse down
    down = INPUT()
    down.type = INPUT_MOUSE
    down.union.mi.dwFlags = MOUSEEVENTF_LEFTDOWN

    # Mouse up
    up = INPUT()
    up.type = INPUT_MOUSE
    up.union.mi.dwFlags = MOUSEEVENTF_LEFTUP

    inputs = (INPUT * 3)(move, down, up)
    user32.SendInput(3, inputs, ctypes.sizeof(INPUT))


# ---------------------------------------------------------------------------
# Window enumeration
# ---------------------------------------------------------------------------
def _get_window_text(hwnd):
    length = user32.GetWindowTextLengthW(hwnd)
    if length == 0:
        return ""
    buf = ctypes.create_unicode_buffer(length + 1)
    user32.GetWindowTextW(hwnd, buf, length + 1)
    return buf.value


def _get_process_name(pid):
    try:
        handle = kernel32.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, False, pid)
        if not handle:
            return ""
        buf = ctypes.create_unicode_buffer(260)
        size = ctypes.c_uint(260)
        # QueryFullProcessImageNameW
        if kernel32.QueryFullProcessImageNameW(handle, 0, buf, ctypes.byref(size)):
            kernel32.CloseHandle(handle)
            return os.path.basename(buf.value)
        kernel32.CloseHandle(handle)
    except Exception:
        pass
    return ""


def _get_window_bounds(hwnd):
    rect = wintypes.RECT()
    user32.GetWindowRect(hwnd, ctypes.byref(rect))
    return {
        "x": rect.left,
        "y": rect.top,
        "width": rect.right - rect.left,
        "height": rect.bottom - rect.top,
    }


def enumerate_windows():
    """Return list of visible top-level windows."""
    windows = []
    active_hwnd = user32.GetForegroundWindow()

    def callback(hwnd, _lparam):
        if not user32.IsWindowVisible(hwnd):
            return True
        title = _get_window_text(hwnd)
        if not title:
            return True
        pid = ctypes.c_uint()
        user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
        pid_val = pid.value
        if pid_val == 0:
            return True
        process_name = _get_process_name(pid_val)
        bounds = _get_window_bounds(hwnd)
        # Filter out zero-size windows
        if bounds["width"] <= 0 or bounds["height"] <= 0:
            return True
        windows.append({
            "hwnd": hwnd,
            "title": title,
            "processName": process_name,
            "pid": pid_val,
            "bounds": bounds,
            "isActive": hwnd == active_hwnd,
            "isVisible": True,
        })
        return True

    WNDENUMPROC = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
    user32.EnumWindows(WNDENUMPROC(callback), 0)
    return windows, active_hwnd


# ---------------------------------------------------------------------------
# Screenshot via GDI
# ---------------------------------------------------------------------------
def capture_screenshot(max_width=1280, max_height=720):
    """Capture the primary desktop screen. Returns (base64_png, width, height)."""
    screen_w = user32.GetSystemMetrics(SM_CXSCREEN)
    screen_h = user32.GetSystemMetrics(SM_CYSCREEN)

    # Calculate scale to fit within max dimensions
    scale = min(1.0, max_width / screen_w, max_height / screen_h)
    cap_w = int(screen_w * scale)
    cap_h = int(screen_h * scale)

    desktop_hwnd = user32.GetDesktopWindow()
    desktop_dc = user32.GetDC(desktop_hwnd)
    mem_dc = gdi32.CreateCompatibleDC(desktop_dc)
    bitmap = gdi32.CreateCompatibleBitmap(desktop_dc, cap_w, cap_h)
    old_bitmap = gdi32.SelectObject(mem_dc, bitmap)

    # StretchBlt to scale
    gdi32.StretchBlt(mem_dc, 0, 0, cap_w, cap_h, desktop_dc, 0, 0, screen_w, screen_h, SRCCOPY)

    # Extract pixel data as BMP
    class BITMAPINFOHEADER(ctypes.Structure):
        _fields_ = [
            ("biSize", ctypes.c_uint32),
            ("biWidth", ctypes.c_long),
            ("biHeight", ctypes.c_long),
            ("biPlanes", ctypes.c_uint16),
            ("biBitCount", ctypes.c_uint16),
            ("biCompression", ctypes.c_uint32),
            ("biSizeImage", ctypes.c_uint32),
            ("biXPelsPerMeter", ctypes.c_long),
            ("biYPelsPerMeter", ctypes.c_long),
            ("biClrUsed", ctypes.c_uint32),
            ("biClrImportant", ctypes.c_uint32),
        ]

    bmi = BITMAPINFOHEADER()
    bmi.biSize = ctypes.sizeof(BITMAPINFOHEADER)
    bmi.biWidth = cap_w
    bmi.biHeight = -cap_h  # top-down
    bmi.biPlanes = 1
    bmi.biBitCount = 32
    bmi.biCompression = BI_RGB
    bmi.biSizeImage = cap_w * cap_h * 4

    buf_size = cap_w * cap_h * 4
    buf = ctypes.create_string_buffer(buf_size)
    gdi32.GetDIBits(mem_dc, bitmap, 0, cap_h, buf, ctypes.byref(bmi), DIB_RGB_COLORS)

    # Cleanup GDI
    gdi32.SelectObject(mem_dc, old_bitmap)
    gdi32.DeleteObject(bitmap)
    gdi32.DeleteDC(mem_dc)
    user32.ReleaseDC(desktop_hwnd, desktop_dc)

    # Convert BGRA to RGBA
    raw = bytearray(buf.raw)
    for i in range(0, len(raw), 4):
        raw[i], raw[i + 2] = raw[i + 2], raw[i]  # swap B and R

    # Encode as PNG using pure Python (BMP-like format then zlib)
    # For simplicity, encode as BMP and convert via a minimal PNG encoder
    png_data = _encode_png(bytes(raw), cap_w, cap_h)
    b64 = base64.b64encode(png_data).decode("ascii")
    return b64, cap_w, screen_h  # return original screen height for metadata


def _encode_png(rgba_pixels, width, height):
    """Minimal PNG encoder for RGBA data."""
    def _chunk(chunk_type, data):
        c = chunk_type + data
        crc = struct.pack(">I", zlib.crc32(c) & 0xFFFFFFFF)
        return struct.pack(">I", len(data)) + c + crc

    # PNG signature
    sig = b"\x89PNG\r\n\x1a\n"

    # IHDR
    ihdr_data = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    ihdr = _chunk(b"IHDR", ihdr_data)

    # IDAT — add filter byte 0 (None) per row
    raw_rows = b""
    stride = width * 4
    for y in range(height):
        row_start = y * stride
        raw_rows += b"\x00" + rgba_pixels[row_start : row_start + stride]
    compressed = zlib.compress(raw_rows, 6)
    idat = _chunk(b"IDAT", compressed)

    # IEND
    iend = _chunk(b"IEND", b"")

    return sig + ihdr + idat + iend


# ---------------------------------------------------------------------------
# Accessibility tree via UIA (PowerShell .NET)
# ---------------------------------------------------------------------------
def _get_uia_tree(max_nodes=500, max_depth=8):
    """Extract accessibility tree using PowerShell's .NET UIA classes."""
    import subprocess
    import json as _json

    ps_script = f'''
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
$root = [System.Windows.Automation.AutomationElement]::RootElement
$maxNodes = {max_nodes}
$maxDepth = {max_depth}
$count = [ref]0
function Extract-Node($element, $depth) {{
    if ($depth -gt $maxDepth -or $count.Value -ge $maxNodes) {{ return $null }}
    $count.Value++
    $idx = $count.Value
    try {{ $ct = $element.Current.ControlType.ProgrammaticName }} catch {{ $ct = "Unknown" }}
    try {{ $name = $element.Current.Name }} catch {{ $name = "" }}
    if ($null -eq $name) {{ $name = "" }}
    $value = $null
    try {{
        $vp = [System.Windows.Automation.ValuePattern]::Identify
        $val = $element.GetCurrentPattern($vp)
        if ($val) {{ $value = $val.Current.Value }}
    }} catch {{}}
    try {{
        $rect = $element.Current.BoundingRectangle
        $bounds = @{{ x = [int]$rect.X; y = [int]$rect.Y; width = [int]$rect.Width; height = [int]$rect.Height }}
    }} catch {{
        $bounds = @{{ x = 0; y = 0; width = 0; height = 0 }}
    }}
    $states = @()
    try {{
        if ($element.Current.IsKeyboardFocusable) {{ $states += "focusable" }}
        if ($element.Current.HasKeyboardFocus) {{ $states += "focused" }}
    }} catch {{}}
    $actions = @()
    try {{
        $patterns = $element.GetSupportedPatterns()
        foreach ($p in $patterns) {{
            $pn = $p.ProgrammaticName -replace 'Pattern$', ''
            $actions += $pn
        }}
    }} catch {{}}
    $children = @()
    try {{
        $childCond = [System.Windows.Automation.Condition]::TrueCondition
        $searcher = $element.FindAll([System.Windows.Automation.TreeScope]::Children, $childCond)
        foreach ($child in $searcher) {{
            if ($count.Value -ge $maxNodes) {{ break }}
            $childNode = Extract-Node $child ($depth + 1)
            if ($null -ne $childNode) {{ $children += $childNode }}
        }}
    }} catch {{}}
    return @{{
        elementIndex = $idx
        controlType = $ct -replace 'ControlType\\.', ''
        name = $name.Substring(0, [Math]::Min($name.Length, 200))
        value = if ($null -ne $value) {{ $value.ToString().Substring(0, [Math]::Min($value.ToString().Length, 200)) }} else {{ $null }}
        states = $states
        bounds = $bounds
        actions = $actions
        children = $children
    }}
}}
$tree = Extract-Node $root 0
$focused = $null
try {{
    $focusElement = [System.Windows.Automation.AutomationElement]::FocusedElement
    if ($focusElement) {{
        $fct = $focusElement.Current.ControlType.ProgrammaticName -replace 'ControlType\\.', ''
        $fname = $focusElement.Current.Name
        if ($null -eq $fname) {{ $fname = "" }}
        $focused = @{{
            elementIndex = 0
            controlType = $fct
            name = $fname.Substring(0, [Math]::Min($fname.Length, 200))
        }}
    }}
}} catch {{}}
$result = @{{
    tree = $tree
    focused = $focused
    nodeCount = $count.Value
}}
$result | ConvertTo-Json -Depth 10 -Compress
'''
    try:
        proc = subprocess.run(
            ['powershell', '-NoProfile', '-Command', ps_script],
            capture_output=True,
            timeout=15,
        )
        if proc.returncode != 0 or not proc.stdout.strip():
            return None, None
        data = _json.loads(proc.stdout.decode('utf-8', errors='replace'))
        return data.get('tree'), data.get('focused')
    except Exception:
        return None, None


# ---------------------------------------------------------------------------
# Click via UIA (PowerShell .NET)
# ---------------------------------------------------------------------------
def _click_uia_element(element_index):
    """Find a UIA element by index and click it. Returns (success, method, center_x, center_y)."""
    import subprocess
    import json as _json

    ps_script = f'''
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
$root = [System.Windows.Automation.AutomationElement]::RootElement
$targetIdx = {element_index}
$count = [ref]0
function Find-Element($element, $depth) {{
    $count.Value++
    $idx = $count.Value
    if ($idx -eq $targetIdx) {{
        return $element
    }}
    try {{
        $childCond = [System.Windows.Automation.Condition]::TrueCondition
        $searcher = $element.FindAll([System.Windows.Automation.TreeScope]::Children, $childCond)
        foreach ($child in $searcher) {{
            if ($count.Value -ge $targetIdx) {{ break }}
            $found = Find-Element $child ($depth + 1)
            if ($null -ne $found) {{ return $found }}
        }}
    }} catch {{}}
    return $null
}}
$elem = Find-Element $root 0
if ($null -eq $elem) {{
    $result = @{{ success = $false; error = "Element not found" }}
}} else {{
    $method = "none"
    $cx = 0
    $cy = 0
    try {{
        $rect = $elem.Current.BoundingRectangle
        $cx = [int]($rect.X + $rect.Width / 2)
        $cy = [int]($rect.Y + $rect.Height / 2)
    }} catch {{}}
    # Try InvokePattern first
    try {{
        $ip = [System.Windows.Automation.InvokePattern]::Identify
        $invoke = $elem.GetCurrentPattern($ip)
        if ($invoke) {{
            $invoke.Invoke()
            $method = "uia_invoke"
        }}
    }} catch {{}}
    # Try TogglePattern if invoke didn't work
    if ($method -eq "none") {{
        try {{
            $tp = [System.Windows.Automation.TogglePattern]::Identify
            $toggle = $elem.GetCurrentPattern($tp)
            if ($toggle) {{
                $toggle.Toggle()
                $method = "uia_toggle"
            }}
        }} catch {{}}
    }}
    $result = @{{
        success = $true
        method = $method
        cx = $cx
        cy = $cy
    }}
}}
$result | ConvertTo-Json -Depth 10 -Compress
'''
    try:
        proc = subprocess.run(
            ['powershell', '-NoProfile', '-Command', ps_script],
            capture_output=True,
            timeout=15,
        )
        if proc.returncode != 0 or not proc.stdout.strip():
            return False, None, 0, 0
        data = _json.loads(proc.stdout.decode('utf-8', errors='replace'))
        if not data.get('success'):
            return False, None, 0, 0
        method = data.get('method', 'none')
        cx = data.get('cx', 0)
        cy = data.get('cy', 0)
        # If UIA pattern worked, return that method
        if method in ('uia_invoke', 'uia_toggle'):
            return True, method, cx, cy
        # Otherwise fall through to coordinate click
        return True, None, cx, cy
    except Exception:
        return False, None, 0, 0


def handle_click(request):
    """Handle a click request. Uses UIA primary, coordinate fallback."""
    element_index = request.get("elementIndex")
    x = request.get("x")
    y = request.get("y")

    # Validate inputs
    has_element = isinstance(element_index, int) and element_index > 0
    has_coords = isinstance(x, (int, float)) and isinstance(y, (int, float))

    if not has_element and not has_coords:
        return {"success": False, "error": "Provide elementIndex (positive int) or x,y coordinates"}

    if has_element and (element_index > 10000):
        return {"success": False, "error": "elementIndex out of reasonable range"}

    if has_coords:
        if x < 0 or y < 0 or x > 10000 or y > 10000:
            return {"success": False, "error": "Coordinates out of bounds (0-10000)"}

    # Get active window before click
    _, active_before = enumerate_windows()
    before_title = ""
    windows_before, _ = enumerate_windows()
    for w in windows_before:
        if w["hwnd"] == active_before:
            before_title = w["title"]
            break

    method = None
    click_x = x if has_coords else None
    click_y = y if has_coords else None

    # Primary: UIA element click
    if has_element:
        uia_success, uia_method, cx, cy = _click_uia_element(element_index)
        if uia_success and uia_method:
            method = uia_method
        elif uia_success and cx > 0 and cy > 0:
            # UIA found element but no pattern — coordinate click at center
            click_at_coordinates(cx, cy)
            method = "coordinate"
            click_x = cx
            click_y = cy
        elif has_coords:
            # UIA failed, fall back to provided coordinates
            click_at_coordinates(x, y)
            method = "coordinate"
        else:
            return {"success": False, "error": f"Could not click element {element_index}: UIA pattern not available and no coordinates provided"}
    elif has_coords:
        click_at_coordinates(x, y)
        method = "coordinate"

    # Brief wait for UI to settle
    time.sleep(0.3)

    # Get active window after click
    _, active_after = enumerate_windows()
    after_title = ""
    windows_after, _ = enumerate_windows()
    for w in windows_after:
        if w["hwnd"] == active_after:
            after_title = w["title"]
            break

    changed = before_title != after_title or active_before != active_after

    return {
        "success": True,
        "data": {
            "method": method,
            "elementIndex": element_index if has_element else None,
            "x": click_x,
            "y": click_y,
            "beforeActiveWindow": before_title,
            "afterActiveWindow": after_title,
            "changed": changed,
        },
    }


# ---------------------------------------------------------------------------
# Type text via UIA (PowerShell .NET)
# ---------------------------------------------------------------------------
def _type_text_uia(element_index, text):
    """Find a UIA element by index and type text into it.

    Primary: UIA ValuePattern.Set_value()
    Fallback: Clipboard paste via Ctrl+V

    Returns (success, method, before_value).
    """
    import subprocess
    import json as _json

    # Escape text for PowerShell string literal
    escaped_text = text.replace("'", "''").replace('"', '`"')

    ps_script = f'''
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
$root = [System.Windows.Automation.AutomationElement]::RootElement
$targetIdx = {element_index}
$text = "{escaped_text}"
$count = [ref]0
function Find-Element($element, $depth) {{
    $count.Value++
    $idx = $count.Value
    if ($idx -eq $targetIdx) {{
        return $element
    }}
    try {{
        $childCond = [System.Windows.Automation.Condition]::TrueCondition
        $searcher = $element.FindAll([System.Windows.Automation.TreeScope]::Children, $childCond)
        foreach ($child in $searcher) {{
            if ($count.Value -ge $targetIdx) {{ break }}
            $found = Find-Element $child ($depth + 1)
            if ($null -ne $found) {{ return $found }}
        }}
    }} catch {{}}
    return $null
}}
$elem = Find-Element $root 0
if ($null -eq $elem) {{
    $result = @{{ success = $false; error = "Element not found" }}
}} else {{
    $beforeValue = $null
    $method = "none"
    # Try ValuePattern first
    try {{
        $vp = [System.Windows.Automation.ValuePattern]::Identify
        $val = $elem.GetCurrentPattern($vp)
        if ($val) {{
            $beforeValue = $val.Current.Value
            $val.SetValue($text)
            $method = "uia_value"
        }}
    }} catch {{}}
    $result = @{{
        success = $true
        method = $method
        beforeValue = $beforeValue
    }}
}}
$result | ConvertTo-Json -Depth 10 -Compress
'''
    try:
        proc = subprocess.run(
            ['powershell', '-NoProfile', '-Command', ps_script],
            capture_output=True,
            timeout=15,
        )
        if proc.returncode != 0 or not proc.stdout.strip():
            return False, None, None
        data = _json.loads(proc.stdout.decode('utf-8', errors='replace'))
        if not data.get('success'):
            return False, None, None
        method = data.get('method', 'none')
        before_value = data.get('beforeValue')
        if method == 'uia_value':
            return True, 'uia_value', before_value
        # ValuePattern not available — fallback to clipboard paste
        return True, None, before_value
    except Exception:
        return False, None, None


def _clipboard_paste(text):
    """Type text using clipboard + Ctrl+V. Returns True on success."""
    import subprocess
    # Use PowerShell to set clipboard and send Ctrl+V
    escaped = text.replace("'", "''")
    ps = f'''
Add-Type -AssemblyName System.Windows.Forms
[System.Windows.Forms.Clipboard]::SetText('{escaped}')
'''
    try:
        subprocess.run(['powershell', '-NoProfile', '-Command', ps], capture_output=True, timeout=5)
        # Send Ctrl+V using SendKeys
        click_at_coordinates(
            user32.GetSystemMetrics(SM_CXSCREEN) // 2,
            user32.GetSystemMetrics(SM_CYSCREEN) // 2,
        )
        time.sleep(0.1)
        # Use PowerShell SendKeys for Ctrl+V
        ps_v = '''
Add-Type -AssemblyName System.Windows.Forms
[System.Windows.Forms.SendKeys]::SendWait("^v")
'''
        subprocess.run(['powershell', '-NoProfile', '-Command', ps_v], capture_output=True, timeout=5)
        return True
    except Exception:
        return False


def _read_element_value(element_index):
    """Re-read an element's ValuePattern value by index. Returns value or None."""
    import subprocess
    import json as _json

    ps_script = f'''
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
$root = [System.Windows.Automation.AutomationElement]::RootElement
$targetIdx = {element_index}
$count = [ref]0
function Find-Element($element, $depth) {{
    $count.Value++
    $idx = $count.Value
    if ($idx -eq $targetIdx) {{
        return $element
    }}
    try {{
        $childCond = [System.Windows.Automation.Condition]::TrueCondition
        $searcher = $element.FindAll([System.Windows.Automation.TreeScope]::Children, $childCond)
        foreach ($child in $searcher) {{
            if ($count.Value -ge $targetIdx) {{ break }}
            $found = Find-Element $child ($depth + 1)
            if ($null -ne $found) {{ return $found }}
        }}
    }} catch {{}}
    return $null
}}
$elem = Find-Element $root 0
$value = $null
if ($null -ne $elem) {{
    try {{
        $vp = [System.Windows.Automation.ValuePattern]::Identify
        $val = $elem.GetCurrentPattern($vp)
        if ($val) {{ $value = $val.Current.Value }}
    }} catch {{}}
}}
$value | ConvertTo-Json -Compress
'''
    try:
        proc = subprocess.run(
            ['powershell', '-NoProfile', '-Command', ps_script],
            capture_output=True,
            timeout=10,
        )
        if proc.returncode == 0 and proc.stdout.strip():
            raw = proc.stdout.decode('utf-8', errors='replace').strip()
            if raw and raw != 'null':
                return _json.loads(raw)
    except Exception:
        pass
    return None


def _clipboard_paste(text):
    """Type text using clipboard + Ctrl+V. Returns True on success."""
    import subprocess
    escaped = text.replace("'", "''")
    ps = f'''
Add-Type -AssemblyName System.Windows.Forms
[System.Windows.Forms.Clipboard]::SetText('{escaped}')
Start-Sleep -Milliseconds 100
[System.Windows.Forms.SendKeys]::SendWait("^v")
'''
    try:
        subprocess.run(['powershell', '-NoProfile', '-Command', ps], capture_output=True, timeout=10)
        return True
    except Exception:
        return False


def handle_type_text(request):
    """Handle a type_text request. Uses UIA ValuePattern, clipboard paste fallback."""
    element_index = request.get("elementIndex")
    text = request.get("text")

    # Validate inputs
    if not isinstance(element_index, int) or element_index <= 0:
        return {"success": False, "error": "elementIndex must be a positive integer"}

    if element_index > 10000:
        return {"success": False, "error": "elementIndex out of reasonable range"}

    if not isinstance(text, str):
        return {"success": False, "error": "text must be a string"}

    if len(text) == 0:
        return {"success": False, "error": "text must not be empty"}

    if len(text) > 4000:
        return {"success": False, "error": "text exceeds maximum length (4000 characters)"}

    # Attempt UIA typing
    uia_success, method, before_value = _type_text_uia(element_index, text)

    if uia_success and method == 'uia_value':
        # ValuePattern worked — text set directly
        time.sleep(0.2)
        return {
            "success": True,
            "data": {
                "method": "uia_value",
                "elementIndex": element_index,
                "textLength": len(text),
                "beforeValue": before_value,
                "afterValue": text,
            },
        }

    if uia_success:
        # UIA found element but no ValuePattern — clipboard fallback
        clipboard_ok = _clipboard_paste(text)
        if clipboard_ok:
            time.sleep(0.3)
            # Attempt to re-read the element's value after paste
            after_value = _read_element_value(element_index)
            return {
                "success": True,
                "data": {
                    "method": "clipboard_paste",
                    "elementIndex": element_index,
                    "textLength": len(text),
                    "beforeValue": before_value,
                    "afterValue": after_value,
                    "verificationNote": None if after_value is not None else "ValuePattern not available — text pasted via clipboard, field value could not be read",
                },
            }

    return {"success": False, "error": f"Could not type into element {element_index}: UIA ValuePattern not available and clipboard paste failed"}


# ---------------------------------------------------------------------------
# Keyboard shortcut via SendInput
# ---------------------------------------------------------------------------
# VK code mapping for common keys
VK_MAP = {
    'backspace': 0x08, 'tab': 0x09, 'enter': 0x0D, 'return': 0x0D,
    'shift': 0x10, 'ctrl': 0x11, 'control': 0x11, 'alt': 0x12, 'menu': 0x12,
    'pause': 0x13, 'capslock': 0x14, 'escape': 0x1B, 'esc': 0x1B,
    'space': 0x20, 'pageup': 0x21, 'pagedown': 0x22,
    'end': 0x23, 'home': 0x24,
    'left': 0x25, 'up': 0x26, 'right': 0x27, 'down': 0x28,
    'printscreen': 0x2C, 'insert': 0x2D, 'delete': 0x2E,
    'win': 0x5B, 'lwin': 0x5B, 'rwin': 0x5C, 'super': 0x5B,
    'f1': 0x70, 'f2': 0x71, 'f3': 0x72, 'f4': 0x73,
    'f5': 0x74, 'f6': 0x75, 'f7': 0x76, 'f8': 0x77,
    'f9': 0x78, 'f10': 0x79, 'f11': 0x7A, 'f12': 0x7B,
    'numlock': 0x90, 'scrolllock': 0x91,
    'a': 0x41, 'b': 0x42, 'c': 0x43, 'd': 0x44, 'e': 0x45, 'f': 0x46,
    'g': 0x47, 'h': 0x48, 'i': 0x49, 'j': 0x4A, 'k': 0x4B, 'l': 0x4C,
    'm': 0x4D, 'n': 0x4E, 'o': 0x4F, 'p': 0x50, 'q': 0x51, 'r': 0x52,
    's': 0x53, 't': 0x54, 'u': 0x55, 'v': 0x56, 'w': 0x57, 'x': 0x58,
    'y': 0x59, 'z': 0x5A,
    '0': 0x30, '1': 0x31, '2': 0x32, '3': 0x33, '4': 0x34,
    '5': 0x35, '6': 0x36, '7': 0x37, '8': 0x38, '9': 0x39,
}

MODIFIER_KEYS = {'ctrl', 'control', 'alt', 'shift', 'win', 'lwin', 'rwin', 'super'}
MOUSEEVENTF_RIGHTDOWN = 0x0008
MOUSEEVENTF_RIGHTUP = 0x0010
MOUSEEVENTF_MIDDLEDOWN = 0x0020
MOUSEEVENTF_MIDDLEUP = 0x0040
MOUSEEVENTF_WHEEL = 0x0800
WHEEL_DELTA = 120
KEYEVENTF_KEYUP = 0x0002


def _parse_keys(keys_str):
    """Parse a key combo string like 'ctrl+c' or 'alt+tab' into list of (vk_code, is_modifier)."""
    parts = [p.strip().lower() for p in keys_str.split('+')]
    result = []
    for part in parts:
        vk = VK_MAP.get(part)
        if vk is None:
            # Try single character
            if len(part) == 1:
                vk = ord(part.upper())
            else:
                return None
        is_mod = part in MODIFIER_KEYS
        result.append((vk, is_mod))
    return result


def handle_keyboard_shortcut(request):
    """Handle keyboard_shortcut: send key combo via SendInput."""
    keys = request.get('keys', '')
    if not keys:
        return {"success": False, "error": "keys parameter is required"}

    parsed = _parse_keys(keys)
    if parsed is None:
        return {"success": False, "error": f"Unknown key in combo: {keys}"}

    inputs = []
    for vk, is_mod in parsed:
        # Key down
        down = INPUT()
        down.type = INPUT_MOUSE + 1  # INPUT_KEYBOARD = 1
        down.union.ki.wVk = vk
        down.union.ki.dwFlags = 0
        inputs.append(down)

    for vk, is_mod in reversed(parsed):
        # Key up (reverse order)
        up = INPUT()
        up.type = INPUT_MOUSE + 1
        up.union.ki.wVk = vk
        up.union.ki.dwFlags = KEYEVENTF_KEYUP
        inputs.append(up)

    arr = (INPUT * len(inputs))(*inputs)
    user32.SendInput(len(inputs), arr, ctypes.sizeof(INPUT))

    return {
        "success": True,
        "data": {
            "keys": keys,
            "method": "sendinput",
        },
    }


# ---------------------------------------------------------------------------
# Clipboard operations via Win32 API (ctypes — no PowerShell)
# ---------------------------------------------------------------------------
CF_UNICODETEXT = 13
GMEM_MOVEABLE = 0x0002

kernel32.GlobalAlloc.restype = ctypes.c_void_p
kernel32.GlobalAlloc.argtypes = [ctypes.c_uint, ctypes.c_size_t]
kernel32.GlobalLock.restype = ctypes.c_void_p
kernel32.GlobalLock.argtypes = [ctypes.c_void_p]
kernel32.GlobalUnlock.argtypes = [ctypes.c_void_p]
kernel32.GlobalSize.restype = ctypes.c_size_t
kernel32.GlobalSize.argtypes = [ctypes.c_void_p]

user32.OpenClipboard.argtypes = [wintypes.HWND]
user32.OpenClipboard.restype = wintypes.BOOL
user32.CloseClipboard.restype = wintypes.BOOL
user32.EmptyClipboard.restype = wintypes.BOOL
user32.SetClipboardData.argtypes = [ctypes.c_uint, ctypes.c_void_p]
user32.SetClipboardData.restype = ctypes.c_void_p
user32.GetClipboardData.argtypes = [ctypes.c_uint]
user32.GetClipboardData.restype = ctypes.c_void_p
user32.IsClipboardFormatAvailable.argtypes = [ctypes.c_uint]
user32.IsClipboardFormatAvailable.restype = wintypes.BOOL


def handle_clipboard_write(request):
    """Handle clipboard_write: write text to clipboard via Win32 API."""
    text = request.get('text', '')
    if not text:
        return {"success": True, "data": {"text": ""}}

    try:
        if not user32.OpenClipboard(0):
            return {"success": False, "error": "Failed to open clipboard"}

        try:
            user32.EmptyClipboard()

            # Encode text as UTF-16LE (Windows Unicode)
            encoded = text.encode('utf-16-le') + b'\x00\x00'
            size = len(encoded)

            h_mem = kernel32.GlobalAlloc(GMEM_MOVEABLE, size)
            if not h_mem:
                return {"success": False, "error": "GlobalAlloc failed"}

            p_mem = kernel32.GlobalLock(h_mem)
            if not p_mem:
                kernel32.GlobalFree(h_mem)
                return {"success": False, "error": "GlobalLock failed"}

            ctypes.memmove(p_mem, encoded, size)
            kernel32.GlobalUnlock(h_mem)

            result = user32.SetClipboardData(CF_UNICODETEXT, h_mem)
            if not result:
                kernel32.GlobalFree(h_mem)
                return {"success": False, "error": "SetClipboardData failed"}
        finally:
            user32.CloseClipboard()

        return {"success": True, "data": {"text": text}}
    except Exception as e:
        return {"success": False, "error": str(e)}


def handle_clipboard_read(request):
    """Handle clipboard_read: read text from clipboard via Win32 API."""
    try:
        if not user32.OpenClipboard(0):
            return {"success": False, "error": "Failed to open clipboard"}

        try:
            if not user32.IsClipboardFormatAvailable(CF_UNICODETEXT):
                return {"success": True, "data": {"text": ""}}

            h_mem = user32.GetClipboardData(CF_UNICODETEXT)
            if not h_mem:
                return {"success": True, "data": {"text": ""}}

            p_mem = kernel32.GlobalLock(h_mem)
            if not p_mem:
                return {"success": True, "data": {"text": ""}}

            try:
                # Read as null-terminated UTF-16LE string
                size = kernel32.GlobalSize(h_mem)
                raw = ctypes.string_at(p_mem, size)
                # Find null terminator
                text = raw.decode('utf-16-le', errors='replace')
                if '\x00' in text:
                    text = text[:text.index('\x00')]
            finally:
                kernel32.GlobalUnlock(h_mem)

            return {"success": True, "data": {"text": text}}
        finally:
            user32.CloseClipboard()
    except Exception as e:
        return {"success": False, "error": str(e)}


# ---------------------------------------------------------------------------
# Scroll via SendInput
# ---------------------------------------------------------------------------
def handle_scroll(request):
    """Handle scroll: mouse wheel via SendInput."""
    clicks = request.get('clicks')
    if not isinstance(clicks, int):
        return {"success": False, "error": "clicks must be an integer"}

    x = request.get('x')
    y = request.get('y')

    # If coords provided, move mouse there first
    if isinstance(x, (int, float)) and isinstance(y, (int, float)):
        screen_w = user32.GetSystemMetrics(SM_CXSCREEN)
        screen_h = user32.GetSystemMetrics(SM_CYSCREEN)
        abs_x = int(x * 65535 / max(screen_w - 1, 1))
        abs_y = int(y * 65535 / max(screen_h - 1, 1))
        move = INPUT()
        move.type = INPUT_MOUSE
        move.union.mi.dx = abs_x
        move.union.mi.dy = abs_y
        move.union.mi.dwFlags = MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK
        user32.SendInput(1, ctypes.byref(move), ctypes.sizeof(INPUT))

    # Scroll
    scroll_input = INPUT()
    scroll_input.type = INPUT_MOUSE
    scroll_input.union.mi.mouseData = clicks * WHEEL_DELTA
    scroll_input.union.mi.dwFlags = MOUSEEVENTF_WHEEL
    user32.SendInput(1, ctypes.byref(scroll_input), ctypes.sizeof(INPUT))

    return {
        "success": True,
        "data": {
            "clicks": clicks,
            "x": x,
            "y": y,
            "method": "sendinput",
        },
    }


# ---------------------------------------------------------------------------
# Right click via SendInput
# ---------------------------------------------------------------------------
def handle_right_click(request):
    """Handle right_click: right-click at coordinates or current position."""
    x = request.get('x')
    y = request.get('y')

    if isinstance(x, (int, float)) and isinstance(y, (int, float)):
        screen_w = user32.GetSystemMetrics(SM_CXSCREEN)
        screen_h = user32.GetSystemMetrics(SM_CYSCREEN)
        abs_x = int(x * 65535 / max(screen_w - 1, 1))
        abs_y = int(y * 65535 / max(screen_h - 1, 1))
        move = INPUT()
        move.type = INPUT_MOUSE
        move.union.mi.dx = abs_x
        move.union.mi.dy = abs_y
        move.union.mi.dwFlags = MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK
        user32.SendInput(1, ctypes.byref(move), ctypes.sizeof(INPUT))

    # Right down + up
    down = INPUT()
    down.type = INPUT_MOUSE
    down.union.mi.dwFlags = MOUSEEVENTF_RIGHTDOWN

    up = INPUT()
    up.type = INPUT_MOUSE
    up.union.mi.dwFlags = MOUSEEVENTF_RIGHTUP

    inputs = (INPUT * 2)(down, up)
    user32.SendInput(2, inputs, ctypes.sizeof(INPUT))

    return {
        "success": True,
        "data": {
            "x": x,
            "y": y,
            "method": "sendinput",
        },
    }


# ---------------------------------------------------------------------------
# Double click via SendInput
# ---------------------------------------------------------------------------
def handle_double_click(request):
    """Handle double_click: double-click at coordinates or current position."""
    x = request.get('x')
    y = request.get('y')

    if isinstance(x, (int, float)) and isinstance(y, (int, float)):
        screen_w = user32.GetSystemMetrics(SM_CXSCREEN)
        screen_h = user32.GetSystemMetrics(SM_CYSCREEN)
        abs_x = int(x * 65535 / max(screen_w - 1, 1))
        abs_y = int(y * 65535 / max(screen_h - 1, 1))
        move = INPUT()
        move.type = INPUT_MOUSE
        move.union.mi.dx = abs_x
        move.union.mi.dy = abs_y
        move.union.mi.dwFlags = MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK
        user32.SendInput(1, ctypes.byref(move), ctypes.sizeof(INPUT))

    # Two rapid left clicks
    inputs_list = []
    for _ in range(2):
        down = INPUT()
        down.type = INPUT_MOUSE
        down.union.mi.dwFlags = MOUSEEVENTF_LEFTDOWN
        inputs_list.append(down)
        up = INPUT()
        up.type = INPUT_MOUSE
        up.union.mi.dwFlags = MOUSEEVENTF_LEFTUP
        inputs_list.append(up)

    arr = (INPUT * len(inputs_list))(*inputs_list)
    user32.SendInput(len(inputs_list), arr, ctypes.sizeof(INPUT))

    return {
        "success": True,
        "data": {
            "x": x,
            "y": y,
            "method": "sendinput",
        },
    }


# ---------------------------------------------------------------------------
# Window management via Win32
# ---------------------------------------------------------------------------
SW_MINIMIZE = 6
SW_MAXIMIZE = 3
SW_RESTORE = 9
SW_SHOW = 5
SWP_NOMOVE = 0x0002
SWP_NOSIZE = 0x0001
HWND_TOPMOST = -1
HWND_NOTOPMOST = -2

user32.ShowWindow.argtypes = [wintypes.HWND, ctypes.c_int]
user32.ShowWindow.restype = wintypes.BOOL

user32.SetWindowPos.argtypes = [wintypes.HWND, wintypes.HWND, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_uint]
user32.SetWindowPos.restype = wintypes.BOOL

user32.SetForegroundWindow.argtypes = [wintypes.HWND]
user32.SetForegroundWindow.restype = wintypes.BOOL

user32.MoveWindow.argtypes = [wintypes.HWND, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, wintypes.BOOL]
user32.MoveWindow.restype = wintypes.BOOL

WM_CLOSE = 0x0010


def _find_window(title=None, hwnd=None):
    """Find a window by title (substring match) or hwnd."""
    if hwnd:
        return hwnd
    if not title:
        return None
    title_lower = title.lower()
    windows, _ = enumerate_windows()
    for w in windows:
        if title_lower in w['title'].lower():
            return w['hwnd']
    return None


def handle_window_manage(request):
    """Handle window_manage: minimize, maximize, restore, close, focus, move, resize."""
    action = request.get('action', '')
    hwnd_val = request.get('hwnd')
    title = request.get('title')

    target_hwnd = _find_window(title=title, hwnd=hwnd_val)
    if not target_hwnd:
        return {"success": False, "error": "Window not found (provide hwnd or title)"}

    try:
        if action == 'minimize':
            user32.ShowWindow(target_hwnd, SW_MINIMIZE)
        elif action == 'maximize':
            user32.ShowWindow(target_hwnd, SW_MAXIMIZE)
        elif action == 'restore':
            user32.ShowWindow(target_hwnd, SW_RESTORE)
        elif action == 'close':
            user32.PostMessageW(target_hwnd, WM_CLOSE, 0, 0)
        elif action == 'focus':
            user32.ShowWindow(target_hwnd, SW_RESTORE)
            user32.SetForegroundWindow(target_hwnd)
        elif action == 'move':
            x = request.get('x', 0)
            y = request.get('y', 0)
            # Get current size
            rect = wintypes.RECT()
            user32.GetWindowRect(target_hwnd, ctypes.byref(rect))
            w = rect.right - rect.left
            h = rect.bottom - rect.top
            user32.MoveWindow(target_hwnd, int(x), int(y), w, h, True)
        elif action == 'resize':
            w = request.get('width', 800)
            h = request.get('height', 600)
            rect = wintypes.RECT()
            user32.GetWindowRect(target_hwnd, ctypes.byref(rect))
            x = rect.left
            y = rect.top
            user32.MoveWindow(target_hwnd, x, y, int(w), int(h), True)
        else:
            return {"success": False, "error": f"Unknown action: {action}"}

        return {
            "success": True,
            "data": {
                "action": action,
                "hwnd": target_hwnd,
                "title": title,
                "success": True,
            },
        }
    except Exception as e:
        return {"success": False, "error": str(e)}


# ---------------------------------------------------------------------------
# Fast window list (no UIA, no screenshot — ~100ms)
# ---------------------------------------------------------------------------
def handle_window_list(request):
    """Return only the window list and active HWND. No UIA tree, no screenshot."""
    windows, active_hwnd = enumerate_windows()
    return {
        "success": True,
        "windows": windows,
        "activeHwnd": active_hwnd,
        "tree": None,
        "screenshot": None,
    }


# ---------------------------------------------------------------------------
# Main request handler
# ---------------------------------------------------------------------------
def handle_get_state(request):
    """Handle a get_state request and return observation.
    
    If screenshot_only=True, skip UIA tree extraction for fast capture.
    """
    _t0 = time.time()
    max_nodes = request.get("maxTreeNodes", 500)
    max_depth = request.get("maxTreeDepth", 8)
    max_screenshot_w = request.get("screenshotMaxWidth", 1280)
    max_screenshot_h = request.get("screenshotMaxHeight", 720)
    screenshot_only = request.get("screenshotOnly", False)

    # Enumerate windows
    windows, active_hwnd = enumerate_windows()
    print(f"[OPERO COMPANION] get_state enumerate_windows: {(time.time() - _t0)*1000:.0f}ms  windows={len(windows)}", file=sys.stderr)

    # Find active window info
    active_window = None
    for w in windows:
        if w["hwnd"] == active_hwnd:
            active_window = w
            break

    # Get accessibility tree (skip if screenshot_only)
    tree, focused = None, None
    if not screenshot_only:
        tree, focused = _get_uia_tree(max_nodes, max_depth)
        print(f"[OPERO COMPANION] get_state uia_tree: {(time.time() - _t0)*1000:.0f}ms  hasTree={tree is not None}", file=sys.stderr)

    # Capture screenshot
    screenshot_b64 = None
    screenshot_w = 0
    screenshot_h = 0
    try:
        screenshot_b64, screenshot_w, screenshot_h = capture_screenshot(
            max_screenshot_w, max_screenshot_h
        )
        print(f"[OPERO COMPANION] get_state screenshot: {(time.time() - _t0)*1000:.0f}ms  w={screenshot_w}", file=sys.stderr)
    except Exception:
        pass

    print(f"[OPERO COMPANION] get_state TOTAL: {(time.time() - _t0)*1000:.0f}ms", file=sys.stderr)

    return {
        "success": True,
        "data": {
            "activeWindow": active_window,
            "windowList": windows,
            "accessibilityTree": tree,
            "focusedElement": focused,
            "screenshot": screenshot_b64,
            "screenshotWidth": screenshot_w,
            "screenshotHeight": screenshot_h,
            "timestamp": int(time.time() * 1000),
        },
    }


# ---------------------------------------------------------------------------
# Threaded stdout writer — prevents blocking when Node.js hasn't read the
# previous response yet (large base64 screenshots fill the pipe buffer).
# ---------------------------------------------------------------------------
_write_queue = queue.Queue()

def _writer_thread():
    """Background thread that drains the write queue to stdout."""
    while True:
        data = _write_queue.get()
        if data is None:
            break
        try:
            sys.stdout.write(data)
            sys.stdout.flush()
        except (BrokenPipeError, OSError):
            break

def _start_writer():
    t = threading.Thread(target=_writer_thread, daemon=True)
    t.start()
    return t

def _enqueue_response(response):
    """Put a JSON response string into the write queue (non-blocking)."""
    _write_queue.put(json.dumps(response) + "\n")

# ---------------------------------------------------------------------------
# Main loop — JSON lines over stdin/stdout
# ---------------------------------------------------------------------------
def main():
    """Read JSON requests from stdin, write responses to stdout via background thread."""
    _writer_thread_handle = _start_writer()
    print("[OPERO COMPANION] companion ready, waiting for commands...", file=sys.stderr)
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            request = json.loads(line)
        except json.JSONDecodeError as e:
            response = {"success": False, "error": f"Invalid JSON: {e}"}
        else:
            command = request.get("command")
            _cmd_t0 = time.time()
            print(f"[OPERO COMPANION] command received: {command}", file=sys.stderr)
            if command == "window_list":
                try:
                    response = handle_window_list(request)
                except Exception as e:
                    response = {"success": False, "error": str(e)}
            elif command == "get_state":
                try:
                    response = handle_get_state(request)
                except Exception as e:
                    response = {"success": False, "error": str(e)}
            elif command == "click":
                try:
                    response = handle_click(request)
                except Exception as e:
                    response = {"success": False, "error": str(e)}
            elif command == "type_text":
                try:
                    response = handle_type_text(request)
                except Exception as e:
                    response = {"success": False, "error": str(e)}
            elif command == "keyboard_shortcut":
                try:
                    response = handle_keyboard_shortcut(request)
                except Exception as e:
                    response = {"success": False, "error": str(e)}
            elif command == "clipboard_read":
                try:
                    response = handle_clipboard_read(request)
                except Exception as e:
                    response = {"success": False, "error": str(e)}
            elif command == "clipboard_write":
                try:
                    response = handle_clipboard_write(request)
                except Exception as e:
                    response = {"success": False, "error": str(e)}
            elif command == "scroll":
                try:
                    response = handle_scroll(request)
                except Exception as e:
                    response = {"success": False, "error": str(e)}
            elif command == "right_click":
                try:
                    response = handle_right_click(request)
                except Exception as e:
                    response = {"success": False, "error": str(e)}
            elif command == "double_click":
                try:
                    response = handle_double_click(request)
                except Exception as e:
                    response = {"success": False, "error": str(e)}
            elif command == "window_manage":
                try:
                    response = handle_window_manage(request)
                except Exception as e:
                    response = {"success": False, "error": str(e)}
            else:
                response = {"success": False, "error": f"Unknown command: {command}"}
            print(f"[OPERO COMPANION] command done: {command} elapsed={(time.time() - _cmd_t0)*1000:.0f}ms success={response.get('success', False)}", file=sys.stderr)

        try:
            _enqueue_response(response)
        except (BrokenPipeError, OSError):
            break


if __name__ == "__main__":
    main()
