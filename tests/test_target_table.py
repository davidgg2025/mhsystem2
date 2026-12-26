from __future__ import annotations

import base64
import io

from conftest import base_target_payload

from app.services import target_table as tt


def _b64(data: bytes) -> str:
    return base64.b64encode(data).decode("ascii")


def _col_offset(header_row: list[str], title: str) -> int:
    return header_row.index(title)


def test_table_export_and_template(client, auth):
    payload = base_target_payload(
        name="表格导出目标",
        model="table-model",
        api_key="sk-table-secret-123456",
        extra_headers={"Authorization": "Bearer table-hdr", "X-Table": "yes"},
        notes="表格备注",
    )
    r = client.post("/api/targets", json=payload, headers=auth)
    assert r.status_code == 200

    # Excel 导出：脱敏版本
    rx = client.post("/api/targets/export", json={"format": "xlsx", "include_api_key": False}, headers=auth)
    assert rx.status_code == 200
    assert rx.content[:2] == b"PK"
    assert rx.headers["content-type"].startswith("application/vnd.openxmlformats")
    rows = tt.xlsx_bytes_to_rows(rx.content)
    assert rows[0][0] == "目标名称"
    parsed = tt.payload_from_rows(rows)
    item = [t for t in parsed["targets"] if t["name"] == "表格导出目标"][0]
    assert item["model"] == "table-model"
    assert item["api_key"] == "<REDACTED>"
    assert "••••" in item["extra_headers"]["Authorization"]
    assert "hdr-secret" not in str(item) and "table-hdr" not in str(item)

    # Excel 导出：包含明文密钥与请求头
    rx_key = client.post("/api/targets/export", json={"format": "xlsx", "include_api_key": True}, headers=auth)
    parsed_key = tt.payload_from_rows(tt.xlsx_bytes_to_rows(rx_key.content))
    item_key = [t for t in parsed_key["targets"] if t["name"] == "表格导出目标"][0]
    assert item_key["api_key"] == "sk-table-secret-123456"
    assert item_key["extra_headers"]["Authorization"] == "Bearer table-hdr"
    assert item_key["timeout_sec"] == 30
    assert item_key["metrics_enabled"] is True
    assert item_key["tls_verify"] is True
    assert item_key["slo"]["success_rate_min"] == 95

    # CSV 导出：带 UTF-8 BOM，可被重新解析
    rc = client.post("/api/targets/export", json={"format": "csv"}, headers=auth)
    assert rc.status_code == 200
    assert rc.content.startswith(b"\xef\xbb\xbf")
    assert rc.headers["content-type"].startswith("text/csv")
    csv_parsed = tt.payload_from_rows(tt.csv_bytes_to_rows(rc.content))
    assert any(t["name"] == "表格导出目标" for t in csv_parsed["targets"])

    # 示例模板：Excel / CSV
    rt_x = client.get("/api/targets/import/template?format=xlsx")
    assert rt_x.status_code == 200 and rt_x.content[:2] == b"PK"
    assert "targets-template.xlsx" in rt_x.headers["content-disposition"]
    tpl_rows = tt.xlsx_bytes_to_rows(rt_x.content)
    tpl_payload = tt.payload_from_rows(tpl_rows)
    assert len(tpl_payload["targets"]) == 1
    assert tpl_payload["targets"][0]["base_url"] == "http://127.0.0.1:8000/v1"
    assert tpl_payload["targets"][0]["slo"]["ttft_p95_ms"] == 3000

    rt_c = client.get("/api/targets/import/template?format=csv")
    assert rt_c.status_code == 200 and rt_c.content.startswith(b"\xef\xbb\xbf")
    assert "targets-template.csv" in rt_c.headers["content-disposition"]
    assert tt.payload_from_rows(tt.csv_bytes_to_rows(rt_c.content))["targets"][0]["name"] == "示例推理服务目标"

    # 旧接口默认 JSON 模板保持兼容
    rt_j = client.get("/api/targets/import/template")
    assert rt_j.status_code == 200 and rt_j.json()["format_version"] == 1


def test_xlsx_import_preview_and_commit(client, auth):
    tpl_res = client.get("/api/targets/import/template?format=xlsx")
    rows = tt.xlsx_bytes_to_rows(tpl_res.content)
    headers = rows[0]
    i_name = _col_offset(headers, "目标名称")
    i_url = _col_offset(headers, "Base URL")
    i_model = _col_offset(headers, "模型名")
    i_key = _col_offset(headers, "API Key")
    i_metrics = _col_offset(headers, "采集服务端指标")
    i_extra = _col_offset(headers, "自定义请求头")
    i_gpu = _col_offset(headers, "GPU 卡数")
    rows[1][i_name] = "表格导入目标"
    rows[1][i_url] = "http://127.0.0.1:9101/v1"
    rows[1][i_model] = "table-import-model"
    rows[1][i_key] = "sk-imported-abcdef"
    rows[1][i_metrics] = "否"
    rows[1][i_extra] = "X-One: 1; X-Two: two"
    rows[1][i_gpu] = "2"
    data = tt.rows_to_xlsx_bytes(rows)

    preview_res = client.post(
        "/api/targets/import/preview",
        json={"file_name": "targets.xlsx", "content_base64": _b64(data)},
        headers=auth,
    )
    assert preview_res.status_code == 200, preview_res.text
    pv = preview_res.json()
    assert pv["summary"] == {"create": 1, "duplicate": 0, "error": 0}
    assert pv["payload"]["format_version"] == 1
    assert pv["payload"]["targets"][0]["name"] == "表格导入目标"
    assert "content_base64" not in pv["payload"]

    commit_res = client.post(
        "/api/targets/import/commit",
        json={**pv["payload"], "conflict_strategy": "skip"},
        headers=auth,
    )
    assert commit_res.status_code == 200, commit_res.text
    assert commit_res.json()["created"] == 1
    listed = client.get("/api/targets").json()["items"]
    created = [t for t in listed if t["name"] == "表格导入目标"][0]
    assert created["base_url"] == "http://127.0.0.1:9101/v1"
    assert created["model"] == "table-import-model"
    assert created["has_api_key"] is True
    assert created["metrics_enabled"] is False
    assert created["gpu_count"] == 2
    assert created["gpu_count_confirmed"] is True
    assert created["extra_headers"]["X-One"] == "1"
    assert created["extra_headers"]["X-Two"] == "two"


def test_csv_import_supports_gbk_and_errors(client, auth):
    # GBK 编码的 CSV（中文 Excel 常见导出）
    csv_text = (
        "目标名称,Base URL,模型名,API Key,接入类型,GPU 卡数,SLO 成功率下限（%）\r\n"
        "GBK 目标,http://127.0.0.1:9102/v1,gbk-model,<REDACTED>,vllm,1,90\r\n"
    )
    preview = client.post(
        "/api/targets/import/preview",
        json={"file_name": "targets-gbk.csv", "content_base64": _b64(csv_text.encode("gb18030"))},
        headers=auth,
    )
    assert preview.status_code == 200, preview.text
    pv = preview.json()
    assert pv["summary"]["create"] == 1
    assert pv["payload"]["targets"][0]["slo"]["success_rate_min"] == 90

    # 缺少必填列
    bad_header = tt.rows_to_csv_bytes([["目标名称", "Base URL"], ["只有两列", "http://127.0.0.1:1/v1"]])
    r = client.post(
        "/api/targets/import/preview",
        json={"file_name": "bad.csv", "content_base64": _b64(bad_header)},
        headers=auth,
    )
    assert r.status_code == 400
    assert r.json()["error"]["code"] == "INVALID_IMPORT_FILE"
    assert "模型名" in r.json()["error"]["message"]

    # 非数字 / 非法布尔值给出具体行号
    bad_value = tt.rows_to_csv_bytes(
        [
            ["目标名称", "Base URL", "模型名", "GPU 卡数", "TLS 校验"],
            ["坏数据", "http://127.0.0.1:1/v1", "m", "abc", "是"],
        ]
    )
    r = client.post(
        "/api/targets/import/preview",
        json={"file_name": "bad-value.csv", "content_base64": _b64(bad_value)},
        headers=auth,
    )
    assert r.status_code == 400 and "第 2 行" in r.json()["error"]["message"] and "GPU 卡数" in r.json()["error"]["message"]

    # 旧版 .xls 与非法 Base64 明确报错
    r = client.post(
        "/api/targets/import/preview",
        json={"file_name": "old.xls", "content_base64": _b64(b"fake-xls")},
        headers=auth,
    )
    assert r.status_code == 400 and ".xls" in r.json()["error"]["message"]
    r = client.post(
        "/api/targets/import/preview",
        json={"file_name": "bad.xlsx", "content_base64": "not-base64!!"},
        headers=auth,
    )
    assert r.status_code == 400 and r.json()["error"]["code"] == "INVALID_IMPORT_FILE"

    # 损坏的 xlsx 或伪装 zip
    r = client.post(
        "/api/targets/import/preview",
        json={"file_name": "broken.xlsx", "content_base64": _b64(b"PK\x03\x04broken")},
        headers=auth,
    )
    assert r.status_code == 400 and r.json()["error"]["code"] == "INVALID_IMPORT_FILE"

    # 不支持的导出格式
    r = client.post("/api/targets/export", json={"format": "pdf"}, headers=auth)
    assert r.status_code == 400 and r.json()["error"]["code"] == "INVALID_EXPORT_FORMAT"


def test_xlsx_reader_accepts_shared_strings_and_numeric_cells():
    """模拟 Excel 保存的 xlsx：共享字符串 + 数值单元格 + 稀疏空列。"""
    content_types = (
        '<?xml version="1.0" encoding="UTF-8"?>'
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        '<Default Extension="xml" ContentType="application/xml"/>'
        "</Types>"
    )
    root_rels = (
        '<?xml version="1.0" encoding="UTF-8"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
        "</Relationships>"
    )
    workbook = (
        '<?xml version="1.0" encoding="UTF-8"?>'
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
        'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
        '<sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>'
    )
    rels = (
        '<?xml version="1.0" encoding="UTF-8"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>'
        "</Relationships>"
    )
    shared = (
        '<?xml version="1.0" encoding="UTF-8"?>'
        '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="6" uniqueCount="6">'
        "<si><t>目标名称</t></si><si><t>Base URL</t></si><si><t>模型名</t></si><si><t>GPU 卡数</t></si>"
        "<si><t>共享串目标</t></si><si><t>shared-model</t></si></sst>"
    )
    sheet = (
        '<?xml version="1.0" encoding="UTF-8"?>'
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'
        '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c>'
        '<c r="C1" t="s"><v>2</v></c><c r="D1" t="s"><v>3</v></c></row>'
        '<row r="2"><c r="A2" t="s"><v>4</v></c><c r="B2" t="str"><v>http://127.0.0.1:9999/v1</v></c>'
        '<c r="C2" t="s"><v>5</v></c><c r="D2"><v>2</v></c></row>'
        "</sheetData></worksheet>"
    )
    buf = io.BytesIO()
    import zipfile

    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("[Content_Types].xml", content_types)
        zf.writestr("_rels/.rels", root_rels)
        zf.writestr("xl/workbook.xml", workbook)
        zf.writestr("xl/_rels/workbook.xml.rels", rels)
        zf.writestr("xl/sharedStrings.xml", shared)
        zf.writestr("xl/worksheets/sheet1.xml", sheet)
    rows = tt.xlsx_bytes_to_rows(buf.getvalue())
    payload = tt.payload_from_rows(rows)
    target = payload["targets"][0]
    assert target["name"] == "共享串目标"
    assert target["base_url"] == "http://127.0.0.1:9999/v1"
    assert target["model"] == "shared-model"
    assert target["gpu_count"] == 2
