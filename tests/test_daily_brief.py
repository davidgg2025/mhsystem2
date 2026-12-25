import asyncio
from datetime import datetime
from types import SimpleNamespace

import pytest

from app.services import daily_brief
from app.services.daily_brief import (
    brief_name,
    generate_brief,
    maybe_generate_daily_brief,
    natural_day_window,
)


class FakeOperations:
    def __init__(self, delay: float = 0.0):
        self.calls: list[dict] = []
        self.delay = delay

    async def overview(self, **kwargs):
        self.calls.append(kwargs)
        if self.delay:
            await asyncio.sleep(self.delay)
        return {
            "days": kwargs.get("days", 1),
            "since": kwargs.get("since"),
            "until": kwargs.get("until"),
            "generated_at": "2026-12-25T09:30:00",
            "scope": {"all_targets": True, "target_id": ""},
            "sla": {
                "availability_pct": None,
                "counted_samples": 0,
                "note": "口径",
            },
            "incidents": {"total": 0, "open": 0, "by_severity": {}, "by_target": {}, "note": "口径"},
            "capacity": {"kv_headroom_pct": None, "idle_only": False, "note": "口径"},
            "trend": [],
            "data_quality": {"note": "样本不足为 null"},
        }


class FakeSettings:
    def __init__(self, work_start: str = "09:00"):
        self.work_start = work_start

    async def all(self):
        return {"work_start": self.work_start}


class FakeNotify:
    def __init__(self, result=None, error: Exception | None = None):
        self.result = result if result is not None else []
        self.error = error
        self.texts: list[str] = []

    async def notify_brief(self, text: str):
        self.texts.append(text)
        if self.error:
            raise self.error
        return self.result


def make_state(tmp_path, *, work_start: str = "09:00", notify=None, delay: float = 0.0):
    return SimpleNamespace(
        cfg=SimpleNamespace(reports_dir=tmp_path),
        operations=FakeOperations(delay=delay),
        settings=FakeSettings(work_start),
        notify=notify,
        audit=None,
    )


def test_brief_name_uses_date_stamp():
    assert brief_name("2026-12-24", "html") == "mh-ops-brief-20261224.html"
    assert brief_name("2026-12-24", "csv") == "mh-ops-brief-20261224.csv"


def test_operations_brief_archives_html_and_csv(client, cfg, auth):
    response = client.post("/api/reports/operations/brief", headers=auth, json={"push": False})
    assert response.status_code == 200
    data = response.json()
    assert data["date"]
    assert len(data["files"]) == 2
    html_name, csv_name = data["files"]
    assert html_name.startswith("mh-ops-brief-") and html_name.endswith(".html")
    assert csv_name.startswith("mh-ops-brief-") and csv_name.endswith(".csv")
    assert data["pushed"] == 0 and data["delivered"] == 0
    assert "日期：" in data["text"]

    html_path = cfg.reports_dir / html_name
    csv_path = cfg.reports_dir / csv_name
    assert html_path.exists() and csv_path.exists()
    html_text = html_path.read_text(encoding="utf-8")
    assert "模型运营组件 运营简报" in html_text
    assert "本报告由本机模型运营组件生成" in html_text
    csv_text = csv_path.read_text(encoding="utf-8")
    assert csv_text.startswith("\ufeff")
    assert "模型运营组件 运营简报" in csv_text

    listing = client.get("/api/reports", headers=auth).json()
    names = [item["name"] for item in listing["items"]]
    assert html_name in names and csv_name in names


def test_operations_brief_push_without_channels_still_archives(client, cfg, auth):
    response = client.post("/api/reports/operations/brief", headers=auth, json={"push": True})
    assert response.status_code == 200
    data = response.json()
    assert data["pushed"] == 0 and data["delivered"] == 0
    assert data["push_status"] == "no_channels"
    assert (cfg.reports_dir / data["files"][0]).exists()


def test_natural_day_window_is_yesterday():
    start, end = natural_day_window(datetime(2026, 12, 25, 9, 30))
    assert start.isoformat() == "2026-12-24T00:00:00"
    assert end.isoformat() == "2026-12-25T00:00:00"


def test_generate_brief_uses_yesterday_natural_day_window(tmp_path, monkeypatch):
    monkeypatch.setattr(daily_brief, "now_local", lambda: datetime(2026, 12, 25, 9, 30))
    state = make_state(tmp_path)
    data = asyncio.run(generate_brief(state, push=False))

    assert data is not None
    assert state.operations.calls == [
        {"days": 1, "since": "2026-12-24T00:00:00", "until": "2026-12-25T00:00:00"}
    ]
    assert data["window"] == "2026-12-24 00:00 至 2026-12-25 00:00（昨日自然日）"
    assert data["files"] == ["mh-ops-brief-20261225.html", "mh-ops-brief-20261225.csv"]
    assert data["push_status"] == "skipped"
    html_text = (tmp_path / data["files"][0]).read_text(encoding="utf-8")
    csv_text = (tmp_path / data["files"][1]).read_text(encoding="utf-8")
    assert "统计窗口：2026-12-24 00:00 至 2026-12-25 00:00（昨日自然日）" in html_text
    assert "统计窗口" in csv_text
    assert "统计窗口：" in data["text"]


def test_generate_brief_atomic_write_failure_leaves_no_html(tmp_path, monkeypatch):
    monkeypatch.setattr(daily_brief, "now_local", lambda: datetime(2026, 12, 25, 9, 30))
    state = make_state(tmp_path)
    real_replace = daily_brief.os.replace

    def fake_replace(src, dst):
        if str(dst).endswith(".html"):
            raise OSError("disk full")
        return real_replace(src, dst)

    monkeypatch.setattr(daily_brief.os, "replace", fake_replace)
    with pytest.raises(OSError):
        asyncio.run(generate_brief(state, push=False))

    assert not (tmp_path / "mh-ops-brief-20261225.html").exists()
    assert not any(p.name.endswith(".tmp") for p in tmp_path.iterdir())


def test_push_failure_reports_status_and_keeps_archive(tmp_path, monkeypatch):
    monkeypatch.setattr(daily_brief, "now_local", lambda: datetime(2026, 12, 25, 9, 30))
    state = make_state(tmp_path, notify=FakeNotify(error=RuntimeError("boom")))
    data = asyncio.run(generate_brief(state, push=True))
    assert data is not None
    assert data["push_status"] == "failed"
    assert data["pushed"] == 1 and data["delivered"] == 0
    assert (tmp_path / data["files"][0]).exists() and (tmp_path / data["files"][1]).exists()


def test_maybe_generate_respects_work_start_and_skips_existing(tmp_path, monkeypatch):
    state = make_state(tmp_path, work_start="09:00")
    monkeypatch.setattr(daily_brief, "now_local", lambda: datetime(2026, 12, 25, 8, 59))
    assert asyncio.run(maybe_generate_daily_brief(state)) is None
    assert state.operations.calls == []

    monkeypatch.setattr(daily_brief, "now_local", lambda: datetime(2026, 12, 25, 10, 0))
    first = asyncio.run(maybe_generate_daily_brief(state))
    second = asyncio.run(maybe_generate_daily_brief(state))
    assert first is not None and second is None
    assert len(state.operations.calls) == 1
    assert (tmp_path / "mh-ops-brief-20261225.html").exists()


def test_auto_generate_concurrent_only_once(tmp_path, monkeypatch):
    monkeypatch.setattr(daily_brief, "now_local", lambda: datetime(2026, 12, 25, 10, 0))
    state = make_state(tmp_path, delay=0.05)

    async def run():
        return await asyncio.gather(
            maybe_generate_daily_brief(state),
            maybe_generate_daily_brief(state),
        )

    results = asyncio.run(run())
    assert sum(1 for item in results if item is not None) == 1
    assert len(state.operations.calls) == 1
