"""Windows固有の情報(アイコン、種類名、ドライブ、特殊フォルダ)。Windows以外ではNoneや空を返す"""
import ctypes
import os
import struct
import sys
import time
import uuid

IS_WINDOWS = sys.platform.startswith("win")

if IS_WINDOWS:
    from ctypes import wintypes

    _ole32 = ctypes.WinDLL("ole32")
    _shell32 = ctypes.WinDLL("shell32")
    _gdi32 = ctypes.WinDLL("gdi32")
    _user32 = ctypes.WinDLL("user32")
    _kernel32 = ctypes.WinDLL("kernel32")

    class GUID(ctypes.Structure):
        _fields_ = [("b", ctypes.c_ubyte * 16)]

        def __init__(self, text):
            super().__init__()
            self.b[:] = uuid.UUID(text).bytes_le

    class SIZE(ctypes.Structure):
        _fields_ = [("cx", wintypes.LONG), ("cy", wintypes.LONG)]

    class BITMAP(ctypes.Structure):
        _fields_ = [
            ("bmType", wintypes.LONG), ("bmWidth", wintypes.LONG), ("bmHeight", wintypes.LONG),
            ("bmWidthBytes", wintypes.LONG), ("bmPlanes", wintypes.WORD),
            ("bmBitsPixel", wintypes.WORD), ("bmBits", ctypes.c_void_p),
        ]

    class BITMAPINFOHEADER(ctypes.Structure):
        _fields_ = [
            ("biSize", wintypes.DWORD), ("biWidth", wintypes.LONG), ("biHeight", wintypes.LONG),
            ("biPlanes", wintypes.WORD), ("biBitCount", wintypes.WORD),
            ("biCompression", wintypes.DWORD), ("biSizeImage", wintypes.DWORD),
            ("biXPelsPerMeter", wintypes.LONG), ("biYPelsPerMeter", wintypes.LONG),
            ("biClrUsed", wintypes.DWORD), ("biClrImportant", wintypes.DWORD),
        ]

    class SHFILEINFOW(ctypes.Structure):
        _fields_ = [
            ("hIcon", wintypes.HICON), ("iIcon", ctypes.c_int), ("dwAttributes", wintypes.DWORD),
            ("szDisplayName", wintypes.WCHAR * 260), ("szTypeName", wintypes.WCHAR * 80),
        ]

    _ole32.CoInitializeEx.argtypes = [ctypes.c_void_p, wintypes.DWORD]
    _shell32.SHCreateItemFromParsingName.argtypes = [
        wintypes.LPCWSTR, ctypes.c_void_p, ctypes.POINTER(GUID), ctypes.POINTER(ctypes.c_void_p)]
    _shell32.SHCreateItemFromParsingName.restype = ctypes.c_long
    _shell32.SHGetFileInfoW.argtypes = [
        wintypes.LPCWSTR, wintypes.DWORD, ctypes.POINTER(SHFILEINFOW), wintypes.UINT, wintypes.UINT]
    _shell32.SHGetFileInfoW.restype = ctypes.c_size_t
    _gdi32.GetObjectW.argtypes = [wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p]
    _gdi32.GetDIBits.argtypes = [
        wintypes.HDC, wintypes.HBITMAP, wintypes.UINT, wintypes.UINT,
        ctypes.c_void_p, ctypes.c_void_p, wintypes.UINT]
    _gdi32.DeleteObject.argtypes = [wintypes.HANDLE]
    _user32.GetDC.argtypes = [wintypes.HWND]
    _user32.GetDC.restype = wintypes.HDC
    _user32.ReleaseDC.argtypes = [wintypes.HWND, wintypes.HDC]


def icon_image(path: str, size: int):
    """エクスプローラーと同じアイコンをPILの画像で返す。取れなければNone"""
    if not IS_WINDOWS:
        return None
    from PIL import Image

    initialized = _ole32.CoInitializeEx(None, 2) >= 0  # COINIT_APARTMENTTHREADED
    factory = ctypes.c_void_p()
    bitmap = wintypes.HBITMAP()
    try:
        iid = GUID("bcc18b79-ba16-442f-80c4-8a59c30c463b")  # IShellItemImageFactory
        path = os.path.normpath(path)
        if _shell32.SHCreateItemFromParsingName(path, None, ctypes.byref(iid), ctypes.byref(factory)) < 0:
            return None
        vtable = ctypes.cast(factory, ctypes.POINTER(ctypes.POINTER(ctypes.c_void_p))).contents
        get_image = ctypes.WINFUNCTYPE(
            ctypes.c_long, ctypes.c_void_p, SIZE, ctypes.c_int, ctypes.POINTER(wintypes.HBITMAP)
        )(vtable[3])
        if get_image(factory, SIZE(size, size), 0x4, ctypes.byref(bitmap)) < 0:  # SIIGBF_ICONONLY
            return None

        info = BITMAP()
        if not _gdi32.GetObjectW(bitmap, ctypes.sizeof(info), ctypes.byref(info)):
            return None
        width, height = info.bmWidth, abs(info.bmHeight)
        header = BITMAPINFOHEADER(ctypes.sizeof(BITMAPINFOHEADER), width, -height, 1, 32)
        buffer = ctypes.create_string_buffer(width * height * 4)
        dc = _user32.GetDC(None)
        try:
            if not _gdi32.GetDIBits(dc, bitmap, 0, height, buffer, ctypes.byref(header), 0):
                return None
        finally:
            _user32.ReleaseDC(None, dc)
        image = Image.frombuffer("RGBa", (width, height), buffer.raw, "raw", "BGRa", 0, 1)
        image = image.convert("RGBA")
        if image.getchannel("A").getextrema()[1] == 0:  # 透明度を持たないアイコン
            image = Image.frombuffer("RGB", (width, height), buffer.raw, "raw", "BGRX", 0, 1).convert("RGBA")
        return image
    finally:
        if bitmap:
            _gdi32.DeleteObject(bitmap)
        if factory:
            vtable = ctypes.cast(factory, ctypes.POINTER(ctypes.POINTER(ctypes.c_void_p))).contents
            ctypes.WINFUNCTYPE(ctypes.c_ulong, ctypes.c_void_p)(vtable[2])(factory)  # Release
        if initialized:
            _ole32.CoUninitialize()


_type_names = {}


def type_name(name: str, is_dir: bool) -> str:
    """エクスプローラーの「種類」にあたる名前"""
    ext = "" if is_dir else os.path.splitext(name)[1].lower()
    key = (is_dir, ext)
    if key not in _type_names:
        _type_names[key] = _lookup_type_name(ext, is_dir)
    return _type_names[key]


def _lookup_type_name(ext: str, is_dir: bool) -> str:
    if IS_WINDOWS:
        info = SHFILEINFOW()
        # 実在のファイルを読まずに、拡張子と属性だけで調べる
        attributes = 0x10 if is_dir else 0x80
        flags = 0x400 | 0x10  # SHGFI_TYPENAME | SHGFI_USEFILEATTRIBUTES
        if _shell32.SHGetFileInfoW("x" + ext, attributes, ctypes.byref(info), ctypes.sizeof(info), flags):
            if info.szTypeName:
                return info.szTypeName
    if is_dir:
        return "ファイル フォルダー"
    return f"{ext[1:].upper()} ファイル" if ext else "ファイル"


def known_folders():
    """サイドバーに出す (キー, 表示名, パス) の一覧。存在するものだけ"""
    home = os.path.expanduser("~")
    items = [("home", "ホーム", home)]
    defaults = [
        ("desktop", "デスクトップ", "Desktop", "FOLDERID_Desktop"),
        ("downloads", "ダウンロード", "Downloads", "FOLDERID_Downloads"),
        ("documents", "ドキュメント", "Documents", "FOLDERID_Documents"),
        ("pictures", "ピクチャ", "Pictures", "FOLDERID_Pictures"),
        ("music", "ミュージック", "Music", "FOLDERID_Music"),
        ("videos", "ビデオ", "Videos", "FOLDERID_Videos"),
    ]
    for key, label, fallback, folder_id in defaults:
        path = os.path.join(home, fallback)
        if IS_WINDOWS:
            try:  # OneDriveなどへ移されている場合も、実際の場所を使う
                from win32com.shell import shell, shellcon
                path = shell.SHGetKnownFolderPath(getattr(shellcon, folder_id))
            except Exception:
                pass
        items.append((key, label, path))
    onedrive = os.environ.get("OneDrive")
    if onedrive:
        items.append(("cloud", "OneDrive", onedrive))
    return [item for item in items if os.path.isdir(item[2])]


def drives():
    """(表示名, パス) の一覧"""
    if not IS_WINDOWS:
        return [("ルート", "/")]
    result = []
    mask = _kernel32.GetLogicalDrives()
    for i in range(26):
        if not mask & (1 << i):
            continue
        letter = chr(ord("A") + i)
        root = f"{letter}:\\"
        kind = _kernel32.GetDriveTypeW(root)
        label = ""
        # ネットワークや空のドライブは、名前の問い合わせで固まることがあるので固定のディスクだけ調べる
        if kind == 3:
            buffer = ctypes.create_unicode_buffer(261)
            if _kernel32.GetVolumeInformationW(root, buffer, len(buffer), None, None, None, None, 0):
                label = buffer.value
        default = {2: "USB ドライブ", 3: "ローカル ディスク", 4: "ネットワーク ドライブ", 5: "CD ドライブ"}
        result.append((f"{label or default.get(kind, 'ドライブ')} ({letter}:)", root))
    return result


# ---------- ファイルのクリップボード(エクスプローラーと共通) ----------

_memory_clipboard = {"paths": [], "mode": None}  # Windows以外ではアプリ内だけで保持する
_DROPEFFECT_MOVE = 2
_DROPEFFECT_COPY = 5  # エクスプローラーがコピーのときに入れる値


def _open_clipboard():
    """ほかのアプリが使っている瞬間は開けないので、少し待ってやり直す"""
    import pywintypes
    import win32clipboard

    for attempt in range(10):
        try:
            win32clipboard.OpenClipboard()
            return
        except pywintypes.error:
            if attempt == 9:
                raise OSError("クリップボードを開けませんでした")
            time.sleep(0.05)


def set_file_clipboard(paths, mode):
    """mode は "copy" か "cut"。paths が空ならクリップボードを空にする"""
    if not IS_WINDOWS:
        _memory_clipboard.update(paths=list(paths), mode=mode if paths else None)
        return
    import win32clipboard
    import win32con

    _open_clipboard()
    try:
        win32clipboard.EmptyClipboard()
        if paths:
            # DROPFILES構造体(20バイト)のあとに、NUL区切りのパスを並べる
            names = "\0".join(os.path.normpath(p) for p in paths) + "\0\0"
            header = struct.pack("<IiiII", 20, 0, 0, 0, 1)
            win32clipboard.SetClipboardData(win32con.CF_HDROP, header + names.encode("utf-16-le"))
            effect = win32clipboard.RegisterClipboardFormat("Preferred DropEffect")
            value = _DROPEFFECT_MOVE if mode == "cut" else _DROPEFFECT_COPY
            win32clipboard.SetClipboardData(effect, struct.pack("<I", value))
    finally:
        win32clipboard.CloseClipboard()


def get_file_clipboard():
    """クリップボードにあるファイル。無ければ paths は空"""
    if not IS_WINDOWS:
        return dict(_memory_clipboard)
    import win32clipboard
    import win32con

    _open_clipboard()
    try:
        if not win32clipboard.IsClipboardFormatAvailable(win32con.CF_HDROP):
            return {"paths": [], "mode": None}
        paths = list(win32clipboard.GetClipboardData(win32con.CF_HDROP))
        mode = "copy"
        effect = win32clipboard.RegisterClipboardFormat("Preferred DropEffect")
        if win32clipboard.IsClipboardFormatAvailable(effect):
            data = win32clipboard.GetClipboardData(effect)
            if struct.unpack("<I", bytes(data[:4]))[0] & _DROPEFFECT_MOVE:
                mode = "cut"
        return {"paths": paths, "mode": mode}
    finally:
        win32clipboard.CloseClipboard()
