import datetime
import os
import shutil
import subprocess
import sys

import dragout
import state
import winshell


# 拡張子ごとにどのアイコン種別として扱うかの簡易分類
IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".gif", ".bmp", ".webp"}
VIDEO_EXTS = {".mp4", ".mov", ".avi", ".mkv", ".wmv", ".webm", ".m4v"}
DOC_EXTS = {".doc", ".docx"}
SHEET_EXTS = {".xls", ".xlsx", ".csv"}
PDF_EXTS = {".pdf"}


def classify(path: str, is_dir: bool) -> str:
    """アイコン種別を返す (folder / image / video / doc / sheet / pdf / file)"""
    if is_dir:
        return "folder"
    ext = os.path.splitext(path)[1].lower()
    if ext in IMAGE_EXTS:
        return "image"
    if ext in VIDEO_EXTS:
        return "video"
    if ext in DOC_EXTS:
        return "doc"
    if ext in SHEET_EXTS:
        return "sheet"
    if ext in PDF_EXTS:
        return "pdf"
    return "file"

# Windowsでファイル名に使えない文字と名前
INVALID_CHARS = set('\\/:*?"<>|')
RESERVED_NAMES = {"CON", "PRN", "AUX", "NUL"} | {
    f"{p}{i}" for p in ("COM", "LPT") for i in range(1, 10)
}


def check_name(name: str):
    """名前に問題があれば理由を返す。問題なければNone"""
    if not name or name in (".", ".."):
        return "この名前は使えません"
    if any(c in INVALID_CHARS or ord(c) < 32 for c in name):
        return '名前に次の文字は使えません: \\ / : * ? " < > |'
    if name != name.rstrip(" ."):
        return "名前の末尾に空白やピリオドは使えません"
    if name.split(".")[0].strip().upper() in RESERVED_NAMES:
        return "Windowsで予約されている名前は使えません"
    return None


def is_inside(child: str, parent: str) -> bool:
    """childがparent自身か、その中にあるか"""
    child = os.path.normcase(os.path.realpath(child))
    parent = os.path.normcase(os.path.realpath(parent))
    try:
        return os.path.commonpath([child, parent]) == parent
    except ValueError:  # 別のドライブ
        return False


class Api:
    """JS側から window.pywebview.api.xxx() で呼び出される窓口"""

    def __init__(self, startup_path: str = None):
        # Explorerの右クリックメニュー等から渡された、最初に開くフォルダパス
        self.startup_path = startup_path
        # 複数のウィンドウがsession.jsonを上書きし合わないよう、最初のウィンドウだけが保存する
        self._session_lock = state.acquire()
        self.can_save = self._session_lock is not None

    def list_dir(self, path: str):
        """指定フォルダ直下の一覧を返す"""
        try:
            entries = []
            with os.scandir(path) as it:
                for entry in it:
                    try:
                        is_dir = entry.is_dir()
                        stat = entry.stat()
                    except OSError:
                        # アクセス権限等で判定できないものはスキップ
                        continue
                    entries.append({
                        "name": entry.name,
                        "path": entry.path,
                        "is_dir": is_dir,
                        "kind": classify(entry.path, is_dir),
                        "type": winshell.type_name(entry.name, is_dir),
                        "mtime": stat.st_mtime,
                        "size": None if is_dir else stat.st_size,
                        "modified": datetime.datetime.fromtimestamp(
                            stat.st_mtime
                        ).strftime("%Y/%m/%d %H:%M"),
                    })
            # フォルダを先に、その後ファイルを名前順に
            entries.sort(key=lambda e: (not e["is_dir"], e["name"].lower()))
            return {"ok": True, "path": path, "entries": entries}
        except FileNotFoundError:
            return {"ok": False, "error": "フォルダが見つかりません"}
        except PermissionError:
            return {"ok": False, "error": "アクセス権限がありません"}
        except OSError as e:
            return {"ok": False, "error": str(e)}

    def list_places(self):
        """サイドバーの項目(よく使うフォルダとドライブ)を返す"""
        return {
            "folders": [{"key": k, "name": n, "path": p} for k, n, p in winshell.known_folders()],
            "drives": [{"name": n, "path": p} for n, p in winshell.drives()],
        }

    def list_subfolders(self, path: str):
        """サイドバーの木構造用。隠しフォルダを除いたサブフォルダを返す"""
        folders = []
        try:
            with os.scandir(path) as it:
                for entry in it:
                    try:
                        if not entry.is_dir():
                            continue
                        # Windowsの隠し属性(2)とシステム属性(4)
                        attributes = getattr(entry.stat(follow_symlinks=False), "st_file_attributes", 0)
                        if attributes & 6 or entry.name.startswith("."):
                            continue
                    except OSError:
                        continue
                    folders.append({"name": entry.name, "path": entry.path})
        except OSError as e:
            return {"ok": False, "error": str(e)}
        folders.sort(key=lambda f: f["name"].lower())
        return {"ok": True, "folders": folders}

    def get_icon(self, path: str, size: int = 96):
        """エクスプローラーと同じアイコンをbase64 PNGとして返す"""
        import base64
        import io

        try:
            image = winshell.icon_image(path, size)
            if image is None:
                return {"ok": False}
            buf = io.BytesIO()
            image.save(buf, format="PNG")
            data = base64.b64encode(buf.getvalue()).decode("ascii")
            return {"ok": True, "data": f"data:image/png;base64,{data}"}
        except Exception as e:  # アイコンが取れなくても一覧は使えるようにする
            return {"ok": False, "error": str(e)}

    def open_path(self, path: str):
        """既定のアプリでファイル/フォルダを開く"""
        try:
            if sys.platform.startswith("win"):
                os.startfile(path)  # type: ignore[attr-defined]
            elif sys.platform == "darwin":
                subprocess.run(["open", path], check=False)
            else:
                subprocess.run(["xdg-open", path], check=False)
            return {"ok": True}
        except OSError as e:
            return {"ok": False, "error": str(e)}

    def pick_folder(self):
        """フォルダ選択ダイアログを開き、選ばれたパスを返す"""
        import webview
        result = webview.windows[0].create_file_dialog(webview.FOLDER_DIALOG)
        if result:
            return {"ok": True, "path": result[0]}
        return {"ok": False}

    def load_session(self):
        """前回保存されたタブ・展開状態を読み込む"""
        data = state.load()
        if data is None:
            return {"ok": False}
        return {"ok": True, "data": data}

    def save_session(self, data):
        """現在のタブ・展開状態を保存する"""
        ok = self.can_save and state.save(data)
        return {"ok": ok}

    def get_parent(self, path: str):
        """親フォルダのパスを返す(ドライブ直下等でこれ以上上がれない場合はok:False)"""
        normalized = os.path.normpath(path)
        parent = os.path.dirname(normalized)
        if not parent or parent == normalized:
            return {"ok": False}
        return {"ok": True, "path": parent}

    def get_thumbnail(self, path: str, size: int = 96):
        """画像/動画ファイルのサムネイルをbase64 PNGとして返す"""
        import base64
        import io

        try:
            from PIL import Image
        except ImportError:
            return {"ok": False, "error": "Pillowが未インストールです"}

        ext = os.path.splitext(path)[1].lower()

        try:
            if ext in VIDEO_EXTS:
                try:
                    import cv2
                except ImportError:
                    return {"ok": False, "error": "opencv-pythonが未インストールです"}
                cap = cv2.VideoCapture(path)
                # 先頭は真っ黒なことが多いので少し進めた位置を狙う
                cap.set(cv2.CAP_PROP_POS_MSEC, 1000)
                ok, frame = cap.read()
                if not ok:
                    cap.set(cv2.CAP_PROP_POS_FRAMES, 0)
                    ok, frame = cap.read()
                cap.release()
                if not ok:
                    return {"ok": False, "error": "フレームを取得できませんでした"}
                rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
                im = Image.fromarray(rgb)
            else:
                im = Image.open(path)

            with im:
                im.thumbnail((size, size))
                buf = io.BytesIO()
                im.convert("RGBA").save(buf, format="PNG")
                data = base64.b64encode(buf.getvalue()).decode("ascii")
                return {"ok": True, "data": f"data:image/png;base64,{data}"}
        except OSError as e:
            return {"ok": False, "error": str(e)}

    def _unique_path(self, path: str) -> str:
        """同名が既に存在する場合、末尾に (2) (3) ... を付けて衝突を避ける"""
        if not os.path.exists(path):
            return path
        # フォルダ名の「.」は拡張子ではないので分けない
        base, ext = (path, "") if os.path.isdir(path) else os.path.splitext(path)
        i = 2
        while True:
            candidate = f"{base} ({i}){ext}"
            if not os.path.exists(candidate):
                return candidate
            i += 1

    def can_drag_out(self):
        return {"ok": dragout.IS_WINDOWS}

    def start_drag(self, paths):
        """外へもドロップできるドラッグを始める。終わるまで戻らない"""
        try:
            import webview
            return dragout.start_drag(webview.windows[0].native, paths)
        except Exception as e:
            return {"ok": False, "error": str(e)}

    def set_clipboard(self, paths, mode: str):
        """コピー・切り取りしたファイルを、Windowsのクリップボードに置く"""
        try:
            winshell.set_file_clipboard(paths, mode)
            return {"ok": True}
        except Exception as e:  # pywintypes.errorなどOSError以外も出る
            return {"ok": False, "error": str(e)}

    def get_clipboard(self):
        try:
            return {"ok": True, **winshell.get_file_clipboard()}
        except Exception as e:
            return {"ok": False, "error": str(e)}

    def paste_item(self, src: str, dest_dir: str, mode: str):
        """コピー(mode=copy)または切り取り(mode=cut)したものを貼り付ける"""
        try:
            name = os.path.basename(src.rstrip("\\/"))
            if os.path.isdir(src) and is_inside(dest_dir, src):
                return {"ok": False, "error": "フォルダを自分自身の中には貼り付けられません"}
            target = os.path.join(dest_dir, name)
            # 切り取って元の場所に貼り付けた場合は何もしない
            if mode == "cut" and os.path.exists(target) and os.path.samefile(src, target):
                return {"ok": True}
            dest = self._unique_path(target)
            if mode == "copy":
                if os.path.isdir(src):
                    shutil.copytree(src, dest)
                else:
                    shutil.copy2(src, dest)
            else:
                shutil.move(src, dest)
            return {"ok": True}
        except OSError as e:
            return {"ok": False, "error": str(e)}

    def delete_path(self, path: str):
        """ゴミ箱に移動する。ゴミ箱が使えないときは削除しない"""
        try:
            from send2trash import send2trash
        except ImportError:
            return {"ok": False, "error": "send2trashが未インストールのため削除できません"}
        try:
            send2trash(path)
            return {"ok": True}
        except Exception as e:  # Windowsではcom_errorなどOSError以外も出る
            return {"ok": False, "error": str(e)}

    def rename_path(self, path: str, new_name: str):
        """名前を変更する"""
        error = check_name(new_name)
        if error:
            return {"ok": False, "error": error}
        try:
            parent = os.path.dirname(path)
            new_path = os.path.join(parent, new_name)
            # 大文字小文字だけの変更は、同じファイルなので許可する
            case_only = os.path.basename(path).lower() == new_name.lower()
            if os.path.exists(new_path) and not (case_only and os.path.samefile(path, new_path)):
                return {"ok": False, "error": "同名のファイル/フォルダが既に存在します"}
            os.rename(path, new_path)
            return {"ok": True, "path": new_path}
        except OSError as e:
            return {"ok": False, "error": str(e)}

    def create_folder(self, parent_dir: str, name: str):
        """新規フォルダを作成する"""
        error = check_name(name)
        if error:
            return {"ok": False, "error": error}
        try:
            path = os.path.join(parent_dir, name)
            if os.path.exists(path):
                return {"ok": False, "error": "同名のフォルダが既に存在します"}
            os.mkdir(path)
            return {"ok": True, "path": path}
        except OSError as e:
            return {"ok": False, "error": str(e)}

    def show_properties(self, path: str):
        """Windows標準の「プロパティ」ダイアログを開く"""
        try:
            import win32con
            import win32com.shell.shell as shell
            import win32com.shell.shellcon as shellcon
        except ImportError:
            return {"ok": False, "error": "pywin32が未インストールです"}
        try:
            shell.ShellExecuteEx(
                fMask=shellcon.SEE_MASK_INVOKEIDLIST,
                lpVerb="properties",
                lpFile=path,
                nShow=win32con.SW_SHOW,
            )
            return {"ok": True}
        except Exception as e:  # ShellExecuteExはpywintypes.error等を投げるため広めに捕捉
            return {"ok": False, "error": str(e)}

    def get_startup_path(self):
        """Explorerの右クリックメニュー経由で渡された起動時パスを返す"""
        return {"path": self.startup_path}
