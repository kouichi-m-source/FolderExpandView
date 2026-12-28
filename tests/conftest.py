import os
import sys

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import state  # noqa: E402


@pytest.fixture(autouse=True)
def session_file(tmp_path, monkeypatch):
    """テストが本物のsession.jsonを書き換えないようにする"""
    path = tmp_path / "session" / "session.json"
    path.parent.mkdir()
    monkeypatch.setattr(state, "SESSION_FILE", str(path))
    monkeypatch.setattr(state, "OLD_SESSION_FILE", str(tmp_path / "old-session.json"))
    return path


@pytest.fixture
def work(tmp_path):
    path = tmp_path / "work"
    path.mkdir()
    return path
