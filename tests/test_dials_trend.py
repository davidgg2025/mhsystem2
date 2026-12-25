from __future__ import annotations

import pytest

from conftest import full_dial_record


@pytest.mark.asyncio
async def test_dial_trend_returns_latest_n_in_ascending_order(db):
    from app.repositories.dials import DialRepository

    repo = DialRepository(db)
    for i in range(5):
        await repo.create(
            full_dial_record(
                id=f"d-{i}",
                created_at=f"2026-01-05T10:0{i}:00",
                ttft_p95_ms=100.0 + i,
            )
        )

    trend = await repo.trend(None, None, limit=3)
    assert [r["id"] for r in trend] == ["d-2", "d-3", "d-4"]
    assert [r["ttft_p95_ms"] for r in trend] == [102.0, 103.0, 104.0]

    all_points = await repo.trend(None, None, limit=100)
    assert [r["id"] for r in all_points] == ["d-0", "d-1", "d-2", "d-3", "d-4"]


def test_dials_trend_range_validation(client):
    bad = client.get("/api/dials/trend?range=30d")
    assert bad.status_code == 400
    assert bad.json()["error"]["code"] == "INVALID_RANGE"

    default = client.get("/api/dials/trend")
    assert default.status_code == 200 and default.json()["range"] == "24h"

    for value in ("1h", "7d", "all"):
        res = client.get(f"/api/dials/trend?range={value}")
        assert res.status_code == 200, res.text
        assert res.json()["range"] == value
