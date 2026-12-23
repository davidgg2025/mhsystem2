"""模型目标表格（.xlsx / .csv）导入导出测试。"""

import zipfile
import io

from conftest import base_target_payload
from app.services import target_table as tt


def _upload(client, auth, url, blob, filename="targets.xlsx", data=None):
    return client.post(
        url,
        files={"file": (filename, blob, tt.XLSX_MEDIA_TYPE if filename.endswith(".xlsx") else "text/csv")},
        data=data or {},
        headers=auth,
    )


def test_targets_table_template_and_export(client, auth):
    payload = base_target_payload(name="表格导出目标", model="m-export")
    r = client.post("/api/targets", json=payload, headers=auth)
    assert r.status_code == 200, r.text

    # 示例模板：xlsx，含「模型目标」+「填写说明」两个工作表，可直接预览通过
    tpl = client.get("/api/targets/import/template?format=xlsx", headers=auth)
    assert tpl.status_code == 200
    assert tpl.headers["content-type"].startswith(tt.XLSX_MEDIA_TYPE)
    assert tpl.content[:2] == b"PK"
    with zipfile.ZipFile(io.BytesIO(tpl.content)) as zf:
        assert "xl/worksheets/sheet2.xml" in zf.namelist()
    parsed_tpl = tt.parse_table(tpl.content, "targets-template.xlsx")
    assert parsed_tpl["format_version"] == 1
    assert parsed_tpl["targets"][0]["name"] == "示例推理服务目标"
    pv = _upload(client, auth, "/api/targets/import/table/preview", tpl.content, "targets-template.xlsx")
    assert pv.status_code == 200, pv.text
    assert pv.json()["summary"]["error"] == 0

    # 默认导出脱敏，不泄露密钥与请求头原值
    exp = client.post("/api/targets/export", json={"format": "xlsx", "include_api_key": False}, headers=auth)
    assert exp.status_code == 200
    assert exp.content[:2] == b"PK"
    parsed = tt.parse_table(exp.content, "targets.xlsx")
    item = [t for t in parsed["targets"] if t["name"] == "表格导出目标"][0]
    assert item["api_key"] == "<REDACTED>"
    assert "hdr-secret-998877" not in str(item.get("extra_headers") or {})
    assert item.get("extra_headers", {}).get("Authorization", "").startswith("Bea")
    assert item["model"] == "m-export"
    assert item["gpu_count"] == 1 and item["metrics_enabled"] is True and item["tls_verify"] is True
    assert payload["api_key"] not in exp.text

    # 显式勾选后才包含明文密钥与额外请求头
    exp_key = client.post("/api/targets/export", json={"format": "xlsx", "include_api_key": True}, headers=auth)
    parsed_key = tt.parse_table(exp_key.content, "targets.xlsx")
    item_key = [t for t in parsed_key["targets"] if t["name"] == "表格导出目标"][0]
    assert item_key["api_key"] == payload["api_key"]
    assert item_key["extra_headers"]["Authorization"] == "Bearer hdr-secret-998877"

    # JSON 导出保持兼容；非法格式报 400
    old = client.post("/api/targets/export", json={"include_api_key": False}, headers=auth)
    assert old.status_code == 200 and old.json()["targets"][0]["name"] == "表格导出目标"
    bad = client.post("/api/targets/export", json={"format": "pdf"}, headers=auth)
    assert bad.status_code == 400 and bad.json()["error"]["code"] == "INVALID_EXPORT_FORMAT"
    bad_tpl = client.get("/api/targets/import/template?format=pdf", headers=auth)
    assert bad_tpl.status_code == 400


def test_targets_table_import_xlsx_preview_commit_overwrite(client, auth):
    existing = base_target_payload(name="表格覆盖目标", model="m-existing")
    r = client.post("/api/targets", json=existing, headers=auth)
    assert r.status_code == 200
    existing_id = r.json()["id"]

    rows = [
        dict(existing, notes="表格覆盖备注", gpu_count=2, extra_headers={"X-Env": "prod"}, provider="vllm",
             api_key="<REDACTED>", metrics_enabled=False),
        {
            "name": "表格新建目标",
            "base_url": "http://127.0.0.1:8000/v1",
            "api_key": "sk-table-new-123456",
            "model": "m-new-table",
            "gpu_count": 4,
            "gpu_model": "RTX 4090",
            "vram_per_gpu_gb": 24,
            "tensor_parallel": 2,
            "quantization": "FP16",
            "max_model_len": 16384,
            "timeout_sec": 45,
            "metrics_url": "http://127.0.0.1:8000/metrics",
            "metrics_enabled": True,
            "extra_headers": {"X-From": "sheet"},
            "tls_verify": False,
            "vision_supported": False,
            "notes": "来自表格",
            "provider": "sglang",
        },
    ]
    blob = tt.build_workbook(rows)
    pv = _upload(client, auth, "/api/targets/import/table/preview", blob)
    assert pv.status_code == 200, pv.text
    body = pv.json()
    assert body["summary"] == {"create": 1, "duplicate": 1, "error": 0}
    dup_item = [x for x in body["items"] if x["action"] == "duplicate"][0]
    assert dup_item["existing_id"] == existing_id

    commit = _upload(
        client, auth, "/api/targets/import/table/commit", blob,
        data={"conflict_strategy": "overwrite"},
    )
    assert commit.status_code == 200, commit.text
    assert commit.json()["updated"] == 1 and commit.json()["created"] == 1 and commit.json()["skipped"] == 0

    listed = {t["name"]: t for t in client.get("/api/targets").json()["items"]}
    assert "表格新建目标" in listed and "表格覆盖目标" in listed
    new_item = listed["表格新建目标"]
    assert new_item["has_api_key"] is True and new_item["gpu_count"] == 4
    assert new_item["provider"] == "sglang" and new_item["tls_verify"] is False
    detail = client.get(f"/api/targets/{new_item['id']}").json()
    assert detail["notes"] == "来自表格" and detail["vision_supported"] is False
    assert detail["tensor_parallel"] == 2 and detail["max_model_len"] == 16384
    assert detail["timeout_sec"] == 45

    old = listed["表格覆盖目标"]
    assert client.get(f"/api/targets/{old['id']}").json()["notes"] == "表格覆盖备注"
    exp = client.post("/api/targets/export", json={"format": "xlsx", "include_api_key": True}, headers=auth)
    parsed = {t["name"]: t for t in tt.parse_table(exp.content, "targets.xlsx")["targets"]}
    assert parsed["表格覆盖目标"]["api_key"] == existing["api_key"]
    assert parsed["表格覆盖目标"]["extra_headers"] == {"X-Env": "prod"}
    assert parsed["表格覆盖目标"]["metrics_enabled"] is False
    assert parsed["表格新建目标"]["extra_headers"] == {"X-From": "sheet"}

    # skip 策略：不覆盖
    skip = _upload(
        client, auth, "/api/targets/import/table/commit", blob,
        data={"conflict_strategy": "skip"},
    )
    assert skip.status_code == 200
    assert skip.json()["skipped"] == 2 and skip.json()["updated"] == 0
    assert client.get(f"/api/targets/{old['id']}").json()["notes"] == "表格覆盖备注"


def test_targets_table_import_atomic_and_row_errors(client, auth):
    rows = [
        {"name": "应回滚表格目标", "base_url": "http://127.0.0.1:8000/v1", "model": "m-rollback"},
        {"name": "坏地址目标", "base_url": "not-a-url", "model": "m-bad"},
    ]
    blob = tt.build_workbook(rows)
    pv = _upload(client, auth, "/api/targets/import/table/preview", blob)
    assert pv.status_code == 200
    assert pv.json()["summary"] == {"create": 1, "duplicate": 0, "error": 1}
    bad_item = [x for x in pv.json()["items"] if x["action"] == "error"][0]
    assert "Base URL" in bad_item["reason"] or "base_url" in bad_item["reason"]
    commit = _upload(client, auth, "/api/targets/import/table/commit", blob, data={"conflict_strategy": "skip"})
    assert commit.status_code == 400 and commit.json()["error"]["code"] == "IMPORT_VALIDATION_FAILED"
    assert client.get("/api/targets").json()["items"] == []

    # CSV：布尔列填写非法值 → 预览逐行报错而不是静默当作 true
    csv_bytes = (
        "目标名称,Base URL,模型名,启用 Metrics\n"
        "CSV 目标,http://127.0.0.1:8000/v1,m-csv,maybe\n"
    ).encode("utf-8-sig")
    pv_csv = _upload(client, auth, "/api/targets/import/table/preview", csv_bytes, "targets.csv")
    assert pv_csv.status_code == 200, pv_csv.text
    assert pv_csv.json()["summary"]["error"] == 1
    reason = pv_csv.json()["items"][0]["reason"]
    assert "第 2 行" in reason and "启用 Metrics" in reason
    commit_csv = _upload(client, auth, "/api/targets/import/table/commit", csv_bytes, "targets.csv")
    assert commit_csv.status_code == 400


def test_targets_table_import_csv_success(client, auth):
    csv_bytes = (
        "目标名称,Base URL,API Key,模型名,GPU 卡数,单卡显存(GB),张量并行(TP),启用 Metrics,多模态支持,"
        "额外请求头(JSON),接入类型,备注\n"
        "CSV 新建目标,http://127.0.0.1:8000/v1,sk-csv-secret-123456,m-csv,2,16,1,否,不支持,"
        "\"{\"\"X-Env\"\":\"\"csv\"\"}\",vllm,来自 CSV\n"
    ).encode("utf-8-sig")
    pv = _upload(client, auth, "/api/targets/import/table/preview", csv_bytes, "targets.csv")
    assert pv.status_code == 200, pv.text
    assert pv.json()["summary"] == {"create": 1, "duplicate": 0, "error": 0}
    commit = _upload(
        client, auth, "/api/targets/import/table/commit", csv_bytes, "targets.csv",
        data={"conflict_strategy": "skip"},
    )
    assert commit.status_code == 200, commit.text
    assert commit.json()["created"] == 1
    listed = client.get("/api/targets").json()["items"]
    assert listed[0]["name"] == "CSV 新建目标"
    assert listed[0]["metrics_enabled"] is False
    detail = client.get(f"/api/targets/{listed[0]['id']}").json()
    assert detail["vision_supported"] is False
    assert detail["has_api_key"] is True and detail["provider"] == "vllm"
    exp = client.post("/api/targets/export", json={"format": "xlsx", "include_api_key": True}, headers=auth)
    parsed = tt.parse_table(exp.content, "targets.xlsx")["targets"][0]
    assert parsed["api_key"] == "sk-csv-secret-123456"
    assert parsed["extra_headers"] == {"X-Env": "csv"}


def test_targets_table_import_validation_errors(client, auth):
    # 不支持的文件类型
    r = _upload(client, auth, "/api/targets/import/table/preview", b"abc", "targets.txt")
    assert r.status_code == 400 and r.json()["error"]["code"] == "INVALID_IMPORT_FILE"
    # 伪 xlsx
    r = _upload(client, auth, "/api/targets/import/table/preview", b"not a zip", "targets.xlsx")
    assert r.status_code == 400 and r.json()["error"]["code"] == "INVALID_IMPORT_FILE"
    # 旧版 xls 给出另存为提示
    r = _upload(client, auth, "/api/targets/import/table/preview", b"x", "targets.xls")
    assert r.status_code == 400 and "另存为" in r.json()["error"]["message"]
    # 缺表头
    csv_bytes = "模型名,GPU 卡数\nm-only,1\n".encode("utf-8-sig")
    r = _upload(client, auth, "/api/targets/import/table/preview", csv_bytes, "targets.csv")
    assert r.status_code == 400 and "缺少必填列" in r.json()["error"]["message"]
    # 只有表头没有数据
    csv_bytes = "目标名称,Base URL,模型名\n".encode("utf-8-sig")
    r = _upload(client, auth, "/api/targets/import/table/preview", csv_bytes, "targets.csv")
    assert r.status_code == 400 and "没有可导入" in r.json()["error"]["message"]
    # 非法 JSON 列按行报错
    csv_bytes = (
        "目标名称,Base URL,模型名,额外请求头(JSON)\n"
        "坏 JSON 目标,http://127.0.0.1:8000/v1,m-json,not-json\n"
    ).encode("utf-8-sig")
    pv = _upload(client, auth, "/api/targets/import/table/preview", csv_bytes, "targets.csv")
    assert pv.status_code == 200 and pv.json()["summary"]["error"] == 1
    assert "不是合法的 JSON" in pv.json()["items"][0]["reason"]
    # 超过 500 行
    many = ("目标名称,Base URL,模型名\n" + "\n".join(
        f"目标{i},http://127.0.0.1:8000/v1,m{i}" for i in range(501)
    )).encode("utf-8-sig")
    r = _upload(client, auth, "/api/targets/import/table/preview", many, "targets.csv")
    assert r.status_code == 400 and "最多 500" in r.json()["error"]["message"]
