from app.services.daily_brief import brief_name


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
    assert (cfg.reports_dir / data["files"][0]).exists()
