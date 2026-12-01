import csv
import logging
import os

logger = logging.getLogger(__name__)

# OECD 집계 지역 코드 (개별 국가 비교 목록에서 분리)
AGGREGATE_CODES = {"OECD", "EU27", "EU19OECD", "EU22OECD", "G7"}

# 대한민국 워킹홀리데이 협정 주요 OECD 국가 코드
WORKING_HOLIDAY_PARTNERS = {
    "AUS", "AUT", "BEL", "CAN", "CHE", "CHL", "CZE", "DEU",
    "DNK", "ESP", "EST", "FRA", "GBR", "HUN", "IRL", "ISR",
    "ITA", "JPN", "LUX", "NLD", "NOR", "NZL", "POL", "PRT",
    "SVK", "SWE",
}

COUNTRY_NAMES_KO = {
    "AUS": "호주",
    "AUT": "오스트리아",
    "BEL": "벨기에",
    "CAN": "캐나다",
    "CHE": "스위스",
    "CHL": "칠레",
    "COL": "콜롬비아",
    "CRI": "코스타리카",
    "CZE": "체코",
    "DEU": "독일",
    "DNK": "덴마크",
    "ESP": "스페인",
    "EST": "에스토니아",
    "FIN": "핀란드",
    "FRA": "프랑스",
    "GBR": "영국",
    "GRC": "그리스",
    "HUN": "헝가리",
    "IRL": "아일랜드",
    "ISL": "아이슬란드",
    "ISR": "이스라엘",
    "ITA": "이탈리아",
    "JPN": "일본",
    "KOR": "한국",
    "LTU": "리투아니아",
    "LUX": "룩셈부르크",
    "LVA": "라트비아",
    "MEX": "멕시코",
    "NLD": "네덜란드",
    "NOR": "노르웨이",
    "NZL": "뉴질랜드",
    "POL": "폴란드",
    "PRT": "포르투갈",
    "SVK": "슬로바키아",
    "SVN": "슬로베니아",
    "SWE": "스웨덴",
    "TUR": "튀르키예",
    "USA": "미국",
}


def _parse_float(value):
    """문자열에서 콤마와 공백을 제거하고 float으로 변환한다. 실패 시 None 반환."""
    if value is None:
        return None
    cleaned = str(value).replace(",", "").strip()
    if not cleaned:
        return None
    try:
        return float(cleaned)
    except ValueError:
        return None


def _read_csv_rows(filepath, required_columns):
    """CSV 파일을 읽어 dict 리스트로 반환하며 필수 컬럼 존재 여부를 검증한다."""
    if not os.path.exists(filepath):
        raise FileNotFoundError(f"CSV 파일을 찾을 수 없습니다: {filepath}")

    with open(filepath, "r", encoding="utf-8-sig", newline="") as fp:
        reader = csv.DictReader(fp)
        fieldnames = reader.fieldnames or []
        missing = [col for col in required_columns if col not in fieldnames]
        if missing:
            raise ValueError(
                f"CSV 컬럼 구조가 일치하지 않습니다 ({os.path.basename(filepath)}): 누락 컬럼 {missing}"
            )
        rows = list(reader)

    logger.info("[LOAD] CSV 파싱 완료 (파일명=%s, 행 수=%d)", os.path.basename(filepath), len(rows))
    return rows


def load_all_datasets(data_dir="data"):
    """
    data_dir 내의 OECD CSV 3종을 로드·정제하여 인메모리 딕셔너리로 반환한다.
    개별 파일 오류가 발생해도 전체 서버가 죽지 않도록 errors 리스트에 기록한다.
    """
    logger.info("[BOOT] CSV 데이터 파일 확인 시작 (data_dir=%s)", data_dir)

    dataset = {
        "countries": {},      # code -> {"code", "name", "name_ko", "is_wh_partner", "has_min_wage"}
        "aggregates": {},     # 집계 지역 코드 메타데이터
        "years": set(),
        "lfs": {},            # (code, year, sex) -> {"EMP": float, "UNE": float, "LF": float}
        "min_wage": {},       # (code, year, unit, pay_period) -> {"value": float, "price_base_year": str}
        "temp_emp": {},       # (code, year) -> float
        "files_status": {},
        "errors": [],
    }

    def register_area(code, name):
        if not code:
            return
        target = dataset["aggregates"] if code in AGGREGATE_CODES else dataset["countries"]
        if code not in target:
            target[code] = {
                "code": code,
                "name": name or code,
                "name_ko": COUNTRY_NAMES_KO.get(code, name or code),
                "is_wh_partner": code in WORKING_HOLIDAY_PARTNERS,
                "has_min_wage": False,
            }

    # 1. 청년 노동시장 데이터 (lfs_youth.csv)
    lfs_path = os.path.join(data_dir, "lfs_youth.csv")
    try:
        lfs_rows = _read_csv_rows(
            lfs_path,
            ["REF_AREA", "Reference area", "SEX", "AGE", "LABOUR_FORCE_STATUS", "TIME_PERIOD", "OBS_VALUE"],
        )
        for row in lfs_rows:
            if row.get("AGE") != "Y15T29":
                continue
            code = row.get("REF_AREA", "").strip()
            name = row.get("Reference area", "").strip()
            year = row.get("TIME_PERIOD", "").strip()
            sex = row.get("SEX", "").strip()
            status = row.get("LABOUR_FORCE_STATUS", "").strip()
            val = _parse_float(row.get("OBS_VALUE"))
            if not (code and year and sex and status):
                continue
            register_area(code, name)
            dataset["years"].add(year)
            if val is not None:
                bucket = dataset["lfs"].setdefault((code, year, sex), {})
                bucket[status] = val
        dataset["files_status"]["lfs_youth.csv"] = {"loaded": True, "rows": len(lfs_rows)}
    except Exception as exc:
        logger.exception("[ERROR] 청년 노동시장 CSV 로드 실패")
        dataset["files_status"]["lfs_youth.csv"] = {"loaded": False, "error": str(exc)}
        dataset["errors"].append(f"청년 노동시장 데이터(lfs_youth.csv) 로드 실패: {exc}")

    # 2. 실질 최저임금 데이터 (min_wage.csv)
    mw_path = os.path.join(data_dir, "min_wage.csv")
    try:
        mw_rows = _read_csv_rows(
            mw_path,
            ["REF_AREA", "Reference area", "UNIT_MEASURE", "PAY_PERIOD", "TIME_PERIOD", "OBS_VALUE", "BASE_PER"],
        )
        for row in mw_rows:
            code = row.get("REF_AREA", "").strip()
            name = row.get("Reference area", "").strip()
            year = row.get("TIME_PERIOD", "").strip()
            unit = row.get("UNIT_MEASURE", "").strip()
            pay_period = row.get("PAY_PERIOD", "").strip()
            base_per = row.get("BASE_PER", "").strip() or "2025"
            val = _parse_float(row.get("OBS_VALUE"))
            if not (code and year and unit and pay_period):
                continue
            register_area(code, name)
            dataset["years"].add(year)
            if val is not None:
                dataset["min_wage"][(code, year, unit, pay_period)] = {
                    "value": round(val, 2),
                    "price_base_year": base_per,
                }
                if code in dataset["countries"]:
                    dataset["countries"][code]["has_min_wage"] = True
        dataset["files_status"]["min_wage.csv"] = {"loaded": True, "rows": len(mw_rows)}
    except Exception as exc:
        logger.exception("[ERROR] 최저임금 CSV 로드 실패")
        dataset["files_status"]["min_wage.csv"] = {"loaded": False, "error": str(exc)}
        dataset["errors"].append(f"실질 최저임금 데이터(min_wage.csv) 로드 실패: {exc}")

    # 3. 청년 임시직 비율 데이터 (temp_emp.csv)
    temp_path = os.path.join(data_dir, "temp_emp.csv")
    try:
        temp_rows = _read_csv_rows(
            temp_path,
            ["REF_AREA", "Reference area", "AGE", "TIME_PERIOD", "OBS_VALUE"],
        )
        for row in temp_rows:
            if row.get("AGE") != "Y15T24":
                continue
            code = row.get("REF_AREA", "").strip()
            name = row.get("Reference area", "").strip()
            year = row.get("TIME_PERIOD", "").strip()
            val = _parse_float(row.get("OBS_VALUE"))
            if not (code and year):
                continue
            register_area(code, name)
            dataset["years"].add(year)
            if val is not None:
                dataset["temp_emp"][(code, year)] = round(val, 2)
        dataset["files_status"]["temp_emp.csv"] = {"loaded": True, "rows": len(temp_rows)}
    except Exception as exc:
        logger.exception("[ERROR] 임시직 비율 CSV 로드 실패")
        dataset["files_status"]["temp_emp.csv"] = {"loaded": False, "error": str(exc)}
        dataset["errors"].append(f"청년 임시직 비율 데이터(temp_emp.csv) 로드 실패: {exc}")

    dataset["years"] = sorted(dataset["years"], reverse=True)
    return dataset


def _build_labor_market(lfs_entry):
    """EMP, UNE, LF 원시값으로부터 청년 실업률 및 취업 비중을 계산한다."""
    if not lfs_entry:
        return None
    emp = lfs_entry.get("EMP")
    une = lfs_entry.get("UNE")
    lf = lfs_entry.get("LF")

    unemployment_rate = round((une / lf) * 100, 2) if (lf and lf > 0 and une is not None) else None
    employment_share = round((emp / lf) * 100, 2) if (lf and lf > 0 and emp is not None) else None

    return {
        "age_group": "15-29",
        "employed_thousands": round(emp, 2) if emp is not None else None,
        "unemployed_thousands": round(une, 2) if une is not None else None,
        "labour_force_thousands": round(lf, 2) if lf is not None else None,
        "unemployment_rate": unemployment_rate,
        "employment_share_in_lf": employment_share,
    }


def _min_max_range(values):
    """비어 있지 않은 숫자 리스트의 (최솟값, 최댓값)을 반환한다."""
    valid = [v for v in values if v is not None]
    if not valid:
        return None, None
    return min(valid), max(valid)


def _normalize_score(val, min_v, max_v, higher_is_better=True):
    """0~100 범위로 정규화한다."""
    if val is None or min_v is None or max_v is None:
        return None
    if max_v == min_v:
        return 50.0
    ratio = (val - min_v) / (max_v - min_v)
    if not higher_is_better:
        ratio = 1.0 - ratio
    return max(0.0, min(100.0, ratio * 100.0))


def _avg(values):
    valid = [v for v in values if v is not None]
    return sum(valid) / len(valid) if valid else None


def _build_labor_market_for_years(dataset, code, years, sex):
    """단일 연도 또는 기간(연도 리스트)의 노동시장 지표를 집계한다."""
    emps, unes, lfs = [], [], []
    unemp_rates, emp_shares = [], []

    for y in years:
        lm = _build_labor_market(dataset["lfs"].get((code, y, sex)))
        if not lm:
            continue
        if lm["employed_thousands"] is not None:
            emps.append(lm["employed_thousands"])
        if lm["unemployed_thousands"] is not None:
            unes.append(lm["unemployed_thousands"])
        if lm["labour_force_thousands"] is not None:
            lfs.append(lm["labour_force_thousands"])
        if lm["unemployment_rate"] is not None:
            unemp_rates.append(lm["unemployment_rate"])
        if lm["employment_share_in_lf"] is not None:
            emp_shares.append(lm["employment_share_in_lf"])

    if not (emps or unes or lfs or unemp_rates):
        return None

    return {
        "age_group": "15-29",
        "employed_thousands": round(_avg(emps), 2) if emps else None,
        "unemployed_thousands": round(_avg(unes), 2) if unes else None,
        "labour_force_thousands": round(_avg(lfs), 2) if lfs else None,
        "unemployment_rate": round(_avg(unemp_rates), 2) if unemp_rates else None,
        "employment_share_in_lf": round(_avg(emp_shares), 2) if emp_shares else None,
    }


def _build_country_entry(
    dataset,
    code,
    meta,
    years,
    period_label,
    sex,
    wage_unit,
    pay_period,
    w_cfg,
    ranges,
    temp_preference,
    wh_bonus,
):
    """단일 국가의 특정 연도(또는 기간) 지표를 정제하고 정규화 점수 + 워홀 가산점을 계산한다."""
    u_min, u_max = ranges["unemp"]
    w_min, w_max = ranges["wage"]
    t_min, t_max = ranges["temp"]

    notes = []
    labor_market = _build_labor_market_for_years(dataset, code, years, sex)
    if not labor_market:
        notes.append(f"{period_label} 청년 노동시장(15~29세) 데이터가 없습니다.")

    mw_vals = []
    base_year = "2025"
    for y in years:
        mw_entry = dataset["min_wage"].get((code, y, wage_unit, pay_period))
        if mw_entry and mw_entry["value"] is not None:
            mw_vals.append(mw_entry["value"])
            base_year = mw_entry["price_base_year"]

    if mw_vals:
        minimum_wage = {
            "value": round(_avg(mw_vals), 2),
            "unit": wage_unit,
            "pay_period": pay_period,
            "price_base_year": base_year,
        }
    else:
        minimum_wage = {
            "value": None,
            "unit": wage_unit,
            "pay_period": pay_period,
            "price_base_year": base_year,
        }
        if not meta["has_min_wage"]:
            notes.append("법정 최저임금 제도가 없는 국가입니다 (null 처리).")
        else:
            notes.append(f"{period_label} 최저임금 데이터가 없습니다.")

    temp_vals = [
        dataset["temp_emp"].get((code, y))
        for y in years
        if dataset["temp_emp"].get((code, y)) is not None
    ]
    temp_rate = round(_avg(temp_vals), 2) if temp_vals else None
    if temp_rate is None:
        notes.append(f"{period_label} 청년 임시직 비율(15~24세) 데이터가 없습니다.")

    sub_scores = {
        "unemployment": _normalize_score(
            labor_market["unemployment_rate"] if labor_market else None,
            u_min,
            u_max,
            higher_is_better=False,
        ),
        "min_wage": _normalize_score(
            minimum_wage["value"],
            w_min,
            w_max,
            higher_is_better=True,
        ),
        "temp_emp": _normalize_score(
            temp_rate,
            t_min,
            t_max,
            higher_is_better=(temp_preference != "lower"),
        ),
    }

    weighted_sum = 0.0
    active_weight = 0.0
    for key, sub in sub_scores.items():
        if sub is not None and w_cfg[key] > 0:
            weighted_sum += sub * w_cfg[key]
            active_weight += w_cfg[key]

    base_score = round(weighted_sum / active_weight, 1) if active_weight > 0 else None
    applied_bonus = round(wh_bonus, 1) if (meta["is_wh_partner"] and base_score is not None and wh_bonus > 0) else 0.0
    final_score = round(min(100.0, base_score + applied_bonus), 1) if base_score is not None else None

    has_all_data = (
        labor_market is not None
        and labor_market["unemployment_rate"] is not None
        and minimum_wage["value"] is not None
        and temp_rate is not None
    )

    return {
        "code": code,
        "name": meta["name"],
        "name_ko": meta["name_ko"],
        "is_wh_partner": meta["is_wh_partner"],
        "has_min_wage": meta["has_min_wage"],
        "has_all_data": has_all_data,
        "labor_market": labor_market,
        "minimum_wage": minimum_wage,
        "temporary_employment": {
            "age_group": "15-24",
            "rate": temp_rate,
        },
        "base_score": base_score,
        "wh_bonus_applied": applied_bonus,
        "score": final_score,
        "notes": notes,
    }


def _compute_vs_korea(entry, baseline):
    """기준 국가(한국) 대비 각 지표의 차이를 계산한다."""
    if not baseline:
        return None

    b_unemp = baseline["labor_market"]["unemployment_rate"] if baseline["labor_market"] else None
    c_unemp = entry["labor_market"]["unemployment_rate"] if entry["labor_market"] else None
    unemp_diff = round(c_unemp - b_unemp, 2) if (c_unemp is not None and b_unemp is not None) else None

    b_wage = baseline["minimum_wage"]["value"] if baseline["minimum_wage"] else None
    c_wage = entry["minimum_wage"]["value"] if entry["minimum_wage"] else None
    wage_diff = round(c_wage - b_wage, 2) if (c_wage is not None and b_wage is not None) else None
    wage_ratio = round(((c_wage / b_wage) - 1) * 100, 1) if (c_wage is not None and b_wage and b_wage > 0) else None

    b_temp = baseline["temporary_employment"]["rate"]
    c_temp = entry["temporary_employment"]["rate"]
    temp_diff = round(c_temp - b_temp, 2) if (c_temp is not None and b_temp is not None) else None

    score_diff = (
        round(entry["score"] - baseline["score"], 1)
        if (entry["score"] is not None and baseline["score"] is not None)
        else None
    )

    return {
        "score_diff": score_diff,
        "unemployment_rate_diff": unemp_diff,
        "min_wage_diff": wage_diff,
        "min_wage_ratio_pct": wage_ratio,
        "temp_emp_diff": temp_diff,
    }


def compare_countries(
    dataset,
    country_codes,
    year="2025",
    year_from=None,
    year_to=None,
    sex="_T",
    wage_unit="USD_PPP",
    pay_period="H",
    weights=None,
    temp_preference="higher",
    all_oecd=False,
    complete_only=False,
    wh_bonus=5.0,
):
    """
    선택된 국가(또는 한국 제외 전체 OECD 국가)들의 단일 연도 또는 기간별 지표를 통합하고
    한국(KOR) 기준 대비 차이 및 0~100 점수(+워홀 협정국 가산점)를 계산하여 반환한다.
    """
    errors = list(dataset.get("errors", []))
    available_years = sorted(dataset.get("years", []))

    if year_from and year_to:
        y1, y2 = str(year_from).strip(), str(year_to).strip()
        if y1 > y2:
            y1, y2 = y2, y1
        target_years = [y for y in available_years if y1 <= y <= y2]
        if not target_years:
            target_years = [str(year)]
            period_label = f"{year}년"
            period_mode = "single"
        else:
            period_label = f"{y1}~{y2}년 평균" if y1 != y2 else f"{y1}년"
            period_mode = "range" if y1 != y2 else "single"
    else:
        target_years = [str(year)]
        period_label = f"{year}년"
        period_mode = "single"

    try:
        wh_bonus_val = max(0.0, min(20.0, float(wh_bonus)))
    except (TypeError, ValueError):
        wh_bonus_val = 5.0

    if all_oecd:
        country_codes = [c for c in dataset["countries"].keys() if c != "KOR"]
    elif not country_codes:
        return {
            "year": year,
            "period_mode": period_mode,
            "period_label": period_label,
            "wh_bonus": wh_bonus_val,
            "sex": sex,
            "wage_unit": wage_unit,
            "pay_period": pay_period,
            "baseline": None,
            "countries": [],
            "errors": errors + ["비교할 국가를 최소 1개 이상 선택해 주세요."],
        }

    default_weights = {"unemployment": 40.0, "min_wage": 40.0, "temp_emp": 20.0}
    w_cfg = dict(default_weights)
    if isinstance(weights, dict):
        for key in default_weights:
            parsed = _parse_float(weights.get(key))
            if parsed is not None and parsed >= 0:
                w_cfg[key] = parsed

    if sum(w_cfg.values()) <= 0:
        errors.append("가중치 합계는 0보다 커야 합니다. 기본 가중치(40:40:20)로 계산합니다.")
        w_cfg = default_weights

    # 선택된 연도(또는 기간)의 전체 개별 OECD 국가 분포 기준 min/max 계산
    all_codes = list(dataset["countries"].keys())
    all_unemp = []
    all_wages = []
    all_temps = []

    for c in all_codes:
        lm = _build_labor_market_for_years(dataset, c, target_years, sex)
        if lm and lm["unemployment_rate"] is not None:
            all_unemp.append(lm["unemployment_rate"])
        mw_vals = [
            dataset["min_wage"][(c, y, wage_unit, pay_period)]["value"]
            for y in target_years
            if (c, y, wage_unit, pay_period) in dataset["min_wage"]
        ]
        if mw_vals:
            all_wages.append(_avg(mw_vals))
        t_vals = [
            dataset["temp_emp"][(c, y)]
            for y in target_years
            if (c, y) in dataset["temp_emp"]
        ]
        if t_vals:
            all_temps.append(_avg(t_vals))

    ranges = {
        "unemp": _min_max_range(all_unemp),
        "wage": _min_max_range(all_wages),
        "temp": _min_max_range(all_temps),
    }

    kor_meta = dataset["countries"].get("KOR")
    baseline = (
        _build_country_entry(
            dataset, "KOR", kor_meta, target_years, period_label, sex, wage_unit, pay_period, w_cfg, ranges, temp_preference, 0.0
        )
        if kor_meta
        else None
    )

    results = []
    seen = set()
    for raw_code in country_codes:
        code = str(raw_code).strip().upper()
        if not code or code in seen:
            continue
        seen.add(code)

        meta = dataset["countries"].get(code) or dataset["aggregates"].get(code)
        if not meta:
            errors.append(f"존재하지 않는 국가 코드입니다: {code}")
            continue

        entry = _build_country_entry(
            dataset, code, meta, target_years, period_label, sex, wage_unit, pay_period, w_cfg, ranges, temp_preference, wh_bonus_val
        )
        if complete_only and not entry["has_all_data"]:
            continue
        entry["vs_korea"] = _compute_vs_korea(entry, baseline)
        results.append(entry)

    # 점수 높은 순 정렬 (점수 없는 국가는 뒤로)
    results.sort(key=lambda item: (item["score"] is not None, item["score"] or -1), reverse=True)

    logger.info("[CALC] 지표 정제 및 점수 계산 완료 (대상 국가 수=%d, 기간=%s)", len(results), period_label)
    return {
        "year": year,
        "period_mode": period_mode,
        "period_label": period_label,
        "wh_bonus": wh_bonus_val,
        "complete_only": bool(complete_only),
        "sex": sex,
        "wage_unit": wage_unit,
        "pay_period": pay_period,
        "baseline": baseline,
        "oecd_reference": {
            "unemployment_rate_avg": round(sum(all_unemp) / len(all_unemp), 2) if all_unemp else None,
            "min_wage_avg": round(sum(all_wages) / len(all_wages), 2) if all_wages else None,
            "temp_emp_avg": round(sum(all_temps) / len(all_temps), 2) if all_temps else None,
        },
        "countries": results,
        "errors": errors,
    }
