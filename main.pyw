import os
import sys
import traceback

import webview

from api import Api

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
FRONTEND_DIR = os.path.join(BASE_DIR, "frontend")
ERROR_LOG = os.path.join(BASE_DIR, "error.log")


def main():
    # Explorerの右クリックメニュー等からフォルダパスが渡された場合に受け取る
    startup_path = sys.argv[1] if len(sys.argv) > 1 else None
    api = Api(startup_path=startup_path)
    title = "フォルダブラウザ"
    if not api.can_save:
        title += "(このウィンドウのタブは保存されません)"
    webview.create_window(
        title,
        os.path.join(FRONTEND_DIR, "index.html"),
        js_api=api,
        width=1000,
        height=680,
        min_size=(600, 400),
    )
    webview.start()


if __name__ == "__main__":
    try:
        main()
    except Exception:
        # .pywはコンソールが無く例外が見えないため、ファイルに残す
        with open(ERROR_LOG, "w", encoding="utf-8") as f:
            f.write(traceback.format_exc())
