"""アプリからエクスプローラーやデスクトップへファイルをドラッグする(試作)

WebViewの標準のドラッグではファイルを外へ渡せないので、pywebviewの土台の
WinFormsウィンドウから、WindowsのDoDragDropを呼ぶ。
"""
import ctypes
import datetime
import os
import sys
import threading
import time
import traceback

import state

IS_WINDOWS = sys.platform.startswith("win")


def _button_down():
    """マウスのボタンがまだ押されているか(左右を入れ替えた設定にも対応)"""
    get = ctypes.windll.user32.GetAsyncKeyState
    return bool((get(0x01) | get(0x02)) & 0x8000)


def _log(text):
    """試作の確認用。実機でうまくいかないときに原因を追えるようにする"""
    try:
        os.makedirs(state.data_dir(), exist_ok=True)
        with open(os.path.join(state.data_dir(), "drag.log"), "a", encoding="utf-8") as f:
            f.write(f"{datetime.datetime.now():%Y-%m-%d %H:%M:%S} {text}\n")
    except OSError:
        pass


def start_drag(form, paths):
    """ドラッグを始めて、終わるまで待つ。画面とは別のスレッドから呼ぶこと"""
    from System import Action, Array, String
    from System.Windows.Forms import DataFormats, DataObject, DragDropEffects

    paths = [os.path.normpath(p) for p in paths if os.path.exists(p)]
    if not paths:
        return {"ok": False, "error": "ドラッグするファイルが見つかりません"}

    done = threading.Event()
    result = {}

    def run():
        try:
            if not _button_down():  # 始める前に指を離していたら、何もしない
                _log("開始前にボタンが離された")
                result.update(ok=True, effect="none")
                return
            data = DataObject()
            data.SetData(DataFormats.FileDrop, Array[String](paths))
            allowed = DragDropEffects.Copy | DragDropEffects.Move | DragDropEffects.Link
            started = time.monotonic()
            effect = form.DoDragDrop(data, allowed)  # ドロップか中止まで戻らない
            _log(f"{len(paths)}件 結果={int(effect)} {time.monotonic() - started:.2f}秒")
            result.update(ok=True, effect=int(effect))
        except Exception as e:
            _log(traceback.format_exc())
            result.update(ok=False, error=str(e))
        finally:
            done.set()

    form.BeginInvoke(Action(run))  # DoDragDropは画面のスレッドで呼ぶ必要がある
    done.wait()
    return result
