import json
import os
import threading

APP_DIR = os.path.dirname(os.path.abspath(__file__))


def data_dir() -> str:
    """セッションやエラーログの保存先。Windowsでは %LOCALAPPDATA%\\FolderExpandView"""
    base = os.environ.get("LOCALAPPDATA")
    return os.path.join(base, "FolderExpandView") if base else APP_DIR


SESSION_FILE = os.path.join(data_dir(), "session.json")
# 以前の版はアプリと同じ場所に保存していた。新しい保存先にまだ無いときだけ読む
OLD_SESSION_FILE = os.path.join(APP_DIR, "session.json")

_save_lock = threading.Lock()


def acquire():
    """セッションを保存する権利を取る。取れたらファイルを返し、他のウィンドウが持っていればNone

    返したファイルを開いている間だけ有効。アプリが終了すると自動で解放される。
    """
    path = os.path.join(os.path.dirname(SESSION_FILE), "session.lock")
    try:
        os.makedirs(os.path.dirname(path), exist_ok=True)
        f = open(path, "a")
    except OSError:
        return None
    try:
        if os.name == "nt":
            import msvcrt
            f.seek(0)
            msvcrt.locking(f.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl
            fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        f.close()
        return None
    return f


def load():
    """保存済みセッションを読み込む。無ければNoneを返す"""
    path = SESSION_FILE if os.path.exists(SESSION_FILE) else OLD_SESSION_FILE
    if not os.path.exists(path):
        return None
    try:
        with open(path, "r", encoding="utf-8") as f:
            return json.load(f)
    except (OSError, json.JSONDecodeError):
        return None


def save(data):
    """セッションをJSONとして保存する(書き込み途中で壊れないよう、別ファイルに書いて置き換える)"""
    tmp = SESSION_FILE + ".tmp"
    try:
        with _save_lock:
            os.makedirs(os.path.dirname(SESSION_FILE), exist_ok=True)
            with open(tmp, "w", encoding="utf-8") as f:
                json.dump(data, f, ensure_ascii=False, indent=2)
            os.replace(tmp, SESSION_FILE)
        return True
    except OSError:
        return False
