import urllib.parse

from drop import QuotedPaths, dropped_paths


def test_percent_in_names_survives_pywebview_decoding():
    path = "C:\\作業%20\\a%41.txt"
    stored = QuotedPaths()
    stored += [("a%41.txt", path)]
    assert urllib.parse.unquote(stored[0][0]) == "a%41.txt"
    assert urllib.parse.unquote(stored[0][1]) == path


def test_nothing_is_moved_when_any_path_is_unknown():
    files = [{"pywebviewFullPath": "C:\\a"}, {"name": "b"}]
    assert dropped_paths({"dataTransfer": {"files": files}}) is None
    assert dropped_paths({"dataTransfer": {"files": files[:1]}}) == ["C:\\a"]
