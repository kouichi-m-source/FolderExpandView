import json
import os

SESSION_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "session.json")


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
    """セッションをJSONとして保存する"""
    try:
        with open(SESSION_FILE, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, indent=2)
        return True
    except OSError:
        return False
