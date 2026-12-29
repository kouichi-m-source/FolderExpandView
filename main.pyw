import os
import sys
import time
import traceback

import webview

import drop
import state
from api import Api

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
FRONTEND_DIR = os.path.join(BASE_DIR, "frontend")
ERROR_LOG = os.path.join(state.data_dir(), "error.log")


def clean_path(path: str) -> str:
    """ドライブ直下("C:\\")は、引用符の解釈で末尾が " になって届くので直す"""
    path = path.rstrip('"')
    return path + "\\" if path.endswith(":") else path


def smoke_test(result_path: str):
    """ビルドしたexeが動くかを自動で確かめる(GitHub Actions用)"""
    import tempfile

    result = "NG"
    window = None

    def check():
        nonlocal result
        try:
            import cv2  # noqa: F401
            import send2trash  # noqa: F401
            from PIL import Image
            from win32com.shell import shell  # noqa: F401

            with tempfile.TemporaryDirectory() as tmp:
                png = os.path.join(tmp, "a.png")
                Image.new("RGB", (10, 10)).save(png)
                assert Api().get_thumbnail(png)["ok"], "サムネイルを作れません"
                assert Api().get_icon(png)["ok"], "アイコンを取得できません"
                assert Api().list_places()["drives"], "ドライブを取得できません"
            assert window.events.loaded.wait(60), "画面を読み込めません"
            # 画面からPythonを呼べるところまで確かめる
            for _ in range(60):
                if window.evaluate_js("!!(window.pywebview && window.pywebview.api.list_dir)"):
                    result = "OK"
                    break
                time.sleep(0.5)
        except Exception:
            result = traceback.format_exc()
        finally:
            window.destroy()

    window = webview.create_window(
        "smoke test", os.path.join(FRONTEND_DIR, "index.html"), js_api=Api()
    )
    webview.start(check)
    with open(result_path, "w", encoding="utf-8") as f:
        f.write(result)


def main():
    # Explorerの右クリックメニュー等からフォルダパスが渡された場合に受け取る
    startup_path = clean_path(sys.argv[1]) if len(sys.argv) > 1 else None
    api = Api(startup_path=startup_path)
    title = "フォルダ展開ビュー"
    if not api.can_save:
        title += "(このウィンドウのタブは保存されません)"
    window = webview.create_window(
        title,
        os.path.join(FRONTEND_DIR, "index.html"),
        js_api=api,
        width=1000,
        height=680,
        min_size=(600, 400),
    )
    drop.bind(window)
    webview.start()


if __name__ == "__main__":
    try:
        if len(sys.argv) == 3 and sys.argv[1] == "--smoke-test":
            smoke_test(sys.argv[2])
        else:
            main()
    except Exception:
        # .pywはコンソールが無く例外が見えないため、ファイルに残す
        os.makedirs(os.path.dirname(ERROR_LOG), exist_ok=True)
        with open(ERROR_LOG, "w", encoding="utf-8") as f:
            f.write(traceback.format_exc())
