#!/usr/bin/env python3
"""Coletor oficial de dados macroeconômicos dos EUA (stdlib puro, zero API keys).

Gera storage/macro_eua.json com:
- BLS Public API v1: CPI, Core CPI, PPI, Taxa de Desemprego e Nonfarm Payrolls
- BEA NIPA (via DBnomics): Core PCE, PCE Headline, Consumo Real (PCE), PIB Real t/t anualizado e PIB Nominal
- NY Fed Markets API: EFFR (+ faixa meta do FOMC) e SOFR (com taxa diária ACT/360)
- U.S. Department of the Treasury: Curva nominal diária (1M a 30Y), Curva real TIPS (5Y a 30Y) e Breakevens
- U.S. Treasury Fiscal Data API: Dívida Pública Federal (debt_to_penny) e Resultado Fiscal 12m (MTS Table 1)
- Yahoo Finance: Índice Dólar (DXY), VIX e S&P 500
- TradingView Economic Calendar: agenda dos EUA (7 dias, horário de Brasília)
"""

from __future__ import annotations

import concurrent.futures
import csv
import io
import json
import math
import re
import sys
import time
import urllib.request
from datetime import date, datetime, timedelta, timezone
from typing import Any

from pathlib import Path as _Path
_SCRIPTS_DIR = str(_Path(__file__).resolve().parent)
if _SCRIPTS_DIR not in sys.path:
    sys.path.insert(0, _SCRIPTS_DIR)
STORAGE_DIR = _Path(__file__).resolve().parent.parent / "data"
MACRO_EUA_JSON_PATH = STORAGE_DIR / "macro_eua.json"
from collect_br import (
    BRT,
    NOISE_SUBSTRINGS,
    USER_AGENT,
    br_date,
    fetch_json,
    format_cal_value,
    log_warn,
    map_impact,
    months_ago,
    parse_br_date,
    translate_title,
    years_ago,
)

NY_TZ = timezone(timedelta(hours=-5))
TIMEOUT = 25

BLS_URL = "https://api.bls.gov/publicAPI/v1/timeseries/data/"
BLS_SERIES = [
    "CUSR0000SA0",     # CPI Headline SA
    "CUUR0000SA0",     # CPI Headline NSA
    "CUSR0000SA0L1E",  # Core CPI SA
    "CUUR0000SA0L1E",  # Core CPI NSA
    "WPSFD4",          # PPI Final Demand SA
    "LNS14000000",     # Unemployment Rate SA
    "CES0000000001",   # Total Nonfarm Payrolls SA (thousands)
]

BEA_SERIES = {
    "core_pce_idx": "https://api.db.nomics.world/v22/series/BEA/NIPA-T20804/DPCCRG-M?observations=1",
    "pce_idx": "https://api.db.nomics.world/v22/series/BEA/NIPA-T20804/DPCERG-M?observations=1",
    "pce_real_idx": "https://api.db.nomics.world/v22/series/BEA/NIPA-T20803/DPCERA-M?observations=1",
    "gdp_qoq": "https://api.db.nomics.world/v22/series/BEA/NIPA-T10101/A191RL-Q?observations=1",
    "gdp_nom": "https://api.db.nomics.world/v22/series/BEA/NIPA-T10105/A191RC-Q?observations=1",
}

TSY_VERTICES = [
    ("1 Mo", "1M", 1.0 / 12.0, 21),
    ("2 Mo", "2M", 2.0 / 12.0, 42),
    ("3 Mo", "3M", 0.25, 63),
    ("4 Mo", "4M", 4.0 / 12.0, 84),
    ("6 Mo", "6M", 0.5, 126),
    ("1 Yr", "1Y", 1.0, 252),
    ("2 Yr", "2Y", 2.0, 504),
    ("3 Yr", "3Y", 3.0, 756),
    ("5 Yr", "5Y", 5.0, 1260),
    ("7 Yr", "7Y", 7.0, 1764),
    ("10 Yr", "10Y", 10.0, 2520),
    ("20 Yr", "20Y", 20.0, 5040),
    ("30 Yr", "30Y", 30.0, 7560),
]

EN_MONTHS = {
    "january": 1,
    "february": 2,
    "march": 3,
    "april": 4,
    "may": 5,
    "june": 6,
    "july": 7,
    "august": 8,
    "september": 9,
    "october": 10,
    "november": 11,
    "december": 12,
}

_RE_FY = re.compile(r"^FY\s+(\d{4})\b", flags=re.I)


def _fetch_text(url: str, tries: int = 2) -> str:
    last_err: Exception | None = None
    headers = {"User-Agent": USER_AGENT, "Accept": "text/csv,text/plain,*/*"}
    for attempt in range(tries):
        try:
            req = urllib.request.Request(url, headers=headers)
            with urllib.request.urlopen(req, timeout=TIMEOUT) as resp:
                return resp.read().decode("utf-8-sig", errors="replace")
        except Exception as exc:
            last_err = exc
            if attempt < tries - 1:
                time.sleep(0.8 * (attempt + 1))
    assert last_err is not None
    raise last_err


def _post_json(url: str, payload: dict[str, Any], tries: int = 2) -> Any:
    body = json.dumps(payload).encode("utf-8")
    headers = {
        "User-Agent": USER_AGENT,
        "Content-Type": "application/json",
        "Accept": "application/json",
    }
    last_err: Exception | None = None
    for attempt in range(tries):
        try:
            req = urllib.request.Request(url, data=body, headers=headers, method="POST")
            with urllib.request.urlopen(req, timeout=TIMEOUT) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except Exception as exc:
            last_err = exc
            if attempt < tries - 1:
                time.sleep(1.0 * (attempt + 1))
    assert last_err is not None
    raise last_err


def _to_pairs(by_date: dict[date, float], *, min_date: date | None = None, decimals: int = 4) -> list[list[Any]]:
    out: list[list[Any]] = []
    for dt in sorted(by_date):
        if min_date and dt < min_date:
            continue
        val = by_date[dt]
        if math.isnan(val) or math.isinf(val):
            continue
        out.append([br_date(dt), round(val, decimals)])
    return out


def _compute_mom(by_date: dict[date, float], min_date: date) -> list[list[Any]]:
    dates = sorted(by_date)
    res: dict[date, float] = {}
    for i in range(1, len(dates)):
        d_prev, d_cur = dates[i - 1], dates[i]
        if (d_cur.year * 12 + d_cur.month) - (d_prev.year * 12 + d_prev.month) != 1:
            continue
        v_prev = by_date[d_prev]
        if v_prev == 0:
            continue
        res[d_cur] = (by_date[d_cur] / v_prev - 1.0) * 100.0
    return _to_pairs(res, min_date=min_date, decimals=3)


def _compute_yoy(by_date: dict[date, float], min_date: date) -> list[list[Any]]:
    ym_map = {(d.year, d.month): v for d, v in by_date.items()}
    res: dict[date, float] = {}
    for dt, val in sorted(by_date.items()):
        prev = ym_map.get((dt.year - 1, dt.month))
        if prev is None or prev == 0:
            continue
        res[dt] = (val / prev - 1.0) * 100.0
    return _to_pairs(res, min_date=min_date, decimals=3)


def _compute_diff_month(by_date: dict[date, float], min_date: date) -> list[list[Any]]:
    dates = sorted(by_date)
    res: dict[date, float] = {}
    for i in range(1, len(dates)):
        d_prev, d_cur = dates[i - 1], dates[i]
        if (d_cur.year * 12 + d_cur.month) - (d_prev.year * 12 + d_prev.month) != 1:
            continue
        res[d_cur] = by_date[d_cur] - by_date[d_prev]
    return _to_pairs(res, min_date=min_date, decimals=1)


def _parse_float(raw: Any) -> float | None:
    if raw is None:
        return None
    s = str(raw).strip().replace(",", "")
    if not s or s.lower() in ("null", "na", "n/a", "-", "n.a."):
        return None
    try:
        val = float(s)
        return None if (math.isnan(val) or math.isinf(val)) else val
    except ValueError:
        return None


def collect_bls(today: date, prev_series: dict[str, Any]) -> tuple[dict[str, Any], bool]:
    min_10y = date(today.year - 10, 1, 1)
    windows = [
        (str(today.year - 11), str(today.year - 6)),
        (str(today.year - 5), str(today.year)),
    ]
    raw_map: dict[str, dict[date, float]] = {sid: {} for sid in BLS_SERIES}
    any_ok = False
    for start_y, end_y in windows:
        try:
            payload = _post_json(
                BLS_URL,
                {"seriesid": BLS_SERIES, "startyear": start_y, "endyear": end_y},
                tries=2,
            )
            status = payload.get("status")
            if status != "REQUEST_SUCCEEDED":
                msgs = payload.get("message") or []
                raise RuntimeError(f"status={status} msg={msgs}")
            series_list = (payload.get("Results") or {}).get("series") or []
            for item in series_list:
                sid = item.get("seriesID")
                if sid not in raw_map:
                    continue
                for obs in item.get("data") or []:
                    period = str(obs.get("period") or "")
                    if not period.startswith("M") or period == "M13":
                        continue
                    try:
                        yr = int(obs["year"])
                        mo = int(period[1:])
                        dt = date(yr, mo, 1)
                    except (KeyError, ValueError):
                        continue
                    val = _parse_float(obs.get("value"))
                    if val is not None:
                        raw_map[sid][dt] = val
            any_ok = True
        except Exception as exc:
            log_warn(f"BLS ({start_y}-{end_y}): {exc}")

    computed = {
        "cpi_mom": _compute_mom(raw_map["CUSR0000SA0"], min_10y),
        "cpi_yoy": _compute_yoy(raw_map["CUUR0000SA0"], min_10y),
        "core_cpi_mom": _compute_mom(raw_map["CUSR0000SA0L1E"], min_10y),
        "core_cpi_yoy": _compute_yoy(raw_map["CUUR0000SA0L1E"], min_10y),
        "ppi_mom": _compute_mom(raw_map["WPSFD4"], min_10y),
        "unrate": _to_pairs(raw_map["LNS14000000"], min_date=min_10y, decimals=2),
        "payroll": _compute_diff_month(raw_map["CES0000000001"], min_10y),
        "payroll_total": _to_pairs({d: v / 1000.0 for d, v in raw_map["CES0000000001"].items()}, min_date=min_10y, decimals=3),
    }
    out: dict[str, Any] = {}
    ok_keys = 0
    for k, pts in computed.items():
        if pts:
            out[k] = pts
            ok_keys += 1
        elif k in prev_series:
            out[k] = prev_series[k]
    return out, (any_ok and ok_keys > 0)


def _fetch_dbnomics_series(url: str, min_date: date) -> dict[date, float]:
    payload = fetch_json(url, tries=2)
    docs = (payload.get("series") or {}).get("docs") or []
    if not docs:
        raise ValueError("lista docs vazia no DBnomics")
    doc = docs[0]
    periods = doc.get("period") or []
    values = doc.get("value") or []
    res: dict[date, float] = {}
    for p, v in zip(periods, values):
        ps = str(p or "").strip()
        val = _parse_float(v)
        if val is None:
            continue
        dt: date | None = None
        if len(ps) == 7 and ps[4] == "-":
            if ps[5] == "Q":
                q = int(ps[6])
                dt = date(int(ps[:4]), q * 3, 1)
            else:
                dt = date(int(ps[:4]), int(ps[5:7]), 1)
        if dt and dt >= min_date:
            res[dt] = val
    return res


def collect_bea(today: date, prev_series: dict[str, Any]) -> tuple[dict[str, Any], list[tuple[date, float]], bool]:
    min_12y = date(today.year - 12, 1, 1)
    min_10y = date(today.year - 10, 1, 1)
    raw: dict[str, dict[date, float]] = {}
    ok_count = 0
    with concurrent.futures.ThreadPoolExecutor(max_workers=5) as pool:
        fmap = {pool.submit(_fetch_dbnomics_series, url, min_12y): key for key, url in BEA_SERIES.items()}
        for fut in concurrent.futures.as_completed(fmap):
            key = fmap[fut]
            try:
                raw[key] = fut.result()
                if raw[key]:
                    ok_count += 1
            except Exception as exc:
                log_warn(f"BEA {key}: {exc}")
                raw[key] = {}

    gdp_nom_tri_map = {d: v / 1_000_000.0 for d, v in raw["gdp_nom"].items()}
    computed = {
        "core_pce_mom": _compute_mom(raw["core_pce_idx"], min_10y),
        "core_pce_yoy": _compute_yoy(raw["core_pce_idx"], min_10y),
        "pce_mom": _compute_mom(raw["pce_idx"], min_10y),
        "pce_yoy": _compute_yoy(raw["pce_idx"], min_10y),
        "pce_real_idx": _to_pairs(raw["pce_real_idx"], min_date=min_10y, decimals=3),
        "pce_real_mom": _compute_mom(raw["pce_real_idx"], min_10y),
        "gdp_qoq": _to_pairs(raw["gdp_qoq"], min_date=min_10y, decimals=2),
        "gdp_nominal_tri": _to_pairs(gdp_nom_tri_map, min_date=min_10y, decimals=3),
    }
    out: dict[str, Any] = {}
    for k, pts in computed.items():
        if pts:
            out[k] = pts
        elif k in prev_series:
            out[k] = prev_series[k]

    # Meta oficial de inflação de longo prazo do FOMC (2,00% a.a.)
    end_meta = date(today.year, today.month, 1)
    if out.get("core_pce_yoy"):
        end_meta = max(end_meta, parse_br_date(out["core_pce_yoy"][-1][0]))
    meta_pts: list[list[Any]] = []
    cur = months_ago(end_meta, 35)
    while cur <= end_meta:
        meta_pts.append([br_date(cur), 2.0])
        ny, nm = (cur.year + 1, 1) if cur.month == 12 else (cur.year, cur.month + 1)
        cur = date(ny, nm, 1)
    out["fed_meta"] = meta_pts

    if gdp_nom_tri_map:
        gdp_pts = sorted(gdp_nom_tri_map.items())
    elif prev_series.get("gdp_nominal_tri"):
        gdp_pts = [(parse_br_date(p[0]), float(p[1])) for p in prev_series["gdp_nominal_tri"]]
    else:
        gdp_pts = []
    return out, gdp_pts, ok_count > 0


def _build_act360_daily(by_date: dict[date, float]) -> list[list[Any]]:
    dates = sorted(by_date)
    out: list[list[Any]] = []
    for i, dt in enumerate(dates):
        rate = by_date[dt]
        delta_days = 1 if i == 0 else max(1, min(7, (dt - dates[i - 1]).days))
        daily_pct = rate * delta_days / 360.0
        out.append([br_date(dt), round(daily_pct, 6)])
    return out


def collect_nyfed(
    today: date,
    prev_series: dict[str, Any],
    prev_fomc: dict[str, Any],
) -> tuple[dict[str, Any], dict[str, Any], bool]:
    start_10y = years_ago(today, 10).isoformat()
    start_3y = years_ago(today, 3).isoformat()
    end_iso = today.isoformat()
    effr_url = f"https://markets.newyorkfed.org/api/rates/unsecured/effr/search.json?startDate={start_10y}&endDate={end_iso}"
    sofr_url = f"https://markets.newyorkfed.org/api/rates/secured/sofr/search.json?startDate={start_3y}&endDate={end_iso}"

    out: dict[str, Any] = {}
    fomc = dict(prev_fomc) if prev_fomc else {}
    ok_any = False

    try:
        payload = fetch_json(effr_url, tries=2)
        rows = payload.get("refRates") or []
        effr_map: dict[date, float] = {}
        latest_target: tuple[date, float, float] | None = None
        for r in rows:
            d_raw = str(r.get("effectiveDate") or "")[:10]
            rate = _parse_float(r.get("percentRate"))
            if not d_raw or rate is None:
                continue
            dt = date.fromisoformat(d_raw)
            effr_map[dt] = rate
            t_from = _parse_float(r.get("targetRateFrom"))
            t_to = _parse_float(r.get("targetRateTo"))
            if t_from is not None and t_to is not None:
                if latest_target is None or dt >= latest_target[0]:
                    latest_target = (dt, t_from, t_to)
        if effr_map:
            out["effr"] = _to_pairs(effr_map, decimals=3)
            out["effr_ad"] = _build_act360_daily(effr_map)
            ok_any = True
        if latest_target:
            fomc = {
                "targetFrom": round(latest_target[1], 3),
                "targetTo": round(latest_target[2], 3),
                "asOf": br_date(latest_target[0]),
            }
    except Exception as exc:
        log_warn(f"NY Fed EFFR: {exc}")

    try:
        payload = fetch_json(sofr_url, tries=2)
        rows = payload.get("refRates") or []
        sofr_map: dict[date, float] = {}
        for r in rows:
            d_raw = str(r.get("effectiveDate") or "")[:10]
            rate = _parse_float(r.get("percentRate"))
            if not d_raw or rate is None:
                continue
            sofr_map[date.fromisoformat(d_raw)] = rate
        if sofr_map:
            out["sofr"] = _to_pairs(sofr_map, decimals=3)
            out["sofr_ad"] = _build_act360_daily(sofr_map)
            ok_any = True
    except Exception as exc:
        log_warn(f"NY Fed SOFR: {exc}")

    for k in ("effr", "effr_ad", "sofr", "sofr_ad"):
        if k not in out and k in prev_series:
            out[k] = prev_series[k]
    return out, fomc, ok_any


def _parse_treasury_csv(text: str) -> dict[date, dict[str, float]]:
    reader = csv.DictReader(io.StringIO(text))
    by_date: dict[date, dict[str, float]] = {}
    for row in reader:
        norm = {k.strip().upper(): v for k, v in row.items() if k}
        d_raw = (norm.get("DATE") or "").strip()
        if not d_raw:
            continue
        try:
            dt = datetime.strptime(d_raw, "%m/%d/%Y").date()
        except ValueError:
            continue
        vals: dict[str, float] = {}
        for k, v in norm.items():
            if k == "DATE":
                continue
            fv = _parse_float(v)
            if fv is not None:
                vals[k] = fv
        if vals:
            by_date[dt] = vals
    return by_date


def _nearest_value(series_map: dict[date, float], target: date, max_gap_days: int = 20) -> float | None:
    if not series_map:
        return None
    le = [d for d in series_map if d <= target]
    if le:
        best = max(le)
        if (target - best).days <= max_gap_days:
            return series_map[best]
    closest = min(series_map, key=lambda d: abs((d - target).days))
    if abs((closest - target).days) <= max_gap_days:
        return series_map[closest]
    return None


def collect_treasury(
    today: date,
    prev_series: dict[str, Any],
    prev_tsy: dict[str, Any],
    prev_exp: dict[str, Any],
) -> tuple[dict[str, Any], dict[str, Any], dict[str, Any], bool]:
    years = [today.year - 1, today.year]
    nom_all: dict[date, dict[str, float]] = {}
    tips_all: dict[date, dict[str, float]] = {}

    for yr in years:
        nom_url = (
            f"https://home.treasury.gov/resource-center/data-chart-center/interest-rates/"
            f"daily-treasury-rates.csv/{yr}/all?type=daily_treasury_yield_curve&field_tdr_date_value={yr}&page&_format=csv"
        )
        tips_url = (
            f"https://home.treasury.gov/resource-center/data-chart-center/interest-rates/"
            f"daily-treasury-rates.csv/{yr}/all?type=daily_treasury_real_yield_curve&field_tdr_date_value={yr}&page&_format=csv"
        )
        try:
            nom_all.update(_parse_treasury_csv(_fetch_text(nom_url, tries=2)))
        except Exception as exc:
            log_warn(f"US Treasury nominal {yr}: {exc}")
        try:
            tips_all.update(_parse_treasury_csv(_fetch_text(tips_url, tries=2)))
        except Exception as exc:
            log_warn(f"US Treasury TIPS {yr}: {exc}")

    out: dict[str, Any] = {}
    tsy = prev_tsy or {"asOf": "", "source": "U.S. Department of the Treasury", "vertices": []}
    exp = prev_exp or {"asOf": "", "rows": []}
    min_24m = months_ago(today, 24)
    ok = False

    if nom_all:
        nom_dates = sorted(nom_all)
        cur_dt = nom_dates[-1]
        prev_dt = nom_dates[-2] if len(nom_dates) >= 2 else cur_dt
        cur_row = nom_all[cur_dt]
        prev_row = nom_all[prev_dt]

        vertices: list[list[Any]] = []
        for col, label, yr_frac, du in TSY_VERTICES:
            cu = col.upper()
            r_cur = cur_row.get(cu)
            if r_cur is None:
                continue
            r_prev = prev_row.get(cu, r_cur)
            chg_bps = round((r_cur - r_prev) * 100.0, 1)
            vertices.append([label, du, round(r_cur, 3), 0.0, chg_bps, round(yr_frac, 4)])

        for i, row in enumerate(vertices):
            if i == 0:
                row[3] = row[2]
            else:
                p = vertices[i - 1]
                t1, r1 = p[5], p[2] / 100.0
                t2, r2 = row[5], row[2] / 100.0
                f1 = (1.0 + r1) ** t1
                f2 = (1.0 + r2) ** t2
                fwd = ((f2 / f1) ** (1.0 / (t2 - t1)) - 1.0) * 100.0
                row[3] = round(fwd, 3)

        if vertices:
            tsy = {
                "asOf": cur_dt.isoformat(),
                "source": "U.S. Department of the Treasury",
                "vertices": vertices,
            }
            ok = True

        us3m = {d: r["3 MO"] for d, r in nom_all.items() if "3 MO" in r}
        us2y = {d: r["2 YR"] for d, r in nom_all.items() if "2 YR" in r}
        us5y = {d: r["5 YR"] for d, r in nom_all.items() if "5 YR" in r}
        us10y = {d: r["10 YR"] for d, r in nom_all.items() if "10 YR" in r}
        us30y = {d: r["30 YR"] for d, r in nom_all.items() if "30 YR" in r}
        spread_10_2 = {d: (us10y[d] - us2y[d]) * 100.0 for d in us10y if d in us2y}

        out["us3m"] = _to_pairs(us3m, min_date=min_24m, decimals=3)
        out["us2y"] = _to_pairs(us2y, min_date=min_24m, decimals=3)
        out["us10y"] = _to_pairs(us10y, min_date=min_24m, decimals=3)
        out["us30y"] = _to_pairs(us30y, min_date=min_24m, decimals=3)

        tips5y = {d: r["5 YR"] for d, r in tips_all.items() if "5 YR" in r}
        tips10y = {d: r["10 YR"] for d, r in tips_all.items() if "10 YR" in r}
        tips30y = {d: r["30 YR"] for d, r in tips_all.items() if "30 YR" in r}
        be5y = {d: us5y[d] - tips5y[d] for d in us5y if d in tips5y}
        be10y = {d: us10y[d] - tips10y[d] for d in us10y if d in tips10y}

        if tips5y:
            out["tips5y"] = _to_pairs(tips5y, min_date=min_24m, decimals=3)
        if tips10y:
            out["tips10y"] = _to_pairs(tips10y, min_date=min_24m, decimals=3)
        if tips30y:
            out["tips30y"] = _to_pairs(tips30y, min_date=min_24m, decimals=3)
        if be5y:
            out["breakeven5y"] = _to_pairs(be5y, min_date=min_24m, decimals=3)
        if be10y:
            out["breakeven10y"] = _to_pairs(be10y, min_date=min_24m, decimals=3)

        ref_dt = cur_dt
        specs = [
            ("Inflação Implícita 5Y (Breakeven)", "%", be5y, 2),
            ("Inflação Implícita 10Y (Breakeven)", "%", be10y, 2),
            ("Juro Real 5Y (TIPS)", "%", tips5y, 2),
            ("Juro Real 10Y (TIPS)", "%", tips10y, 2),
            ("Treasury Nominal 2Y", "%", us2y, 2),
            ("Treasury Nominal 10Y", "%", us10y, 2),
            ("Inclinação 2Y → 10Y", "bps", spread_10_2, 1),
        ]
        exp_rows = []
        for label, unit, smap, dec in specs:
            if not smap:
                continue
            now_v = _nearest_value(smap, ref_dt, max_gap_days=10)
            w1_v = _nearest_value(smap, ref_dt - timedelta(days=7), max_gap_days=10)
            w4_v = _nearest_value(smap, ref_dt - timedelta(days=28), max_gap_days=12)
            y1_v = _nearest_value(smap, ref_dt - timedelta(days=365), max_gap_days=20)
            exp_rows.append(
                {
                    "label": label,
                    "unit": unit,
                    "now": round(now_v, dec) if now_v is not None else None,
                    "w1": round(w1_v, dec) if w1_v is not None else None,
                    "w4": round(w4_v, dec) if w4_v is not None else None,
                    "y1": round(y1_v, dec) if y1_v is not None else None,
                }
            )
        if exp_rows:
            exp = {"asOf": ref_dt.isoformat(), "rows": exp_rows}

    for k in ("us3m", "us2y", "us10y", "us30y", "tips5y", "tips10y", "tips30y", "breakeven5y", "breakeven10y"):
        if k not in out and k in prev_series:
            out[k] = prev_series[k]
    return out, tsy, exp, ok


def _match_gdp(target: date, gdp_pts: list[tuple[date, float]]) -> float | None:
    if not gdp_pts:
        return None
    chosen: float | None = None
    for dt, val in gdp_pts:
        if dt <= target:
            chosen = val
        else:
            break
    return chosen if chosen is not None else gdp_pts[0][1]


def collect_fiscal(
    today: date,
    gdp_pts: list[tuple[date, float]],
    prev_series: dict[str, Any],
) -> tuple[dict[str, Any], bool]:
    debt_url = "https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v2/accounting/od/debt_to_penny?sort=-record_date&page[size]=800"
    mts_url = "https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v1/accounting/mts/mts_table_1?sort=-record_date&page[size]=260"

    out: dict[str, Any] = {}
    ok_any = False

    try:
        payload = fetch_json(debt_url, tries=2)
        rows = payload.get("data") or []
        by_ym: dict[tuple[int, int], tuple[date, float]] = {}
        for r in rows:
            d_raw = str(r.get("record_date") or "")[:10]
            amt = _parse_float(r.get("tot_pub_debt_out_amt"))
            if not d_raw or amt is None:
                continue
            dt = date.fromisoformat(d_raw)
            ym = (dt.year, dt.month)
            prev = by_ym.get(ym)
            if prev is None or dt > prev[0]:
                by_ym[ym] = (dt, amt / 1_000_000_000_000.0)
        debt_tri_map = {dt: val for dt, val in by_ym.values()}
        if debt_tri_map:
            out["debt_tri"] = _to_pairs(debt_tri_map, decimals=3)
            debt_gdp_map: dict[date, float] = {}
            for dt, val in debt_tri_map.items():
                gdp = _match_gdp(dt, gdp_pts)
                if gdp and gdp > 0:
                    debt_gdp_map[dt] = (val / gdp) * 100.0
            if debt_gdp_map:
                out["debt_gdp"] = _to_pairs(debt_gdp_map, decimals=2)
            ok_any = True
    except Exception as exc:
        log_warn(f"US Fiscal debt_to_penny: {exc}")

    try:
        payload = fetch_json(mts_url, tries=2)
        rows = payload.get("data") or []
        grouped: dict[str, list[dict[str, Any]]] = {}
        for r in rows:
            rd = str(r.get("record_date") or "")[:10]
            if rd:
                grouped.setdefault(rd, []).append(r)

        monthly_bal: dict[tuple[int, int], float] = {}
        for rd in sorted(grouped):
            grp = sorted(grouped[rd], key=lambda x: int(x.get("line_code_nbr") or 0))
            cur_fy: int | None = None
            for r in grp:
                desc = str(r.get("classification_desc") or "").strip()
                m_fy = _RE_FY.match(desc)
                if m_fy:
                    cur_fy = int(m_fy.group(1))
                    continue
                if cur_fy is None:
                    continue
                mo = EN_MONTHS.get(desc.lower())
                if not mo:
                    continue
                rcpt = _parse_float(r.get("current_month_gross_rcpt_amt"))
                outly = _parse_float(r.get("current_month_gross_outly_amt"))
                if rcpt is None or outly is None:
                    continue
                cal_year = cur_fy - 1 if mo >= 10 else cur_fy
                monthly_bal[(cal_year, mo)] = rcpt - outly

        bal_tri_map: dict[date, float] = {}
        bal_gdp_map: dict[date, float] = {}
        for yr, mo in sorted(monthly_bal):
            total_12 = 0.0
            complete = True
            for back in range(12):
                idx = yr * 12 + (mo - 1) - back
                key = (idx // 12, (idx % 12) + 1)
                if key not in monthly_bal:
                    complete = False
                    break
                total_12 += monthly_bal[key]
            if not complete:
                continue
            dt = date(yr, mo, 1)
            tri = total_12 / 1_000_000_000_000.0
            bal_tri_map[dt] = tri
            gdp = _match_gdp(dt, gdp_pts)
            if gdp and gdp > 0:
                bal_gdp_map[dt] = (tri / gdp) * 100.0

        min_28m = months_ago(today, 28)
        if bal_tri_map:
            out["fiscal_bal_12m_tri"] = _to_pairs(bal_tri_map, min_date=min_28m, decimals=3)
            ok_any = True
        if bal_gdp_map:
            out["fiscal_bal_12m_gdp"] = _to_pairs(bal_gdp_map, min_date=min_28m, decimals=2)
    except Exception as exc:
        log_warn(f"US Fiscal mts_table_1: {exc}")

    for k in ("debt_tri", "debt_gdp", "fiscal_bal_12m_tri", "fiscal_bal_12m_gdp"):
        if k not in out and k in prev_series:
            out[k] = prev_series[k]
    return out, ok_any


def _fetch_yahoo_daily(symbol_encoded: str, min_date: date | None = None, decimals: int = 3) -> list[list[Any]]:
    url = f"https://query1.finance.yahoo.com/v8/finance/chart/{symbol_encoded}?range=10y&interval=1d"
    payload = fetch_json(url, tries=2)
    res_list = (payload.get("chart") or {}).get("result") or []
    if not res_list:
        raise ValueError(f"resultado vazio do Yahoo para {symbol_encoded}")
    res = res_list[0]
    timestamps = res.get("timestamp") or []
    closes = ((res.get("indicators") or {}).get("quote") or [{}])[0].get("close") or []
    by_date: dict[date, float] = {}
    for ts, cl in zip(timestamps, closes):
        val = _parse_float(cl)
        if ts is None or val is None:
            continue
        dt = datetime.fromtimestamp(int(ts), tz=NY_TZ).date()
        by_date[dt] = val
    return _to_pairs(by_date, min_date=min_date, decimals=decimals)


def collect_yahoo(today: date, prev_series: dict[str, Any]) -> tuple[dict[str, Any], bool]:
    min_10y = years_ago(today, 10)
    min_24m = months_ago(today, 24)
    specs = {
        "dxy": ("DX-Y.NYB", min_10y, 3),
        "vix": ("%5EVIX", min_24m, 2),
        "sp500": ("%5EGSPC", min_10y, 2),
    }
    out: dict[str, Any] = {}
    ok_count = 0
    with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
        fmap = {pool.submit(_fetch_yahoo_daily, sym, mdt, dec): k for k, (sym, mdt, dec) in specs.items()}
        for fut in concurrent.futures.as_completed(fmap):
            k = fmap[fut]
            try:
                pts = fut.result()
                if pts:
                    out[k] = pts
                    ok_count += 1
            except Exception as exc:
                log_warn(f"Yahoo {k}: {exc}")
                if k in prev_series:
                    out[k] = prev_series[k]
    return out, ok_count > 0


def collect_us_calendar(today: date, prev_cal: dict[str, Any]) -> tuple[dict[str, Any], bool]:
    end_date = today + timedelta(days=7)
    url = (
        "https://economic-calendar.tradingview.com/events"
        f"?from={today.isoformat()}T00:00:00.000Z"
        f"&to={end_date.isoformat()}T23:59:59.000Z"
        "&countries=US"
    )
    headers = {
        "Origin": "https://www.tradingview.com",
        "Referer": "https://www.tradingview.com/",
    }
    impact_rank = {"alto": 0, "medio": 1, "baixo": 2}
    try:
        payload = fetch_json(url, headers=headers, tries=2)
        raw_events = payload.get("result") if isinstance(payload, dict) else None
        if not isinstance(raw_events, list):
            raise ValueError("lista result ausente no calendário EUA")
        events: list[dict[str, str]] = []
        seen: set[tuple[str, str, str]] = set()
        for ev in raw_events:
            if str(ev.get("country") or "").upper() != "US":
                continue
            raw_title = str(ev.get("title") or "").strip()
            if not raw_title:
                continue
            low_title = raw_title.lower()
            if any(noise in low_title for noise in NOISE_SUBSTRINGS):
                continue
            raw_date = str(ev.get("date") or "")
            if not raw_date:
                continue
            try:
                dt_utc = datetime.fromisoformat(raw_date.replace("Z", "+00:00"))
            except ValueError:
                continue
            dt_brt = dt_utc.astimezone(BRT)
            ev_date = dt_brt.strftime("%Y-%m-%d")
            if ev_date < today.isoformat() or ev_date > end_date.isoformat():
                continue
            ev_time = dt_brt.strftime("%H:%M")
            title = translate_title(raw_title, "US")
            dedup = (ev_date, ev_time, title.lower())
            if dedup in seen:
                continue
            seen.add(dedup)
            unit = ev.get("unit")
            scale = ev.get("scale")
            events.append(
                {
                    "date": ev_date,
                    "time": ev_time,
                    "country": "EUA",
                    "title": title,
                    "impact": map_impact(ev.get("importance"), raw_title, title, "US"),
                    "prev": format_cal_value(ev.get("previous"), unit, scale),
                    "forecast": format_cal_value(ev.get("forecast"), unit, scale),
                    "actual": format_cal_value(ev.get("actual"), unit, scale),
                }
            )
        events.sort(key=lambda e: (e["date"], e["time"], impact_rank.get(e["impact"], 9), e["title"]))
        return {
            "from": today.isoformat(),
            "to": end_date.isoformat(),
            "source": "TradingView",
            "events": events,
        }, True
    except Exception as exc:
        log_warn(f"Calendário EUA TradingView: {exc}")
        return prev_cal or {"from": today.isoformat(), "to": end_date.isoformat(), "source": "", "events": []}, False


def collect_jobless_claims(today: date, prev_series: dict[str, Any]) -> tuple[dict[str, Any], bool]:
    """Coleta histórico semanal de Pedidos Iniciais por Seguro-Desemprego (U.S. DOL via TradingView)."""
    min_keep = today - timedelta(days=760)
    claims_map: dict[date, float] = {}
    prev_raw = prev_series.get("initial_claims") or []
    for pair in prev_raw:
        try:
            dt = parse_br_date(pair[0])
            val = float(pair[1])
            if dt >= min_keep and not math.isnan(val):
                claims_map[dt] = val
        except Exception:
            continue

    num_chunks = 2 if len(claims_map) >= 80 else 13
    headers = {
        "Origin": "https://www.tradingview.com",
        "Referer": "https://www.tradingview.com/",
    }

    def _fetch_chunk(idx: int) -> list[tuple[date, float]]:
        d1 = today - timedelta(days=60 * idx)
        d0 = d1 - timedelta(days=59)
        url = (
            "https://economic-calendar.tradingview.com/events"
            f"?from={d0.isoformat()}T00:00:00.000Z"
            f"&to={d1.isoformat()}T23:59:59.000Z"
            "&countries=US"
        )
        payload = fetch_json(url, headers=headers, tries=2)
        items = payload.get("result") if isinstance(payload, dict) else None
        if not isinstance(items, list):
            return []
        found: list[tuple[date, float]] = []
        for ev in items:
            if str(ev.get("title") or "").strip().lower() != "initial jobless claims":
                continue
            act = _parse_float(ev.get("actual"))
            raw_dt = str(ev.get("date") or "")
            if act is None or not raw_dt:
                continue
            try:
                dt_brt = datetime.fromisoformat(raw_dt.replace("Z", "+00:00")).astimezone(BRT).date()
            except ValueError:
                continue
            val_k = act / 1000.0 if act >= 10000.0 else act
            found.append((dt_brt, val_k))
        return found

    ok_chunks = 0
    with concurrent.futures.ThreadPoolExecutor(max_workers=5) as pool:
        futs = [pool.submit(_fetch_chunk, i) for i in range(num_chunks)]
        for fut in concurrent.futures.as_completed(futs):
            try:
                for dt, val_k in fut.result():
                    if dt >= min_keep:
                        claims_map[dt] = val_k
                ok_chunks += 1
            except Exception as exc:
                log_warn(f"US Initial Jobless Claims chunk: {exc}")

    out: dict[str, Any] = {}
    if claims_map:
        ordered_dates = sorted(claims_map)
        out["initial_claims"] = _to_pairs(claims_map, min_date=min_keep, decimals=1)
        ma4_map: dict[date, float] = {}
        for i, dt in enumerate(ordered_dates):
            if i >= 3:
                window_vals = [claims_map[ordered_dates[j]] for j in range(i - 3, i + 1)]
                ma4_map[dt] = sum(window_vals) / 4.0
        if ma4_map:
            out["initial_claims_ma4"] = _to_pairs(ma4_map, min_date=min_keep, decimals=2)
    else:
        for k in ("initial_claims", "initial_claims_ma4"):
            if k in prev_series:
                out[k] = prev_series[k]
    return out, (ok_chunks > 0 and bool(out.get("initial_claims")))


def load_existing() -> dict[str, Any]:
    if not MACRO_EUA_JSON_PATH.exists():
        return {}
    try:
        return json.loads(MACRO_EUA_JSON_PATH.read_text(encoding="utf-8"))
    except Exception as exc:
        log_warn(f"Não foi possível ler {MACRO_EUA_JSON_PATH}: {exc}")
        return {}


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    now_utc = datetime.now(timezone.utc)
    today_brt = now_utc.astimezone(BRT).date()
    prev = load_existing()
    prev_series = prev.get("series") if isinstance(prev.get("series"), dict) else {}

    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
        f_bls = pool.submit(collect_bls, today_brt, prev_series)
        f_bea = pool.submit(collect_bea, today_brt, prev_series)
        f_nyf = pool.submit(collect_nyfed, today_brt, prev_series, prev.get("fomc") or {})
        f_tsy = pool.submit(
            collect_treasury,
            today_brt,
            prev_series,
            prev.get("treasury") or {},
            prev.get("expectations") or {},
        )
        f_yah = pool.submit(collect_yahoo, today_brt, prev_series)
        f_cal = pool.submit(collect_us_calendar, today_brt, prev.get("calendar") or {})
        f_clm = pool.submit(collect_jobless_claims, today_brt, prev_series)

        bea_s, gdp_pts, bea_ok = f_bea.result()
        f_fisc = pool.submit(collect_fiscal, today_brt, gdp_pts, prev_series)

        bls_s, bls_ok = f_bls.result()
        nyf_s, fomc, nyf_ok = f_nyf.result()
        tsy_s, tsy, exp, tsy_ok = f_tsy.result()
        yah_s, yah_ok = f_yah.result()
        cal, cal_ok = f_cal.result()
        clm_s, clm_ok = f_clm.result()
        fisc_s, fisc_ok = f_fisc.result()

    if not any([bls_ok, bea_ok, nyf_ok, tsy_ok, fisc_ok, yah_ok, cal_ok, clm_ok]) and not prev:
        log_warn("Todas as fontes do Macro EUA falharam e não há snapshot anterior.")
        return 1

    series: dict[str, Any] = {}
    for chunk in (bls_s, bea_s, nyf_s, tsy_s, fisc_s, yah_s, clm_s):
        series.update(chunk)

    payload = {
        "updatedAt": now_utc.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "fomc": fomc,
        "series": series,
        "treasury": tsy,
        "expectations": exp,
        "calendar": cal,
    }
    STORAGE_DIR.mkdir(parents=True, exist_ok=True)
    MACRO_EUA_JSON_PATH.write_text(
        json.dumps(payload, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )
    print(
        f"Snapshot Macro EUA atualizado em {MACRO_EUA_JSON_PATH}: "
        f"series={len(series)} (bls={bls_ok}, bea={bea_ok}, nyfed={nyf_ok}, tsy={tsy_ok}, fiscal={fisc_ok}, yahoo={yah_ok}, claims={clm_ok}), "
        f"treasury={len(tsy.get('vertices') or [])} vértices, "
        f"expect={len(exp.get('rows') or [])} linhas, "
        f"cal={len(cal.get('events') or [])} eventos."
    )
    return 0


def ensure_snapshot() -> None:
    if MACRO_EUA_JSON_PATH.exists():
        return
    refresh_macro_eua()


def refresh_macro_eua() -> dict[str, Any]:
    rc = main()
    data = load_existing()
    return {
        "ok": rc == 0 and bool(data),
        "updatedAt": data.get("updatedAt"),
        "seriesCount": len(data.get("series") or {}),
        "treasuryVertices": len((data.get("treasury") or {}).get("vertices") or []),
        "calendarEvents": len((data.get("calendar") or {}).get("events") or []),
    }


if __name__ == "__main__":
    raise SystemExit(main())
