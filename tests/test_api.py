import os
import sys

import pytest

from api import Api


@pytest.fixture
def api():
    return Api()


@pytest.mark.parametrize("mode", ["copy", "cut"])
@pytest.mark.parametrize("dest", ["A", "A/sub"])
def test_folder_cannot_be_pasted_into_itself(api, work, mode, dest):
    (work / "A" / "sub").mkdir(parents=True)
    assert not api.paste_item(str(work / "A"), str(work / dest), mode)["ok"]
    assert os.listdir(work / "A") == ["sub"]
    assert os.listdir(work / "A" / "sub") == []


def test_cut_and_paste_in_same_folder_keeps_name(api, work):
    (work / "g.txt").write_text("x")
    assert api.paste_item(str(work / "g.txt"), str(work), "cut")["ok"]
    assert os.listdir(work) == ["g.txt"]


def test_copy_in_same_folder_adds_number(api, work):
    (work / "v1.2").mkdir()
    (work / "g.txt").write_text("x")
    api.paste_item(str(work / "v1.2"), str(work), "copy")
    api.paste_item(str(work / "g.txt"), str(work), "copy")
    assert sorted(os.listdir(work)) == ["g (2).txt", "g.txt", "v1.2", "v1.2 (2)"]


@pytest.mark.parametrize("name", ["", "..", "../x", "a\\b", "a:b", "con.txt", "end.", "end "])
def test_bad_names_are_rejected(api, work, name):
    (work / "f").write_text("x")
    assert not api.rename_path(str(work / "f"), name)["ok"]
    assert not api.create_folder(str(work), name)["ok"]
    assert os.listdir(work) == ["f"]


def test_case_only_rename(api, work):
    (work / "a.txt").write_text("x")
    assert api.rename_path(str(work / "a.txt"), "A.txt")["ok"]
    assert os.listdir(work) == ["A.txt"]


def test_rename_does_not_overwrite(api, work):
    (work / "a").write_text("a")
    (work / "b").write_text("b")
    assert not api.rename_path(str(work / "a"), "b")["ok"]
    assert (work / "b").read_text() == "b"


def test_delete_without_send2trash_keeps_file(api, work, monkeypatch):
    monkeypatch.setitem(sys.modules, "send2trash", None)
    (work / "a").write_text("a")
    assert not api.delete_path(str(work / "a"))["ok"]
    assert (work / "a").exists()


def test_only_first_window_saves_session(session_file):
    first, second = Api(), Api()
    assert first.save_session({"tabs": [1]})["ok"]
    assert not second.save_session({"tabs": []})["ok"]
    assert second.load_session()["data"] == {"tabs": [1]}
    assert not os.path.exists(str(session_file) + ".tmp")


def test_old_session_is_read_until_new_one_exists(api, session_file, tmp_path):
    (tmp_path / "old-session.json").write_text('{"tabs": [1]}', encoding="utf-8")
    assert api.load_session()["data"] == {"tabs": [1]}
    api.save_session({"tabs": [2]})
    assert api.load_session()["data"] == {"tabs": [2]}


def test_list_dir_has_type_and_mtime(api, work):
    (work / "a.txt").write_text("x")
    (work / "d").mkdir()
    entries = api.list_dir(str(work))["entries"]
    assert [e["name"] for e in entries] == ["d", "a.txt"]
    assert all(e["type"] and e["mtime"] > 0 for e in entries)


def test_subfolders_skip_files_and_dot_folders(api, work):
    for name in ("b", "A", ".hidden"):
        (work / name).mkdir()
    (work / "f.txt").write_text("x")
    assert [f["name"] for f in api.list_subfolders(str(work))["folders"]] == ["A", "b"]


@pytest.mark.skipif(sys.platform != "win32", reason="Windowsのアイコン取得")
def test_windows_icons_and_places(api, work):
    (work / "a.txt").write_text("x")
    for path in (str(work), str(work / "a.txt")):
        assert api.get_icon(path, 48)["ok"]
    places = api.list_places()
    assert places["folders"] and places["drives"]


def test_clipboard_round_trip(api, work):
    (work / "a.txt").write_text("x")
    (work / "日本語 フォルダ").mkdir()
    paths = [str(work / "a.txt"), str(work / "日本語 フォルダ")]
    for mode in ("copy", "cut"):
        assert api.set_clipboard(paths, mode)["ok"]
        got = api.get_clipboard()
        assert (got["paths"], got["mode"]) == (paths, mode)
    assert api.set_clipboard([], None)["ok"]
    assert api.get_clipboard()["paths"] == []
