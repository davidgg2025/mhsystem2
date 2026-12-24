from __future__ import annotations

from pathlib import Path


def test_operations_brief_archives_html_and_csv(client, auth, cfg):
    res = client.post("/api/reports/operations/brief", json={"push": False}, headers=auth)
    assert res.status_code == 200, res.text
    data = res.json()
    assert data["date"]
    assert len(data["files"]) == 2
    assert data["files"][0].endswith(".html")
    assert data["files"][1].endswith(".csv")
    assert data["pushed"] == 0
    for name in data["files"]:
        assert (cfg.reports_dir / name).exists()
    html = (cfg.reports_dir / data["files"][0]).read_text(encoding="utf-8")
    csv_text = (cfg.reports_dir / data["files"][1]).read_text(encoding="utf-8")
    assert "模型运营组件 运营简报" in html
    assert html.startswith("<!DOCTYPE html>")
    assert csv_text.startswith("\ufeff")
    assert "模型运营组件 运营简报" in csv_text
    assert "日期：" in data["text"]
    assert "可用性：" in data["text"]


def test_operations_brief_lists_in_reports_api(client, auth):
    res = client.post("/api/reports/operations/brief", json={"push": False}, headers=auth)
    assert res.status_code == 200
    names = res.json()["files"]
    listing = client.get("/api/reports?limit=50")
    assert listing.status_code == 200
    listed = {item["name"] for item in listing.json().get("items", [])}
    assert set(names).issubset(listed)


def test_brief_push_is_optional_and_reports_result(client, auth, cfg):
    # 未配置渠道时 push=True 仍应成功归档，仅推送数为 0
    res = client.post("/api/reports/operations/brief", json={"push": True}, headers=auth)
    assert res.status_code == 200, res.text
    data = res.json()
    assert data["pushed"] == 0
    assert all((cfg.reports_dir / n).exists() for n in data["files"])
