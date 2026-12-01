from collections import deque
import logging
import os

from dotenv import load_dotenv
from flask import Flask, jsonify, render_template, request

from data_loader import compare_countries, load_all_datasets

load_dotenv()

LOG_BUFFER = deque(maxlen=120)


class MemoryLogHandler(logging.Handler):
    """최근 백엔드 로그를 메모리에 보관해 /api/logs로 제공한다."""

    def emit(self, record):
        LOG_BUFFER.append(self.format(record))


log_formatter = logging.Formatter("%(asctime)s [%(levelname)s] %(message)s")
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
)
memory_handler = MemoryLogHandler()
memory_handler.setFormatter(log_formatter)
logging.getLogger().addHandler(memory_handler)

logger = logging.getLogger(__name__)

app = Flask(__name__)
DATA_DIR = os.getenv("DATA_DIR", "data")
DATASET = load_all_datasets(DATA_DIR)


@app.route("/", methods=["GET"])
def index():
    return render_template("index.html")


@app.route("/health", methods=["GET"])
def health():
    files_status = DATASET.get("files_status", {})
    all_loaded = bool(files_status) and all(
        info.get("loaded", False) for info in files_status.values()
    )
    status_code = 200 if all_loaded else 500
    return jsonify(
        {
            "status": "ok" if all_loaded else "degraded",
            "data_dir": DATA_DIR,
            "files": files_status,
            "country_count": len(DATASET.get("countries", {})),
            "years": DATASET.get("years", []),
            "errors": DATASET.get("errors", []),
        }
    ), status_code


@app.route("/api/countries", methods=["GET"])
def get_countries():
    countries = sorted(
        DATASET.get("countries", {}).values(),
        key=lambda c: (not c["is_wh_partner"], c["name_ko"]),
    )
    return jsonify(
        {
            "countries": countries,
            "years": DATASET.get("years", []),
            "total": len(countries),
            "errors": DATASET.get("errors", []),
        }
    )


@app.route("/api/logs", methods=["GET"])
def get_logs():
    return jsonify({"logs": list(LOG_BUFFER)})


@app.route("/api/compare", methods=["POST"])
def api_compare():
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify({"countries": [], "errors": ["올바른 JSON 요청 형식이 아닙니다."]}), 400

    country_codes = payload.get("countries", [])
    all_oecd = bool(payload.get("all_oecd", False))
    complete_only = bool(payload.get("complete_only", False))
    wh_bonus = payload.get("wh_bonus", 5.0)
    year = str(payload.get("year", "2025")).strip()
    year_from = payload.get("year_from")
    year_to = payload.get("year_to")
    sex = str(payload.get("sex", "_T")).strip()
    wage_unit = str(payload.get("wage_unit", "USD_PPP")).strip()
    pay_period = str(payload.get("pay_period", "H")).strip()
    weights = payload.get("weights")
    temp_preference = str(payload.get("temp_preference", "higher")).strip()

    logger.info(
        "[REQUEST] POST /api/compare all_oecd=%s complete_only=%s year=%s range=%s~%s wh_bonus=%s",
        all_oecd,
        complete_only,
        year,
        year_from,
        year_to,
        wh_bonus,
    )

    try:
        result = compare_countries(
            DATASET,
            country_codes=country_codes,
            year=year,
            year_from=year_from,
            year_to=year_to,
            sex=sex,
            wage_unit=wage_unit,
            pay_period=pay_period,
            weights=weights,
            temp_preference=temp_preference,
            all_oecd=all_oecd,
            complete_only=complete_only,
            wh_bonus=wh_bonus,
        )
        status_code = 400 if (not result["countries"] and result["errors"]) else 200
        logger.info(
            "[RESPONSE] 반환 완료 (성공 수=%d, 에러 개수=%d)",
            len(result["countries"]),
            len(result["errors"]),
        )
        return jsonify(result), status_code
    except Exception:
        logger.exception("[ERROR] /api/compare 처리 실패")
        return jsonify({"countries": [], "errors": ["서버 내부 데이터 처리 중 오류가 발생했습니다."]}), 500


if __name__ == "__main__":
    debug_mode = os.getenv("FLASK_DEBUG", "false").lower() == "true"
    app.run(host="127.0.0.1", port=5000, debug=debug_mode)
