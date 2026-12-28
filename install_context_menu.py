import os
import sys
import winreg

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
MAIN_PYW = os.path.join(BASE_DIR, "main.pyw")

# 現在のユーザーのみに登録するため、管理者権限は不要
# (登録先, 開くフォルダを受け取る引数)
MENUS = [
    (r"Software\Classes\Directory\shell\OpenInExpandView", "%1"),  # フォルダを右クリック
    (r"Software\Classes\Directory\Background\shell\OpenInExpandView", "%V"),  # 中の余白を右クリック
]
MENU_LABEL = "このフォルダを展開ビューで開く"


def get_pythonw():
    """現在使用しているPython環境のpythonw.exeを探す(無ければ通常のpython.exe)"""
    exe_dir = os.path.dirname(sys.executable)
    candidate = os.path.join(exe_dir, "pythonw.exe")
    return candidate if os.path.exists(candidate) else sys.executable


def install():
    pythonw = get_pythonw()
    for key_path, arg in MENUS:
        command = f'"{pythonw}" "{MAIN_PYW}" "{arg}"'

        with winreg.CreateKey(winreg.HKEY_CURRENT_USER, key_path) as key:
            winreg.SetValueEx(key, "", 0, winreg.REG_SZ, MENU_LABEL)

        with winreg.CreateKey(winreg.HKEY_CURRENT_USER, key_path + r"\command") as key:
            winreg.SetValueEx(key, "", 0, winreg.REG_SZ, command)
        print(f"登録内容: {command}")

    print("登録しました。エクスプローラーでフォルダを右クリックして確認してください。")


def uninstall():
    removed = False
    for key_path, _ in MENUS:
        try:
            winreg.DeleteKey(winreg.HKEY_CURRENT_USER, key_path + r"\command")
            winreg.DeleteKey(winreg.HKEY_CURRENT_USER, key_path)
            removed = True
        except FileNotFoundError:
            pass
    print("削除しました。" if removed else "登録されていません。")


if __name__ == "__main__":
    if len(sys.argv) > 1 and sys.argv[1] == "uninstall":
        uninstall()
    else:
        install()
