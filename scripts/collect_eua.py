#!/usr/bin/env python3
"""Coletor oficial de dados macroeconômicos dos EUA (stdlib puro, zero API keys).

Gera storage/macro_eua.json usando exclusivamente sites governamentais, TradingView e Investing.com:
- U.S. BLS (api.bls.gov): CPI, Core CPI, PPI, Taxa de Desemprego, Nonfarm Payrolls, AHE e JOLTS
- U.S. BEA (apps.bea.gov): Core PCE, PCE Headline, Consumo Real (PCE), PIB Real t/t anualizado e PIB Nominal
- NY Fed (markets.newyorkfed.org): EFFR (+ faixa meta do FOMC) e SOFR (com taxa diária ACT/360)
- Federal Reserve Board (www.federalreserve.gov): Livro Bege (Beige Book)
- U.S. Department of the Treasury (home.treasury.gov & api.fiscaldata.treasury.gov): Curvas Nominal/TIPS, Breakevens, Dívida Pública e Resultado Fiscal 12m
- Investing.com & TradingView: Índice Dólar (DXY), VIX, S&P 500, Séries Semanais (U.S. DOL Seguro-Desemprego / U.S. EIA Petróleo) e Calendário Econômico
"""

from __future__ import annotations

import concurrent.futures
import csv
import html as html_lib
import io
import json
import base64
import math
import os
import socket
import ssl
import struct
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
    BROWSER_UA,
    BRT,
    NOISE_SUBSTRINGS,
    USER_AGENT,
    br_date,
    collect_calendar_investing,
    fetch_investing_historical,
    fetch_json,
    fetch_tradingview_scan,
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
BLS_URL_V2 = "https://api.bls.gov/publicAPI/v2/timeseries/data/"
FRED_OBS_URL = "https://api.stlouisfed.org/fred/series/observations"
BLS_TO_FRED = {
    "CUSR0000SA0": "CPIAUCSL",
    "CUUR0000SA0": "CPIAUCNS",
    "CUSR0000SA0L1E": "CPILFESL",
    "CUUR0000SA0L1E": "CPILFENS",
    "WPSFD4": "PPIFIS",
    "LNS14000000": "UNRATE",
    "CES0000000001": "PAYEMS",
    "CES0500000003": "CES0500000003",
    "JTS000000000000000JOL": "JTSJOL",
}
BLS_SERIES = [
    "CUSR0000SA0",            # CPI Headline SA
    "CUUR0000SA0",            # CPI Headline NSA
    "CUSR0000SA0L1E",         # Core CPI SA
    "CUUR0000SA0L1E",         # Core CPI NSA
    "WPSFD4",                 # PPI Final Demand SA
    "WPUFD4",                 # PPI Final Demand NSA (12m YoY)
    "LNS14000000",            # Unemployment Rate SA
    "CES0000000001",          # Total Nonfarm Payrolls SA (thousands)
    "CES0500000003",          # Average Hourly Earnings, Total Private SA (USD/h)
    "JTS000000000000000JOL",  # JOLTS Job Openings, Total Nonfarm SA (thousands)
]

BEA_MONTHLY_URL = "https://apps.bea.gov/national/Release/TXT/NipaDataM.txt"
BEA_QUARTERLY_URL = "https://apps.bea.gov/national/Release/TXT/NipaDataQ.txt"
BEA_MONTHLY_CODES = {
    "DPCCRG": "core_pce_idx",   # NIPA T20804: PCE Price Index ex Food & Energy
    "DPCERG": "pce_idx",        # NIPA T20804: PCE Price Index Headline
    "DPCERA": "pce_real_idx",   # NIPA T20803: Real PCE Quantity Index
}
BEA_QUARTERLY_CODES = {
    "A191RL": "gdp_qoq",        # NIPA T10101: Real GDP % change SAAR
    "A191RC": "gdp_nom",        # NIPA T10105: Nominal GDP (millions USD)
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


def _tv_ws_pack(m: str, p: list[Any]) -> bytes:
    s = json.dumps({"m": m, "p": p}, separators=(",", ":"))
    return f"~m~{len(s)}~m~{s}".encode("utf-8")


def _tv_ws_send(sock: ssl.SSLSocket, payload: bytes) -> None:
    mask = os.urandom(4)
    n = len(payload)
    hdr = bytearray([0x81])
    if n < 126:
        hdr.append(0x80 | n)
    elif n < 65536:
        hdr.append(0x80 | 126)
        hdr.extend(struct.pack("!H", n))
    else:
        hdr.append(0x80 | 127)
        hdr.extend(struct.pack("!Q", n))
    hdr.extend(mask)
    sock.sendall(bytes(hdr) + bytes(b ^ mask[i % 4] for i, b in enumerate(payload)))


def _tv_ws_recv(sock: ssl.SSLSocket) -> str | None:
    def exact(k: int) -> bytes:
        buf = bytearray()
        while len(buf) < k:
            chunk = sock.recv(k - len(buf))
            if not chunk:
                raise EOFError("ws eof")
            buf.extend(chunk)
        return bytes(buf)

    b1, b2 = exact(2)
    ln = b2 & 0x7F
    if ln == 126:
        ln = struct.unpack("!H", exact(2))[0]
    elif ln == 127:
        ln = struct.unpack("!Q", exact(8))[0]
    if b2 & 0x80:
        exact(4)
    data = exact(ln)
    op = b1 & 0x0F
    if op == 0x8:
        raise EOFError("ws close")
    if op == 0x9:
        return None
    return data.decode("utf-8", errors="replace")


_LAST_YAHOO_VOL: dict[str, int] = {}

def _fetch_yahoo_ohlc(symbol: str, interval: str = "5", count: int = 240) -> list[list[float]]:
    """Coleta candles OHLCV intraday/estendidos via Yahoo Finance (6L=F e EWZ, ~0.6s, 10m delay CME)."""
    sym_u = (symbol or "").upper().strip()
    if "6L1" in sym_u or sym_u == "6L=F":
        y_sym = "6L=F"
    elif "EWZ" in sym_u:
        y_sym = "EWZ"
    else:
        y_sym = sym_u.split(":")[-1]

    iv_map = {
        "1": ("1m", "5d"),
        "5": ("5m", "5d"),
        "15": ("15m", "1mo"),
        "60": ("60m", "3mo"),
        "1D": ("1d", "1y"),
    }
    y_iv, y_rng = iv_map.get(str(interval), ("5m", "5d"))

    last_err = None
    for host in ("query1.finance.yahoo.com", "query2.finance.yahoo.com"):
        url = f"https://{host}/v8/finance/chart/{y_sym}?interval={y_iv}&range={y_rng}&includePrePost=true"
        try:
            req = urllib.request.Request(
                url,
                headers={
                    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36",
                    "Accept": "application/json",
                },
            )
            with urllib.request.urlopen(req, timeout=8) as r:
                data = json.loads(r.read().decode("utf-8"))
            res_list = (data.get("chart") or {}).get("result") or []
            if not res_list:
                continue
            res = res_list[0]
            _rmv = (res.get("meta") or {}).get("regularMarketVolume")
            if _rmv is not None and float(_rmv) > 0:
                _LAST_YAHOO_VOL[y_sym] = int(float(_rmv))
            ts_list = res.get("timestamp") or []
            q_list = ((res.get("indicators") or {}).get("quote") or [{}])[0]
            opens = q_list.get("open") or []
            highs = q_list.get("high") or []
            lows = q_list.get("low") or []
            closes = q_list.get("close") or []
            vols = q_list.get("volume") or []
            by_ts: dict[int, list[float]] = {}
            for i, t in enumerate(ts_list):
                if t is None or i >= len(closes) or closes[i] is None:
                    continue
                c = float(closes[i])
                o = float(opens[i]) if (i < len(opens) and opens[i] is not None) else c
                h = float(highs[i]) if (i < len(highs) and highs[i] is not None) else max(o, c)
                l = float(lows[i]) if (i < len(lows) and lows[i] is not None) else min(o, c)
                v = float(vols[i]) if (i < len(vols) and vols[i] is not None) else 0.0
                if c <= 0:
                    continue
                ti = int(t)
                by_ts[ti] = [ti, round(o, 6), round(h, 6), round(l, 6), round(c, 6), round(v, 2)]
            if by_ts:
                ordered = [by_ts[k] for k in sorted(by_ts)]
                return ordered[-int(count):] if count and len(ordered) > int(count) else ordered
        except Exception as exc:
            last_err = exc
    if last_err:
        raise last_err
    return []


def fetch_tv_ohlc(symbol: str = "CME:6L1!", interval: str = "5", count: int = 240) -> list[list[float]]:
    """Coleta candles OHLCV reais via Yahoo Finance (primario rapido) com fallback TV WS (deadline 5s)."""
    try:
        y_bars = _fetch_yahoo_ohlc(symbol, interval, count)
        if y_bars:
            return y_bars
    except Exception:
        pass

    # Fallback TradingView WS (com buffer corrigido e deadline rigido de 5s)
    ctx = ssl.create_default_context()
    raw_sock = socket.create_connection(("data.tradingview.com", 443), timeout=5)
    sock = ctx.wrap_socket(raw_sock, server_hostname="data.tradingview.com")
    sock.settimeout(3)
    try:
        key = base64.b64encode(os.urandom(16)).decode("ascii")
        req = (
            "GET /socket.io/websocket?from=chart%2F HTTP/1.1\r\n"
            "Host: data.tradingview.com\r\n"
            "Upgrade: websocket\r\n"
            "Connection: Upgrade\r\n"
            f"Sec-WebSocket-Key: {key}\r\n"
            "Sec-WebSocket-Version: 13\r\n"
            "Origin: https://www.tradingview.com\r\n"
            "User-Agent: Mozilla/5.0\r\n\r\n"
        )
        sock.sendall(req.encode("ascii"))
        buf = bytearray()
        while b"\r\n\r\n" not in buf:
            chunk = sock.recv(4096)
            if not chunk:
                raise EOFError("ws handshake eof")
            buf.extend(chunk)
        sep = buf.index(b"\r\n\r\n")
        del buf[:sep + 4]

        def _exact(n: int) -> bytes:
            while len(buf) < n:
                c = sock.recv(max(4096, n - len(buf)))
                if not c:
                    raise EOFError("ws eof")
                buf.extend(c)
            out = bytes(buf[:n])
            del buf[:n]
            return out

        def _recv_frame():
            b1, b2 = _exact(2)
            ln = b2 & 0x7F
            if ln == 126:
                ln = struct.unpack("!H", _exact(2))[0]
            elif ln == 127:
                ln = struct.unpack("!Q", _exact(8))[0]
            if b2 & 0x80:
                _exact(4)
            data = _exact(ln)
            op = b1 & 0x0F
            if op == 0x8:
                raise EOFError("ws close")
            if op == 0x9:
                return None
            return data.decode("utf-8", errors="replace")

        _recv_frame()
        cs = f"cs_{os.urandom(4).hex()}"
        _tv_ws_send(sock, _tv_ws_pack("set_auth_token", ["unauthorized_user_token"]))
        _tv_ws_send(sock, _tv_ws_pack("chart_create_session", [cs, ""]))
        _tv_ws_send(
            sock,
            _tv_ws_pack(
                "resolve_symbol",
                [cs, "sds_sym_1", "=" + json.dumps({"symbol": symbol, "adjustment": "splits", "session": "extended"})],
            ),
        )
        _tv_ws_send(sock, _tv_ws_pack("create_series", [cs, "sds_1", "s1", "sds_sym_1", str(interval), int(count), ""]))

        bars: list[list[float]] = []
        deadline = time.time() + 5.0
        while time.time() < deadline:
            try:
                txt = _recv_frame()
            except Exception:
                break
            if not txt:
                continue
            stop_err = False
            for part in re.split(r"~m~\d+~m~", txt):
                if not part:
                    continue
                if part.startswith("~h~"):
                    _tv_ws_send(sock, f"~m~{len(part)}~m~{part}".encode("utf-8"))
                    continue
                try:
                    obj = json.loads(part)
                except Exception:
                    continue
                m = obj.get("m")
                if m in ("series_error", "symbol_error", "critical_error", "protocol_error"):
                    stop_err = True
                    break
                if m in ("timescale_update", "du"):
                    p = obj.get("p") or []
                    if len(p) >= 2 and isinstance(p[1], dict):
                        s1 = p[1].get("sds_1") or {}
                        for row in s1.get("s") or []:
                            v = row.get("v")
                            if isinstance(v, list) and len(v) >= 5:
                                bars.append([
                                    int(float(v[0])),
                                    round(float(v[1]), 6),
                                    round(float(v[2]), 6),
                                    round(float(v[3]), 6),
                                    round(float(v[4]), 6),
                                    round(float(v[5]), 2) if len(v) >= 6 else 0.0,
                                ])
            if stop_err or (bars and "series_completed" in txt):
                break
        by_ts = {b[0]: b for b in bars}
        return [by_ts[t] for t in sorted(by_ts)]
    finally:
        try:
            sock.close()
        except Exception:
            pass

def collect_cme_6l_bars(prev_cme: dict[str, Any] | None = None) -> dict[str, Any]:
    prev_map = prev_cme if isinstance(prev_cme, dict) else {}
    out: dict[str, Any] = {
        "symbol": "CME:6L1!",
        "updatedAt": datetime.now(BRT).strftime("%Y-%m-%d %H:%M:%S"),
    }
    for tf, cnt in (("1", 240), ("5", 240), ("15", 220), ("60", 200), ("1D", 180)):
        try:
            b = fetch_tv_ohlc("CME:6L1!", tf, cnt)
            if b:
                out[tf] = b
            elif isinstance(prev_map.get(tf), list):
                out[tf] = prev_map[tf]
        except Exception as exc:
            log_warn(f"CME 6L1! tf={tf}: {exc}")
            if isinstance(prev_map.get(tf), list):
                out[tf] = prev_map[tf]
    ewz_prev = prev_map.get("ewz") if isinstance(prev_map.get("ewz"), dict) else {}
    ewz_out: dict[str, Any] = {}
    for tf, cnt in (("1", 160), ("5", 160), ("15", 160), ("60", 140), ("1D", 140)):
        try:
            b = fetch_tv_ohlc("AMEX:EWZ", tf, cnt)
            if b:
                ewz_out[tf] = b
            elif isinstance(ewz_prev.get(tf), list):
                ewz_out[tf] = ewz_prev[tf]
        except Exception as exc:
            log_warn(f"AMEX EWZ tf={tf}: {exc}")
            if isinstance(ewz_prev.get(tf), list):
                ewz_out[tf] = ewz_prev[tf]
    out["ewz"] = ewz_out
    if _LAST_YAHOO_VOL.get("6L=F"):
        out["vol6l"] = int(_LAST_YAHOO_VOL["6L=F"])
    elif prev_map.get("vol6l"):
        out["vol6l"] = int(prev_map["vol6l"])
    return out

def _parse_br_dt(s: str) -> date:
    return datetime.strptime(s, "%d/%m/%Y").date()


def _merge_keep_newest(
    new_pts: list[list[Any]],
    prev_pts: Any,
    min_date: date,
) -> list[list[Any]]:
    merged: dict[date, Any] = {}
    if isinstance(prev_pts, list):
        for item in prev_pts:
            if isinstance(item, list) and len(item) >= 2:
                try:
                    dt = _parse_br_dt(str(item[0]))
                    if dt >= min_date:
                        merged[dt] = item[1]
                except Exception:
                    pass
    for item in new_pts or []:
        if isinstance(item, list) and len(item) >= 2:
            try:
                dt = _parse_br_dt(str(item[0]))
                if dt >= min_date:
                    merged[dt] = item[1]
            except Exception:
                pass
    return [[br_date(dt), merged[dt]] for dt in sorted(merged)]


def _fetch_fred_series_monthly(series_id: str, start_date: date, api_key: str) -> dict[date, float]:
    url = (
        f"{FRED_OBS_URL}?series_id={series_id}"
        f"&observation_start={start_date.isoformat()}"
        f"&api_key={api_key}&file_type=json"
    )
    data = fetch_json(url, tries=2)
    out: dict[date, float] = {}
    for obs in data.get("observations") or []:
        val = _parse_float(obs.get("value"))
        if val is None:
            continue
        try:
            dt = date.fromisoformat(str(obs.get("date"))[:10])
            out[date(dt.year, dt.month, 1)] = val
        except Exception:
            continue
    return out


def collect_bls(today: date, prev_series: dict[str, Any]) -> tuple[dict[str, Any], bool]:
    min_10y = date(today.year - 10, 1, 1)
    bls_key = os.environ.get("BLS_API_KEY", "").strip()
    fred_key = os.environ.get("FRED_API_KEY", "").strip()

    if bls_key:
        windows = [(str(today.year - 11), str(today.year))]
    else:
        # Janela mais recente primeiro para nunca truncar em 2020 se a cota acabar na 2a chamada
        windows = [
            (str(today.year - 5), str(today.year)),
            (str(today.year - 11), str(today.year - 6)),
        ]

    raw_map: dict[str, dict[date, float]] = {sid: {} for sid in BLS_SERIES}
    any_ok = False
    for idx, (start_y, end_y) in enumerate(windows):
        if idx > 0:
            time.sleep(0.6)
        try:
            req_body: dict[str, Any] = {
                "seriesid": BLS_SERIES,
                "startyear": start_y,
                "endyear": end_y,
            }
            url = BLS_URL
            if bls_key:
                req_body["registrationkey"] = bls_key
                url = BLS_URL_V2
            payload = _post_json(url, req_body, tries=2)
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

    # Fallback oficial via FRED para qualquer serie BLS sem dados recentes
    if fred_key:
        cutoff_recent = date(today.year - 1, 1, 1)
        fred_start = date(today.year - 11, 1, 1)
        for bls_sid, fred_sid in BLS_TO_FRED.items():
            pts_map = raw_map.get(bls_sid) or {}
            if pts_map and max(pts_map) >= cutoff_recent:
                continue
            try:
                f_pts = _fetch_fred_series_monthly(fred_sid, fred_start, fred_key)
                if f_pts:
                    pts_map.update(f_pts)
                    raw_map[bls_sid] = pts_map
                    any_ok = True
            except Exception as exc:
                log_warn(f"FRED fallback ({fred_sid}): {exc}")

    ppi_yoy_src = raw_map["WPUFD4"] if raw_map["WPUFD4"] else raw_map["WPSFD4"]
    computed = {
        "cpi_mom": _compute_mom(raw_map["CUSR0000SA0"], min_10y),
        "cpi_yoy": _compute_yoy(raw_map["CUUR0000SA0"], min_10y),
        "core_cpi_mom": _compute_mom(raw_map["CUSR0000SA0L1E"], min_10y),
        "core_cpi_yoy": _compute_yoy(raw_map["CUUR0000SA0L1E"], min_10y),
        "ppi_mom": _compute_mom(raw_map["WPSFD4"], min_10y),
        "ppi_yoy": _compute_yoy(ppi_yoy_src, min_10y),
        "unrate": _to_pairs(raw_map["LNS14000000"], min_date=min_10y, decimals=2),
        "payroll": _compute_diff_month(raw_map["CES0000000001"], min_10y),
        "payroll_total": _to_pairs({d: v / 1000.0 for d, v in raw_map["CES0000000001"].items()}, min_date=min_10y, decimals=3),
        "ahe_usd": _to_pairs(raw_map["CES0500000003"], min_date=min_10y, decimals=2),
        "ahe_mom": _compute_mom(raw_map["CES0500000003"], min_10y),
        "ahe_yoy": _compute_yoy(raw_map["CES0500000003"], min_10y),
        "jolts": _to_pairs({d: v / 1000.0 for d, v in raw_map["JTS000000000000000JOL"].items()}, min_date=min_10y, decimals=3),
        "jolts_chg": _compute_diff_month(raw_map["JTS000000000000000JOL"], min_10y),
    }

    out: dict[str, Any] = {}
    ok_keys = 0
    for k, pts in computed.items():
        merged_pts = _merge_keep_newest(pts, prev_series.get(k), min_10y)
        if merged_pts:
            out[k] = merged_pts
            ok_keys += 1
    return out, (any_ok and ok_keys > 0)

def _fetch_bea_flat_file(
    url: str,
    code_to_key: dict[str, str],
    min_date: date,
) -> dict[str, dict[date, float]]:
    """Lê arquivos oficiais NIPA diretamente do site governamental apps.bea.gov em streaming."""
    wanted = set(code_to_key.keys())
    out: dict[str, dict[date, float]] = {k: {} for k in code_to_key.values()}
    req = urllib.request.Request(url, headers={"User-Agent": BROWSER_UA, "Accept": "text/plain,*/*"})
    with urllib.request.urlopen(req, timeout=40) as resp:
        wrapper = io.TextIOWrapper(resp, encoding="utf-8-sig", errors="replace")
        for line in wrapper:
            comma = line.find(",")
            if comma <= 0:
                continue
            sc = line[:comma].strip()
            if sc not in wanted:
                continue
            try:
                parts = next(csv.reader([line]))
            except Exception:
                continue
            if len(parts) < 3:
                continue
            ps = parts[1].strip().upper()
            val = _parse_float(parts[2])
            if val is None:
                continue
            dt: date | None = None
            if len(ps) == 7 and ps[4] == "M":
                try:
                    dt = date(int(ps[:4]), int(ps[5:7]), 1)
                except ValueError:
                    dt = None
            elif len(ps) == 6 and ps[4] == "Q":
                try:
                    dt = date(int(ps[:4]), int(ps[5]) * 3, 1)
                except ValueError:
                    dt = None
            if dt and dt >= min_date:
                out[code_to_key[sc]][dt] = val
    return out


def collect_bea(today: date, prev_series: dict[str, Any]) -> tuple[dict[str, Any], list[tuple[date, float]], bool]:
    min_12y = date(today.year - 12, 1, 1)
    min_10y = date(today.year - 10, 1, 1)
    raw: dict[str, dict[date, float]] = {
        "core_pce_idx": {},
        "pce_idx": {},
        "pce_real_idx": {},
        "gdp_qoq": {},
        "gdp_nom": {},
    }
    ok_count = 0
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        f_m = pool.submit(_fetch_bea_flat_file, BEA_MONTHLY_URL, BEA_MONTHLY_CODES, min_12y)
        f_q = pool.submit(_fetch_bea_flat_file, BEA_QUARTERLY_URL, BEA_QUARTERLY_CODES, min_12y)
        for label, fut in (("NipaDataM", f_m), ("NipaDataQ", f_q)):
            try:
                res = fut.result()
                for k, smap in res.items():
                    if smap:
                        raw[k] = smap
                        ok_count += 1
            except Exception as exc:
                log_warn(f"BEA {label} (apps.bea.gov): {exc}")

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


def collect_market_investing_tv(today: date, prev_series: dict[str, Any]) -> tuple[dict[str, Any], bool]:
    """Coleta histórico diário (Investing.com) + cotação spot intradiária (TradingView) para DXY, VIX e S&P 500."""
    min_10y = years_ago(today, 10)
    min_24m = months_ago(today, 24)
    specs = {
        "dxy": (942611, "TVC:DXY", min_10y, 3),
        "vix": (44336, "TVC:VIX", min_24m, 2),
        "sp500": (166, "SP:SPX", min_10y, 2),
    }

    hist_maps: dict[str, dict[date, float]] = {}
    ok_count = 0
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        f_hist = {
            pool.submit(fetch_investing_historical, pid, mdt, today): k
            for k, (pid, _tv, mdt, _dec) in specs.items()
        }
        f_tv = pool.submit(fetch_tradingview_scan, [s[1] for s in specs.values()], ["close"])

        for fut in concurrent.futures.as_completed(f_hist):
            k = f_hist[fut]
            try:
                hmap = fut.result()
                if hmap:
                    hist_maps[k] = hmap
                    ok_count += 1
            except Exception as exc:
                log_warn(f"Investing.com {k}: {exc}")

        tv_spots: dict[str, float] = {}
        try:
            tv_rows = f_tv.result()
            sym_to_k = {s[1]: k for k, s in specs.items()}
            for item in tv_rows:
                sym = str(item.get("s") or "")
                d = item.get("d")
                if sym in sym_to_k and isinstance(d, list) and d and d[0] is not None:
                    val = _parse_float(d[0])
                    if val is not None:
                        tv_spots[sym_to_k[sym]] = val
        except Exception as exc:
            log_warn(f"TradingView spot (DXY/VIX/SPX): {exc}")

    out: dict[str, Any] = {}
    for k, (_pid, _tv, mdt, dec) in specs.items():
        hmap = hist_maps.get(k)
        if not hmap and k in prev_series:
            hmap = {}
            for pair in prev_series.get(k) or []:
                try:
                    dt = parse_br_date(pair[0])
                    if dt >= mdt:
                        hmap[dt] = float(pair[1])
                except Exception:
                    continue
        if hmap is None:
            hmap = {}
        # Em dias úteis, sincroniza a leitura mais recente de spot do TradingView caso ainda não esteja no histórico
        if k in tv_spots and today.weekday() < 5:
            if not hmap or max(hmap) <= today:
                hmap[today] = tv_spots[k]
                if k not in hist_maps:
                    ok_count += 1
        pts = _to_pairs(hmap, min_date=mdt, decimals=dec)
        if pts:
            out[k] = pts
        elif k in prev_series:
            out[k] = prev_series[k]

    return out, ok_count > 0



def _merge_cal_events(prev_events, new_events, end_iso):
    def _filled(v):
        s = str(v or "").strip()
        return s not in ("", "-", "—", "None", "null")
    merged = {}
    for ev in (prev_events or []):
        if not isinstance(ev, dict):
            continue
        dt = str(ev.get("date") or "")
        if not dt or dt > end_iso:
            continue
        k = (dt, str(ev.get("time") or ""), str(ev.get("country") or ""), str(ev.get("title") or "").strip().lower())
        merged[k] = dict(ev)
    for ev in (new_events or []):
        if not isinstance(ev, dict):
            continue
        dt = str(ev.get("date") or "")
        if not dt or dt > end_iso:
            continue
        k = (dt, str(ev.get("time") or ""), str(ev.get("country") or ""), str(ev.get("title") or "").strip().lower())
        old = merged.get(k)
        if not old:
            merged[k] = dict(ev)
        else:
            cur = dict(old)
            for fld in ("prev", "forecast", "actual", "impact"):
                nv = ev.get(fld)
                if _filled(nv) and not (fld == "actual" and _filled(old.get("actual")) and not _filled(nv)):
                    cur[fld] = nv
            merged[k] = cur
    impact_rank = {"alto": 0, "medio": 1, "baixo": 2}
    out = list(merged.values())
    out.sort(key=lambda e: (e.get("date",""), e.get("time",""), impact_rank.get(e.get("impact",""), 9), e.get("country",""), e.get("title","")))
    return out


def collect_us_calendar(today: date, prev_cal: dict[str, Any]) -> tuple[dict[str, Any], bool]:
    start_date = today - timedelta(days=30)
    end_date = today + timedelta(days=7)
    url = (
        "https://economic-calendar.tradingview.com/events"
        f"?from={start_date.isoformat()}T00:00:00.000Z"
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
            if ev_date > end_date.isoformat():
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
        events = _merge_cal_events((prev_cal or {}).get("events") or [], events, end_date.isoformat())
        oldest = events[0]["date"] if events else today.isoformat()
        return {
            "from": oldest,
            "to": end_date.isoformat(),
            "source": "TradingView",
            "events": events,
        }, True
    except Exception as exc:
        log_warn(f"Calendário EUA TradingView: {exc}; tentando fallback Investing.com...")
        try:
            inv_events = collect_calendar_investing(today, end_date, ("US",))
            if inv_events:
                merged_inv = _merge_cal_events((prev_cal or {}).get("events") or [], inv_events, end_date.isoformat())
                oldest_inv = merged_inv[0]["date"] if merged_inv else today.isoformat()
                return {
                    "from": oldest_inv,
                    "to": end_date.isoformat(),
                    "source": "Investing.com",
                    "events": merged_inv,
                }, True
        except Exception as inv_exc:
            log_warn(f"Calendário EUA Investing.com: {inv_exc}")
        return prev_cal or {"from": today.isoformat(), "to": end_date.isoformat(), "source": "", "events": []}, False


def _rolling_ma4(data_map: dict[date, float], min_keep: date, decimals: int = 2) -> list[list[Any]]:
    ordered = sorted(data_map)
    ma4_map: dict[date, float] = {}
    for i, dt in enumerate(ordered):
        if i >= 3:
            vals = [data_map[ordered[j]] for j in range(i - 3, i + 1)]
            ma4_map[dt] = sum(vals) / 4.0
    return _to_pairs(ma4_map, min_date=min_keep, decimals=decimals)


def collect_weekly_tv_series(
    today: date,
    prev_series: dict[str, Any],
    prev_oil: dict[str, Any],
) -> tuple[dict[str, Any], dict[str, Any], bool]:
    """Coleta histórico semanal de Seguro-Desemprego (DOL) e Estoque de Petróleo (EIA/Cushing/API)."""
    min_keep = today - timedelta(days=760)
    claims_map: dict[date, float] = {}
    oil_map: dict[date, float] = {}

    for key, target_map in (("initial_claims", claims_map), ("eia_crude_chg", oil_map)):
        for pair in prev_series.get(key) or []:
            try:
                dt = parse_br_date(pair[0])
                val = float(pair[1])
                if dt >= min_keep and not math.isnan(val):
                    target_map[dt] = val
            except Exception:
                continue

    num_chunks = 2 if (len(claims_map) >= 80 and len(oil_map) >= 80) else 13
    headers = {
        "Origin": "https://www.tradingview.com",
        "Referer": "https://www.tradingview.com/",
    }

    def _fetch_chunk(idx: int) -> dict[str, list[tuple[date, float, float | None, float | None]]]:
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
        out_chunk: dict[str, list[tuple[date, float, float | None, float | None]]] = {
            "claims": [],
            "oil": [],
            "cushing": [],
            "api": [],
        }
        if not isinstance(items, list):
            return out_chunk
        for ev in items:
            t_low = str(ev.get("title") or "").strip().lower()
            act = _parse_float(ev.get("actual"))
            raw_dt = str(ev.get("date") or "")
            if act is None or not raw_dt:
                continue
            try:
                dt_brt = datetime.fromisoformat(raw_dt.replace("Z", "+00:00")).astimezone(BRT).date()
            except ValueError:
                continue
            prv = _parse_float(ev.get("previous"))
            fc = _parse_float(ev.get("forecast"))
            if t_low == "initial jobless claims":
                val_k = act / 1000.0 if abs(act) >= 10000.0 else act
                out_chunk["claims"].append((dt_brt, val_k, prv, fc))
            elif t_low == "eia crude oil stocks change":
                val_m = act / 1_000_000.0 if abs(act) >= 100000.0 else act
                prv_m = (prv / 1_000_000.0 if abs(prv) >= 100000.0 else prv) if prv is not None else None
                fc_m = (fc / 1_000_000.0 if abs(fc) >= 100000.0 else fc) if fc is not None else None
                out_chunk["oil"].append((dt_brt, val_m, prv_m, fc_m))
            elif t_low == "eia cushing crude oil stocks change":
                val_m = act / 1_000_000.0 if abs(act) >= 100000.0 else act
                out_chunk["cushing"].append((dt_brt, val_m, prv, fc))
            elif t_low == "api crude oil stock change":
                val_m = act / 1_000_000.0 if abs(act) >= 100000.0 else act
                out_chunk["api"].append((dt_brt, val_m, prv, fc))
        return out_chunk

    latest_oil: tuple[date, float, float | None, float | None] | None = None
    latest_cushing: tuple[date, float] | None = None
    latest_api: tuple[date, float] | None = None
    ok_chunks = 0

    with concurrent.futures.ThreadPoolExecutor(max_workers=5) as pool:
        futs = [pool.submit(_fetch_chunk, i) for i in range(num_chunks)]
        for fut in concurrent.futures.as_completed(futs):
            try:
                res = fut.result()
                for dt, val_k, _, _ in res["claims"]:
                    if dt >= min_keep:
                        claims_map[dt] = val_k
                for dt, val_m, prv_m, fc_m in res["oil"]:
                    if dt >= min_keep:
                        oil_map[dt] = val_m
                    if latest_oil is None or dt >= latest_oil[0]:
                        latest_oil = (dt, val_m, prv_m, fc_m)
                for dt, val_m, _, _ in res["cushing"]:
                    if latest_cushing is None or dt >= latest_cushing[0]:
                        latest_cushing = (dt, val_m)
                for dt, val_m, _, _ in res["api"]:
                    if latest_api is None or dt >= latest_api[0]:
                        latest_api = (dt, val_m)
                ok_chunks += 1
            except Exception as exc:
                log_warn(f"US weekly TV series chunk: {exc}")

    out: dict[str, Any] = {}
    if claims_map:
        out["initial_claims"] = _to_pairs(claims_map, min_date=min_keep, decimals=1)
        ma4 = _rolling_ma4(claims_map, min_keep, decimals=2)
        if ma4:
            out["initial_claims_ma4"] = ma4
    else:
        for k in ("initial_claims", "initial_claims_ma4"):
            if k in prev_series:
                out[k] = prev_series[k]

    if oil_map:
        out["eia_crude_chg"] = _to_pairs(oil_map, min_date=min_keep, decimals=3)
        oil_ma4 = _rolling_ma4(oil_map, min_keep, decimals=3)
        if oil_ma4:
            out["eia_crude_ma4"] = oil_ma4
    else:
        for k in ("eia_crude_chg", "eia_crude_ma4"):
            if k in prev_series:
                out[k] = prev_series[k]

    oil_meta: dict[str, Any] = dict(prev_oil) if isinstance(prev_oil, dict) else {}
    if latest_oil:
        oil_meta["asOf"] = br_date(latest_oil[0])
        oil_meta["actual"] = round(latest_oil[1], 3)
        if latest_oil[2] is not None:
            oil_meta["prev"] = round(latest_oil[2], 3)
        if latest_oil[3] is not None:
            oil_meta["forecast"] = round(latest_oil[3], 3)
    if latest_cushing:
        oil_meta["cushing"] = round(latest_cushing[1], 3)
        oil_meta["cushingAsOf"] = br_date(latest_cushing[0])
    if latest_api:
        oil_meta["api"] = round(latest_api[1], 3)
        oil_meta["apiAsOf"] = br_date(latest_api[0])

    return out, oil_meta, (ok_chunks > 0 and (bool(out.get("initial_claims")) or bool(out.get("eia_crude_chg"))))


_PT_MONTHS_FULL = [
    "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
    "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro",
]
_EN_NUM_WORDS = {
    "one": "1", "two": "2", "three": "3", "four": "4", "five": "5", "six": "6",
    "seven": "7", "eight": "8", "nine": "9", "ten": "10", "eleven": "11", "twelve": "12",
}


def _strip_html(fragment: str) -> str:
    txt = re.sub(r"<[^>]+>", " ", fragment)
    return " ".join(html_lib.unescape(txt).split())


def _pace_pt(text_low: str) -> str:
    if "robust" in text_low or "strong" in text_low:
        return "forte / robusto"
    if "slight to moderate" in text_low or "slight-to-moderate" in text_low:
        return "leve a moderado"
    if "modest to moderate" in text_low:
        return "modesto a moderado"
    if "moderate" in text_low:
        return "moderado"
    if "modest" in text_low:
        return "modesto"
    if "slight" in text_low:
        return "leve"
    if "little changed" in text_low or "unchanged" in text_low or "flat" in text_low:
        return "estável / pouco alterado"
    if "declin" in text_low or "contract" in text_low or "weak" in text_low:
        return "em desaceleração / queda"
    return "misto"


def _summarize_beige_pt(act_en: str, lab_en: str, prc_en: str) -> dict[str, str]:
    # 1. Atividade Econômica
    al = act_en.lower()
    act_parts: list[str] = []
    m_dist = re.search(
        r"\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\d+)\s+of\s+the\s+twelve\s+(?:federal\s+reserve\s+)?districts\s+reported\s+([^.,;]+)",
        al,
    )
    if m_dist:
        cnt = _EN_NUM_WORDS.get(m_dist.group(1), m_dist.group(1))
        desc = m_dist.group(2)
        if "growth" in desc or "expan" in desc or "increas" in desc:
            act_parts.append(f"{cnt} de 12 distritos do Fed reportaram crescimento ({_pace_pt(desc)}).")
        elif "no change" in desc or "unchanged" in desc or "flat" in desc or "little" in desc:
            act_parts.append(f"{cnt} de 12 distritos do Fed reportaram atividade estável.")
        elif "declin" in desc or "contract" in desc:
            act_parts.append(f"{cnt} de 12 distritos do Fed reportaram retração.")
        else:
            act_parts.append(f"{cnt} de 12 distritos indicaram ritmo {_pace_pt(desc)}.")
    else:
        act_parts.append(f"Atividade econômica em ritmo {_pace_pt(al)} nos 12 distritos do Fed.")

    m_while = re.search(r"while\s+(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\d+)\s+districts?\s+reported\s+([^.,;]+)", al)
    if m_while:
        wcnt = _EN_NUM_WORDS.get(m_while.group(1), m_while.group(1))
        wdesc = m_while.group(2)
        if "no change" in wdesc or "unchanged" in wdesc or "flat" in wdesc:
            act_parts.append(f"Outros {wcnt} distritos registraram estabilidade.")
        elif "declin" in wdesc:
            act_parts.append(f"Outros {wcnt} distritos registraram retração.")
        elif "growth" in wdesc or "increas" in wdesc:
            act_parts.append(f"Outros {wcnt} distritos registraram expansão ({_pace_pt(wdesc)}).")

    if "consumer spending" in al:
        cs_m = re.search(r"consumer spending[^.]{0,120}", al)
        cs_txt = cs_m.group(0) if cs_m else ""
        act_parts.append(f"Consumo das famílias: {_pace_pt(cs_txt)}" + (" (consumidores sensíveis a preços)." if "price sensitive" in al else "."))
    if "manufacturing" in al:
        mf_m = re.search(r"manufacturing[^.]{0,90}", al)
        act_parts.append(f"Indústria/manufatura em ritmo {_pace_pt(mf_m.group(0) if mf_m else al)}.")
    if "real estate" in al or "housing" in al:
        re_m = re.search(r"(?:residential\s+)?real estate[^.]{0,90}", al)
        act_parts.append(f"Setor imobiliário {_pace_pt(re_m.group(0) if re_m else al)}.")

    # 2. Mercado de Trabalho
    ll = lab_en.lower()
    lab_parts: list[str] = []
    if "rose slightly" in ll or "increased slightly" in ll or "edged up" in ll:
        lab_parts.append("Emprego apresentou alta leve no consolidado dos distritos.")
    elif "unchanged" in ll or "little changed" in ll or "stable" in ll:
        lab_parts.append("Nível de emprego permaneceu estável / pouco alterado.")
    elif "declined" in ll or "soften" in ll:
        lab_parts.append("Mercado de trabalho mostrou sinais de enfraquecimento.")
    else:
        lab_parts.append(f"Mercado de trabalho com ritmo {_pace_pt(ll)}.")
    if "attrition" in ll or "replace" in ll:
        lab_parts.append("Empresas mantiveram quadros estáveis, contratando principalmente para reposição.")
    if "hesitancy" in ll or "cautious" in ll:
        lab_parts.append("Relatos de cautela para novas contratações diante das incertezas.")
    if "wage" in ll:
        wg_m = re.search(r"wage[^.]{0,110}", ll)
        lab_parts.append(f"Salários cresceram em ritmo {_pace_pt(wg_m.group(0) if wg_m else ll)}.")

    # 3. Preços e Custos
    pl = prc_en.lower()
    prc_parts: list[str] = [f"Preços avançaram em ritmo {_pace_pt(pl[:140])} no período."]
    driver_map = [
        ("tariff", "tarifas"),
        ("energy", "energia"),
        ("transportation", "transporte/frete"),
        ("healthcare", "saúde"),
        ("insurance", "seguros"),
        ("raw materials", "matérias-primas"),
        ("food", "alimentos"),
        ("housing", "habitação"),
        ("input", "insumos"),
    ]
    found_drivers = [pt for eng, pt in driver_map if eng in pl]
    if found_drivers:
        prc_parts.append("Principais pressões de custos citadas: " + ", ".join(found_drivers[:6]) + ".")
    if "pass" in pl and ("cost" in pl or "price" in pl):
        prc_parts.append("Empresas relataram repasse seletivo de custos ao consumidor final.")

    return {
        "activity": " ".join(act_parts),
        "labor": " ".join(lab_parts),
        "prices": " ".join(prc_parts),
    }


def collect_beige_book(today: date, prev_bb: dict[str, Any]) -> tuple[dict[str, Any], bool]:
    """Coleta a edição mais recente e o calendário anual do Livro Bege oficial do Federal Reserve."""
    base_host = "https://www.federalreserve.gov"
    index_url = f"{base_host}/monetarypolicy/publications/beige-book-default.htm"
    try:
        idx_html = _fetch_text(index_url, tries=2)
        idx_body = idx_html.split("<body", 1)[-1]
        tb_m = re.search(r"<table[^>]*>(.*?)</table>", idx_body, flags=re.S | re.I)
        if not tb_m:
            raise ValueError("tabela de edições do Beige Book não encontrada")
        tb_html = tb_m.group(1)
        yr_m = re.search(r"<th[^>]*>(?:[^<]*?)(202\d)", tb_html, flags=re.S | re.I)
        yr = int(yr_m.group(1)) if yr_m else today.year

        schedule: list[dict[str, Any]] = []
        month_pat = "|".join(EN_MONTHS.keys())
        for tr in re.findall(r"<tr[^>]*>(.*?)</tr>", tb_html, flags=re.S | re.I):
            m_md = re.search(rf"\b({month_pat})\s+(\d{{1,2}})\b", tr, flags=re.I)
            if not m_md:
                continue
            mo = EN_MONTHS[m_md.group(1).lower()]
            dy = int(m_md.group(2))
            dt = date(yr, mo, dy)
            m_htm = re.search(r'href="([^"]*beigebook[^"]*\.htm)"', tr, flags=re.I)
            m_pdf = re.search(r'href="([^"]*BeigeBook[^"]*\.pdf)"', tr, flags=re.I)
            h_url = (base_host + m_htm.group(1)) if (m_htm and m_htm.group(1).startswith("/")) else (m_htm.group(1) if m_htm else "")
            p_url = (base_host + m_pdf.group(1)) if (m_pdf and m_pdf.group(1).startswith("/")) else (m_pdf.group(1) if m_pdf else "")
            schedule.append(
                {
                    "date": br_date(dt),
                    "iso": dt.isoformat(),
                    "published": bool(h_url),
                    "htmlUrl": h_url,
                    "pdfUrl": p_url,
                }
            )

        published_list = [s for s in schedule if s["published"]]
        if not published_list:
            raise ValueError("nenhuma edição publicada encontrada no índice do Beige Book")
        latest = published_list[-1]
        upcoming = [s for s in schedule if not s["published"] and s["iso"] >= today.isoformat()]
        next_rel = upcoming[0]["date"] if upcoming else "Calendário próximo ano (Fed)"

        def _parse_bb_summary(raw_html: str) -> tuple[str, str, str, str]:
            body = raw_html.split("<body", 1)[-1]
            h2_m = re.search(r"<h2[^>]*>(.*?)</h2>", body, flags=re.S | re.I)
            title = _strip_html(h2_m.group(1)) if h2_m else ""
            ns_m = re.search(
                r"<h3[^>]*>\s*National Summary\s*</h3>(.*?)(?:<h4[^>]*>\s*Highlights by Federal Reserve District|<div[^>]*id=[\"']footer)",
                body,
                flags=re.S | re.I,
            )
            ns_chunk = ns_m.group(1) if ns_m else body

            def _extract_sec(heading_pat: str) -> str:
                pat = rf"<h4[^>]*>[^<]*{heading_pat}[^<]*</h4>(.*?)(?=<h4\b|<h3\b|$)"
                m_sec = re.search(pat, ns_chunk, flags=re.S | re.I)
                if not m_sec:
                    return ""
                paras = [_strip_html(p) for p in re.findall(r"<p[^>]*>(.*?)</p>", m_sec.group(1), flags=re.S | re.I)]
                return " ".join(p for p in paras if p)

            return (
                title,
                _extract_sec(r"Overall\s+Economic\s+Activity"),
                _extract_sec(r"Labor\s+Markets?"),
                _extract_sec(r"Prices"),
            )

        sum_html = _fetch_text(latest["htmlUrl"], tries=2)
        ed_raw, act_en, lab_en, prc_en = _parse_bb_summary(sum_html)
        if not ed_raw:
            ed_raw = f"Beige Book ({latest['date']})"
        dt_latest = parse_br_date(latest["date"])
        ed_pt = f"{_PT_MONTHS_FULL[dt_latest.month - 1]}/{dt_latest.year}"
        if not (act_en and lab_en and prc_en):
            raise ValueError("blocos do National Summary incompletos")

        latest_pt = _summarize_beige_pt(act_en, lab_en, prc_en)

        def _first_sentence(txt: str, max_len: int = 72) -> str:
            first = txt.split(".")[0].strip() if txt else ""
            if len(first) > max_len:
                return first[: max_len - 1].rstrip() + "…"
            return first

        recent_editions: list[dict[str, str]] = [
            {
                "edition": ed_pt,
                "date": latest["date"],
                "htmlUrl": latest["htmlUrl"],
                "shortPt": _first_sentence(latest_pt.get("activity", "")),
            }
        ]
        for prev_pub in reversed(published_list[-3:-1]):
            dt_p = parse_br_date(prev_pub["date"])
            p_ed = f"{_PT_MONTHS_FULL[dt_p.month - 1]}/{dt_p.year}"
            short_pt = ""
            try:
                p_html = _fetch_text(prev_pub["htmlUrl"], tries=2)
                _, p_act, p_lab, p_prc = _parse_bb_summary(p_html)
                if p_act:
                    short_pt = _first_sentence(_summarize_beige_pt(p_act, p_lab, p_prc).get("activity", ""))
            except Exception as p_exc:
                log_warn(f"Fed Beige Book edição anterior ({prev_pub['date']}): {p_exc}")
            recent_editions.append(
                {
                    "edition": p_ed,
                    "date": prev_pub["date"],
                    "htmlUrl": prev_pub["htmlUrl"],
                    "shortPt": short_pt,
                }
            )

        bb_obj = {
            "edition": ed_pt,
            "editionRaw": ed_raw,
            "releaseDate": latest["date"],
            "nextRelease": next_rel,
            "htmlUrl": latest["htmlUrl"],
            "pdfUrl": latest["pdfUrl"],
            "indexUrl": index_url,
            "summaryPt": latest_pt,
            "nationalSummaryEn": {
                "activity": act_en,
                "labor": lab_en,
                "prices": prc_en,
            },
            "recentEditions": recent_editions,
            "schedule": [
                {"date": s["date"], "published": s["published"], "htmlUrl": s["htmlUrl"], "pdfUrl": s["pdfUrl"]}
                for s in schedule
            ],
        }
        return bb_obj, True
    except Exception as exc:
        log_warn(f"Fed Beige Book: {exc}")
        return prev_bb or {}, False


def load_existing() -> dict[str, Any]:
    if not MACRO_EUA_JSON_PATH.exists():
        return {}
    try:
        return json.loads(MACRO_EUA_JSON_PATH.read_text(encoding="utf-8"))
    except Exception as exc:
        log_warn(f"Não foi possível ler {MACRO_EUA_JSON_PATH}: {exc}")
        return {}



CFTC_COT_SPECS = [
    ("BRL", "Real Brasileiro (BRL)", "Moedas", "BRAZILIAN REAL - CHICAGO MERCANTILE EXCHANGE"),
    ("DXY", "Dólar Index (DXY)", "Moedas", "U.S. DOLLAR INDEX - ICE FUTURES U.S."),
    ("EUR", "Euro FX (EUR)", "Moedas", "EURO FX - CHICAGO MERCANTILE EXCHANGE"),
    ("JPY", "Iene Japonês (JPY)", "Moedas", "JAPANESE YEN - CHICAGO MERCANTILE EXCHANGE"),
    ("MXN", "Peso Mexicano (MXN)", "Moedas", "MEXICAN PESO - CHICAGO MERCANTILE EXCHANGE"),
    ("GBP", "Libra Esterlina (GBP)", "Moedas", "BRITISH POUND - CHICAGO MERCANTILE EXCHANGE"),
    ("UST10Y", "Treasury 10 Anos", "Juros", "UST 10Y NOTE - CHICAGO BOARD OF TRADE"),
    ("UST2Y", "Treasury 2 Anos", "Juros", "UST 2Y NOTE - CHICAGO BOARD OF TRADE"),
    ("SP500", "S&P 500 E-Mini", "Ações", "E-MINI S&P 500 - CHICAGO MERCANTILE EXCHANGE"),
    ("WTI", "Petróleo WTI", "Commodities", "CRUDE OIL, LIGHT SWEET - NEW YORK MERCANTILE EXCHANGE"),
    ("GOLD", "Ouro (COMEX)", "Commodities", "GOLD - COMMODITY EXCHANGE INC."),
    ("SOY", "Soja (CBOT)", "Commodities", "SOYBEANS - CHICAGO BOARD OF TRADE"),
]

CFTC_COT_FALLBACK_LIKE = {
    "BRL": "BRAZILIAN REAL%",
    "DXY": "USD INDEX%",
    "EUR": "EURO FX -%",
    "JPY": "JAPANESE YEN -%",
    "MXN": "MEXICAN PESO -%",
    "GBP": "BRITISH POUND%",
    "UST10Y": "%10Y NOTE%",
    "UST2Y": "%2Y NOTE%",
    "SP500": "E-MINI S&P 500 -%",
    "WTI": "CRUDE OIL, LIGHT SWEET%",
    "GOLD": "GOLD - COMMODITY EXCHANGE%",
    "SOY": "SOYBEANS - CHICAGO BOARD%",
}


def collect_cftc_cot(prev_cot: dict[str, Any] | None = None) -> tuple[dict[str, Any], bool]:
    """Coleta posicionamento semanal CFTC COT (Especuladores / Non-Commercials) para 12 ativos macro."""
    base = "https://publicreporting.cftc.gov/resource/6dca-aqww.json"
    rows_out: list[dict[str, Any]] = []
    latest_date = ""
    for code, name, group, exact_mkt in CFTC_COT_SPECS:
        try:
            q_exact = urllib.parse.urlencode({
                "$where": f"market_and_exchange_names='{exact_mkt}'",
                "$order": "report_date_as_yyyy_mm_dd DESC",
                "$limit": "56",
            })
            txt = _fetch_text(f"{base}?{q_exact}", tries=2)
            arr = json.loads(txt) if txt else []
            if not arr:
                like_pat = CFTC_COT_FALLBACK_LIKE.get(code, "")
                if like_pat:
                    q_like = urllib.parse.urlencode({
                        "$where": f"upper(market_and_exchange_names) like '{like_pat}'",
                        "$order": "report_date_as_yyyy_mm_dd DESC",
                        "$limit": "56",
                    })
                    txt2 = _fetch_text(f"{base}?{q_like}", tries=2)
                    arr = json.loads(txt2) if txt2 else []
            if not arr:
                continue
            # Deduplica por data caso o LIKE traga contratos paralelos (pega maior OI)
            by_dt: dict[str, dict[str, Any]] = {}
            for r in arr:
                dt = str(r.get("report_date_as_yyyy_mm_dd") or "")[:10]
                oi = _parse_float(r.get("open_interest_all")) or 0.0
                if not dt or oi <= 0:
                    continue
                if dt not in by_dt or oi > (_parse_float(by_dt[dt].get("open_interest_all")) or 0.0):
                    by_dt[dt] = r
            ordered = [by_dt[k] for k in sorted(by_dt.keys(), reverse=True)]
            if not ordered:
                continue
            pts_pct: list[tuple[str, float, float, float]] = []
            for r in ordered[:52]:
                dt = str(r.get("report_date_as_yyyy_mm_dd") or "")[:10]
                oi = _parse_float(r.get("open_interest_all")) or 0.0
                lng = _parse_float(r.get("noncomm_positions_long_all")) or 0.0
                sht = _parse_float(r.get("noncomm_positions_short_all")) or 0.0
                if oi <= 0:
                    continue
                net = lng - sht
                net_pct = (net / oi) * 100.0
                pts_pct.append((dt, net_pct, net, oi))
            if not pts_pct:
                continue
            cur_dt, cur_pct, cur_net, cur_oi = pts_pct[0]
            if cur_dt > latest_date:
                latest_date = cur_dt
            prev_pct = pts_pct[1][1] if len(pts_pct) > 1 else cur_pct
            prev_oi = pts_pct[1][3] if len(pts_pct) > 1 else cur_oi
            wk_chg_pp = round(cur_pct - prev_pct, 2)
            oi_chg = int(round(cur_oi - prev_oi))
            vals_52 = [p[1] for p in pts_pct]
            lo, hi = min(vals_52), max(vals_52)
            pct52 = int(round(((cur_pct - lo) / (hi - lo)) * 100.0)) if hi > lo else 50
            if pct52 >= 80 and cur_pct > 0:
                bias = "Comprado Lotado"
            elif pct52 <= 20 and cur_pct < 0:
                bias = "Vendido Lotado"
            elif cur_pct >= 2.0:
                bias = "Comprado"
            elif cur_pct <= -2.0:
                bias = "Vendido"
            else:
                bias = "Neutro"
            hist = [[p[0], round(p[1], 2)] for p in reversed(pts_pct[:26])]
            rows_out.append({
                "code": code,
                "name": name,
                "group": group,
                "asOf": cur_dt,
                "openInterest": int(round(cur_oi)),
                "oiChg": oi_chg,
                "netSpec": int(round(cur_net)),
                "netPctOi": round(cur_pct, 2),
                "weekChgPp": wk_chg_pp,
                "pct52w": pct52,
                "bias": bias,
                "history": hist,
            })
        except Exception as exc:
            log_warn(f"CFTC COT {code} falhou: {exc}")
    if not rows_out:
        return (prev_cot or {}, False)
    return ({
        "asOf": latest_date,
        "source": "CFTC Commitments of Traders (Legacy Futures)",
        "rows": rows_out,
    }, True)


def collect_nyfed_rrp(prev_rrp: dict[str, Any] | None = None) -> tuple[dict[str, Any], bool]:
    """Coleta Overnight Reverse Repo (ON RRP) direto da API publica do Fed de Nova York."""
    url = "https://markets.newyorkfed.org/api/rp/reverserepo/propositions/search.json?last=35"
    try:
        txt = _fetch_text(url, tries=2)
        data = json.loads(txt) if txt else {}
        ops = ((data.get("repo") or {}).get("operations")) or []
        by_dt: dict[str, float] = {}
        for op in ops:
            if str(op.get("operationType") or "").lower().find("reverse") < 0:
                continue
            dt = str(op.get("operationDate") or "")[:10]
            amt = _parse_float(op.get("totalAmtAccepted"))
            if dt and amt is not None:
                by_dt[dt] = round(amt / 1e9, 2)  # US$ bilhoes
        if not by_dt:
            return (prev_rrp or {}, False)
        ordered = sorted(by_dt.items())
        last_dt, last_val = ordered[-1]
        prev_val = ordered[-6][1] if len(ordered) >= 6 else ordered[0][1]
        return ({
            "asOf": last_dt,
            "source": "Federal Reserve Bank of New York (ON RRP)",
            "lastBi": last_val,
            "chg5dBi": round(last_val - prev_val, 2),
            "series": [[d, v] for d, v in ordered[-30:]],
        }, True)
    except Exception as exc:
        log_warn(f"NY Fed RRP falhou: {exc}")
        return (prev_rrp or {}, False)


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    now_utc = datetime.now(timezone.utc)
    today_brt = now_utc.astimezone(BRT).date()
    prev = load_existing()
    prev_series = prev.get("series") if isinstance(prev.get("series"), dict) else {}

    with concurrent.futures.ThreadPoolExecutor(max_workers=7) as pool:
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
        f_mkt = pool.submit(collect_market_investing_tv, today_brt, prev_series)
        f_cal = pool.submit(collect_us_calendar, today_brt, prev.get("calendar") or {})
        f_wk = pool.submit(collect_weekly_tv_series, today_brt, prev_series, prev.get("oil") or {})
        f_bb = pool.submit(collect_beige_book, today_brt, prev.get("beigeBook") or {})
        f_cot = pool.submit(collect_cftc_cot, prev.get("cftcCot") or {})
        f_rrp = pool.submit(collect_nyfed_rrp, prev.get("nyfedRrp") or {})

        bea_s, gdp_pts, bea_ok = f_bea.result()
        f_fisc = pool.submit(collect_fiscal, today_brt, gdp_pts, prev_series)

        bls_s, bls_ok = f_bls.result()
        nyf_s, fomc, nyf_ok = f_nyf.result()
        tsy_s, tsy, exp, tsy_ok = f_tsy.result()
        mkt_s, mkt_ok = f_mkt.result()
        cal, cal_ok = f_cal.result()
        wk_s, oil_meta, wk_ok = f_wk.result()
        bb_data, bb_ok = f_bb.result()
        fisc_s, fisc_ok = f_fisc.result()
        cot_data, cot_ok = f_cot.result()
        rrp_data, rrp_ok = f_rrp.result()

    if not any([bls_ok, bea_ok, nyf_ok, tsy_ok, fisc_ok, mkt_ok, cal_ok, wk_ok, bb_ok]) and not prev:
        log_warn("Todas as fontes do Macro EUA falharam e não há snapshot anterior.")
        return 1

    series: dict[str, Any] = {}
    for chunk in (bls_s, bea_s, nyf_s, tsy_s, fisc_s, mkt_s, wk_s):
        series.update(chunk)

    # Poda calendario EUA para janela [-60d..+60d] e remove duplicatas exatas (-400 KB)
    if isinstance(cal, dict) and isinstance(cal.get("events"), list):
        _min_ev = (today_brt - timedelta(days=60)).isoformat()
        _max_ev = (today_brt + timedelta(days=60)).isoformat()
        _seen_ev: set[tuple] = set()
        _pruned_ev = []
        for _ev in cal["events"]:
            _d = str(_ev.get("date") or "")[:10]
            if _d and (_d < _min_ev or _d > _max_ev):
                continue
            _k = (_ev.get("date"), _ev.get("title"), _ev.get("country"), _ev.get("actual"), _ev.get("forecast"))
            if _k in _seen_ev:
                continue
            _seen_ev.add(_k)
            _pruned_ev.append(_ev)
        cal = {**cal, "events": _pruned_ev}

    payload = {
        "updatedAt": now_utc.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "fomc": fomc,
        "series": series,
        "treasury": tsy,
        "expectations": exp,
        "oil": oil_meta,
        "beigeBook": bb_data,
        "calendar": cal,
        "cftcCot": cot_data,
        "nyfedRrp": rrp_data,
    }
    STORAGE_DIR.mkdir(parents=True, exist_ok=True)
    MACRO_EUA_JSON_PATH.write_text(
        json.dumps(payload, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )
    print(
        f"Snapshot Macro EUA atualizado em {MACRO_EUA_JSON_PATH}: "
        f"series={len(series)} (bls={bls_ok}, bea={bea_ok}, nyfed={nyf_ok}, tsy={tsy_ok}, fiscal={fisc_ok}, mkt={mkt_ok}, weekly={wk_ok}, beige={bb_ok}), "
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
