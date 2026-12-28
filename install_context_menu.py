import os
import sys
import winreg

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
MAIN_PYW = os.path.join(BASE_DIR, "main.pyw")

# 現在のユーザーのみに登録するため、管理者権限は不要
KEY_PATH = r"Software\Classes\Directory\shell\OpenInExpandView"
COMMAND_PATH = KEY_PATH + r"\command"
MENU_LABEL = "このフォルダを展開ビューで開く"


def get_pythonw():
    """現在使用しているPython環境のpythonw.exeを探す(無ければ通常のpython.exe)"""
    exe_dir = os.path.dirname(sys.executable)
    candidate = os.path.join(exe_dir, "pythonw.exe")
    return candidate if os.path.exists(candidate) else sys.executable


def install():
    pythonw = get_pythonw()
    command = f'"{pythonw}" "{MAIN_PYW}" "%1"'

    with winreg.CreateKey(winreg.HKEY_CURRENT_USER, KEY_PATH) as key:
        winreg.SetValueEx(key, "", 0, winreg.REG_SZ, MENU_LABEL)

    with winreg.CreateKey(winreg.HKEY_CURRENT_USER, COMMAND_PATH) as key:
        winreg.SetValueEx(key, "", 0, winreg.REG_SZ, command)

    print("登録しました。エクスプローラーでフォルダを右クリックして確認してください。")
    print(f"登録内容: {command}")


def uninstall():
    try:
        winreg.DeleteKey(winreg.HKEY_CURRENT_USER, COMMAND_PATH)
        winreg.DeleteKey(winreg.HKEY_CURRENT_USER, KEY_PATH)
        print("削除しました。")
    except FileNotFoundError:
        print("登録されていません。")


if __name__ == "__main__":
    if len(sys.argv) > 1 and sys.argv[1] == "uninstall":
        uninstall()
    else:
        install()
