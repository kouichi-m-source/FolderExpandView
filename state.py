import json
import os
import threading

SESSION_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "session.json")

_save_lock = threading.Lock()


def acquire():
    """セッションを保存する権利を取る。取れたらファイルを返し、他のウィンドウが持っていればNone

    返したファイルを開いている間だけ有効。アプリが終了すると自動で解放される。
    """
    path = os.path.join(os.path.dirname(SESSION_FILE), "session.lock")
    try:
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
    if not os.path.exists(SESSION_FILE):
        return None
    try:
        with open(SESSION_FILE, "r", encoding="utf-8") as f:
            return json.load(f)
    except (OSError, json.JSONDecodeError):
        return None


def save(data):
    """セッションをJSONとして保存する(書き込み途中で壊れないよう、別ファイルに書いて置き換える)"""
    tmp = SESSION_FILE + ".tmp"
    try:
        with _save_lock:
            with open(tmp, "w", encoding="utf-8") as f:
                json.dump(data, f, ensure_ascii=False, indent=2)
            os.replace(tmp, SESSION_FILE)
        return True
    except OSError:
        return False
