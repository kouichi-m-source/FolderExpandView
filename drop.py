"""エクスプローラーやデスクトップから画面へドロップされたファイルを受け取る"""
import json
import urllib.parse


class QuotedPaths(list):
    """pywebviewが受け取ったパスを、壊れないように預かる

    pywebview 6.2.1は、照合のときに名前とパスをURLデコードする。そのままだと
    「%20」などを含む名前が別のパスに化けるので、先にエンコードしておく。
    """

    def __iadd__(self, files):
        self.extend((urllib.parse.quote(name), urllib.parse.quote(path)) for name, path in files)
        return self


def dropped_paths(event):
    """ドロップされたファイルのパス。1件でも分からなければNone(一部だけを動かさない)"""
    paths = [f.get("pywebviewFullPath") for f in event["dataTransfer"]["files"]]
    return paths if all(paths) else None


def bind(window):
    """画面の読み込み後に、ドロップの受け取りを登録する"""
    from webview.dom import DOMEventHandler, _dnd_state

    _dnd_state["paths"] = QuotedPaths()

    def on_drop(event):
        if not (event.get("dataTransfer") or {}).get("files"):
            return  # アプリ内のドラッグ
        paths = dropped_paths(event)
        _dnd_state["paths"].clear()  # 残りが次のドロップに混ざらないようにする
        window.run_js(f"receiveDrop({json.dumps(paths)})")

    def register():
        window.dom.document.events.drop += DOMEventHandler(on_drop, True, False)

    window.events.loaded += register
