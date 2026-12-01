const state = {
  allCountries: [],
  selectedCodes: new Set(),
  years: [],
  allOecdMode: true,
  expanded: false,
  lastData: null,
};

const POPULAR_PRESET = ["AUS", "CAN", "GBR", "JPN", "DEU"];
const TOP_LIMIT = 10;

function logEvent(tag, message, detail = null, isError = false) {
  const time = new Date().toLocaleTimeString("ko-KR", { hour12: false });
  const detailText = detail ? ` ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : "";
  const line = `${time} [${tag}] ${message}${detailText}`;

  if (isError) {
    console.error(`[${tag}] ${message}`, detail || "");
  } else {
    console.log(`[${tag}] ${message}`, detail || "");
  }

  const box = document.getElementById("frontend-log-list");
  if (!box) return;
  const row = document.createElement("div");
  row.className = `log-line${isError ? " is-error" : ""}`;
  row.textContent = line;
  box.appendChild(row);
  box.scrollTop = box.scrollHeight;
}

async function refreshBackendLogs() {
  try {
    const res = await fetch("/api/logs");
    if (!res.ok) return;
    const data = await res.json();
    const box = document.getElementById("backend-log-list");
    if (!box) return;
    box.innerHTML = (data.logs || [])
      .map((line) => {
        const errCls = line.includes("[ERROR]") ? " is-error" : "";
        return `<div class="log-line${errCls}">${escapeHtml(line)}</div>`;
      })
      .join("");
    box.scrollTop = box.scrollHeight;
  } catch (_) {
    // 로그 조회 실패 시 화면 동작에는 영향 주지 않음
  }
}

function escapeHtml(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

document.addEventListener("DOMContentLoaded", () => {
  logEvent("PAGE", "페이지 로드 완료");
  bindEvents();
  initCountries();
});

function bindEvents() {
  const sliders = [
    ["weight-unemp", "weight-unemp-val"],
    ["weight-wage", "weight-wage-val"],
    ["weight-temp", "weight-temp-val"],
  ];
  sliders.forEach(([inputId, labelId]) => {
    const el = document.getElementById(inputId);
    const valEl = document.getElementById(labelId);
    el.addEventListener("input", () => {
      valEl.textContent = `${el.value}%`;
    });
    el.addEventListener("change", runComparison);
  });

  // 분석 기간 모드 전환 (단일 연도 vs 기간별 평균)
  document.getElementById("select-period-mode").addEventListener("change", (e) => {
    const isRange = e.target.value === "range";
    document.getElementById("single-year-group").classList.toggle("hidden", isRange);
    document.getElementById("range-year-group").classList.toggle("hidden", !isRange);
    runComparison();
  });

  // 기준 연도, 기간, 성별, 임금, 가산점, 전체데이터 필터 변경 시 즉시 재분석
  [
    "select-year",
    "select-year-from",
    "select-year-to",
    "select-sex",
    "select-wage-unit",
    "select-pay-period",
    "select-temp-pref",
    "select-wh-bonus",
    "filter-complete-only",
  ].forEach((id) => {
    document.getElementById(id).addEventListener("change", runComparison);
  });

  document.getElementById("filter-wh-only").addEventListener("change", renderCountryChips);

  document.getElementById("preset-all-oecd").addEventListener("click", () => {
    state.allOecdMode = true;
    state.expanded = false;
    state.selectedCodes = new Set(
      state.allCountries.filter((c) => c.code !== "KOR").map((c) => c.code)
    );
    updateModeIndicator();
    renderCountryChips();
    runComparison();
  });

  document.getElementById("preset-popular").addEventListener("click", () => {
    state.allOecdMode = false;
    state.expanded = true;
    state.selectedCodes = new Set(POPULAR_PRESET);
    updateModeIndicator();
    renderCountryChips();
    runComparison();
  });

  document.getElementById("btn-clear").addEventListener("click", () => {
    state.allOecdMode = false;
    state.selectedCodes.clear();
    updateModeIndicator();
    renderCountryChips();
    document.getElementById("results-section").classList.add("hidden");
  });

  document.getElementById("btn-compare").addEventListener("click", () => {
    state.allOecdMode = false;
    state.expanded = true;
    updateModeIndicator();
    runComparison();
  });

  document.getElementById("btn-toggle-expand").addEventListener("click", () => {
    state.expanded = !state.expanded;
    if (state.lastData) {
      renderResults(state.lastData);
    }
  });

  document.getElementById("btn-clear-logs").addEventListener("click", () => {
    document.getElementById("frontend-log-list").innerHTML = "";
    document.getElementById("backend-log-list").innerHTML = "";
  });

  document.getElementById("btn-copy-logs").addEventListener("click", async () => {
    const fe = document.getElementById("frontend-log-list").innerText;
    const be = document.getElementById("backend-log-list").innerText;
    const combined = `=== Frontend Logs ===\n${fe}\n\n=== Backend Logs ===\n${be}`;
    try {
      await navigator.clipboard.writeText(combined);
      logEvent("LOG", "실시간 로그를 클립보드에 복사했습니다.");
    } catch (_) {
      logEvent("ERROR", "클립보드 복사에 실패했습니다.", null, true);
    }
  });
}

function updateModeIndicator() {
  const el = document.getElementById("mode-indicator");
  el.textContent = state.allOecdMode
    ? "현재 모드: 한국 대비 OECD 전체 랭킹"
    : `현재 모드: 직접 선택 (${state.selectedCodes.size}개국)`;
}

async function initCountries() {
  try {
    const res = await fetch("/api/countries");
    const data = await res.json();
    if (!res.ok) {
      throw new Error((data.errors || []).join(", ") || "국가 목록을 불러오지 못했습니다.");
    }

    state.allCountries = data.countries || [];
    state.years = data.years || [];

    const yearOptions = state.years
      .map((y) => `<option value="${y}">${y}년</option>`)
      .join("");
    const yearSelect = document.getElementById("select-year");
    const yearFromSelect = document.getElementById("select-year-from");
    const yearToSelect = document.getElementById("select-year-to");

    yearSelect.innerHTML = yearOptions;
    yearFromSelect.innerHTML = yearOptions;
    yearToSelect.innerHTML = yearOptions;

    if (state.years.includes("2025")) {
      yearSelect.value = "2025";
      yearToSelect.value = "2025";
    }
    if (state.years.includes("2020")) {
      yearFromSelect.value = "2020";
    }

    logEvent("INIT", `국가 목록 로드 완료 (총 ${state.allCountries.length}개국)`);
    state.selectedCodes = new Set(
      state.allCountries.filter((c) => c.code !== "KOR").map((c) => c.code)
    );
    renderCountryChips();
    updateModeIndicator();
    runComparison();
  } catch (err) {
    logEvent("ERROR", "요청 또는 렌더링 중 오류 발생", err.message, true);
    showError([err.message]);
  }
}

function renderCountryChips() {
  const whOnly = document.getElementById("filter-wh-only").checked;
  const container = document.getElementById("country-chips");
  const filtered = state.allCountries.filter((c) => c.code !== "KOR" && (!whOnly || c.is_wh_partner));

  container.innerHTML = filtered
    .map((c) => {
      const selected = state.selectedCodes.has(c.code) ? "selected" : "";
      const whBadge = c.is_wh_partner ? `<span class="chip-badge">워홀</span>` : "";
      return `
        <button type="button" class="country-chip ${selected}" data-code="${c.code}">
          <span>${c.name_ko}</span>
          <span class="chip-code">${c.code}</span>
          ${whBadge}
        </button>
      `;
    })
    .join("");

  container.querySelectorAll(".country-chip").forEach((btn) => {
    btn.addEventListener("click", () => {
      const code = btn.dataset.code;
      state.allOecdMode = false;
      if (state.selectedCodes.has(code)) {
        state.selectedCodes.delete(code);
      } else {
        state.selectedCodes.add(code);
      }
      updateModeIndicator();
      renderCountryChips();
    });
  });

  document.getElementById("selected-count").textContent = state.selectedCodes.size;
}

async function runComparison() {
  const countries = Array.from(state.selectedCodes);
  const periodMode = document.getElementById("select-period-mode").value;
  const year = document.getElementById("select-year").value;
  const yearFrom = periodMode === "range" ? document.getElementById("select-year-from").value : null;
  const yearTo = periodMode === "range" ? document.getElementById("select-year-to").value : null;
  const sex = document.getElementById("select-sex").value;
  const wageUnit = document.getElementById("select-wage-unit").value;
  const payPeriod = document.getElementById("select-pay-period").value;
  const tempPreference = document.getElementById("select-temp-pref").value;
  const completeOnly = document.getElementById("filter-complete-only").checked;
  const whBonus = Number(document.getElementById("select-wh-bonus").value);
  const weights = {
    unemployment: Number(document.getElementById("weight-unemp").value),
    min_wage: Number(document.getElementById("weight-wage").value),
    temp_emp: Number(document.getElementById("weight-temp").value),
  };

  const badgeText = periodMode === "range"
    ? `${yearFrom <= yearTo ? yearFrom : yearTo}~${yearFrom <= yearTo ? yearTo : yearFrom}년 기간 분석`
    : `${year}년 단일 연도 분석`;
  document.getElementById("active-year-badge").textContent = badgeText;
  document.getElementById("wh-bonus-pill").textContent =
    whBonus > 0 ? `워홀 협정국 가산점: +${whBonus}점 적용 중` : "워홀 협정국 가산점: 미적용 (0점)";

  logEvent("COMPARE", "국가 비교 요청 시작", {
    allOecdMode: state.allOecdMode,
    completeOnly,
    period: badgeText,
    whBonus,
  });

  if (!state.allOecdMode && countries.length === 0) {
    showError(["비교할 국가를 최소 1개 이상 선택하거나 '한국 대비 OECD 전체 (Top 10)' 버튼을 눌러주세요."]);
    return;
  }

  hideError();

  try {
    const res = await fetch("/api/compare", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        all_oecd: state.allOecdMode,
        complete_only: completeOnly,
        wh_bonus: whBonus,
        countries,
        year,
        year_from: yearFrom,
        year_to: yearTo,
        sex,
        wage_unit: wageUnit,
        pay_period: payPeriod,
        weights,
        temp_preference: tempPreference,
      }),
    });
    const data = await res.json();
    logEvent("DATA", `비교 데이터 수신 완료 (국가 수=${(data.countries || []).length}, 에러 수=${(data.errors || []).length})`);

    if (data.errors && data.errors.length > 0) {
      showError(data.errors);
    }

    if (!res.ok) {
      refreshBackendLogs();
      return;
    }

    state.lastData = data;
    renderResults(data);
    refreshBackendLogs();
  } catch (err) {
    logEvent("ERROR", "요청 또는 렌더링 중 오류 발생", err.message, true);
    showError(["서버와 통신하는 중 오류가 발생했습니다."]);
  }
}

function formatDiffBadge(diff, unit, invertGood = false) {
  if (diff === null || diff === undefined) return "";
  if (diff === 0) return `<span class="diff-pill diff-neutral">한국과 동일</span>`;
  const sign = diff > 0 ? "+" : "";
  const isGood = invertGood ? diff < 0 : diff > 0;
  const cls = isGood ? "diff-good" : "diff-bad";
  return `<span class="diff-pill ${cls}">한국 대비 ${sign}${diff}${unit}</span>`;
}

function renderResults(data) {
  const section = document.getElementById("results-section");
  section.classList.remove("hidden");

  const ref = data.oecd_reference || {};
  const wageUnitLabel = data.wage_unit === "USD_PPP" ? "USD (PPP)" : "USD (환율)";
  const periodLabel = data.pay_period === "H" ? "시급" : "연봉";

  const periodText = data.period_label || `${data.year}년`;

  // 대한민국 기준선 카드
  const kor = data.baseline;
  const korCard = document.getElementById("korea-baseline-card");
  if (kor) {
    const kUnemp = kor.labor_market?.unemployment_rate;
    const kWage = kor.minimum_wage?.value;
    const kTemp = kor.temporary_employment?.rate;
    korCard.innerHTML = `
      <div class="korea-head">
        <div class="korea-title">🇰🇷 비교 기준: 대한민국 (KOR) · ${periodText}</div>
        <span class="summary-meta">기준 종합점수 ${kor.score ?? "-"}점</span>
      </div>
      <div class="korea-metrics">
        <div class="korea-stat">
          <small>한국 청년 실업률 (15~29세)</small>
          <strong>${kUnemp !== null && kUnemp !== undefined ? kUnemp + "%" : "데이터 없음"}</strong>
        </div>
        <div class="korea-stat">
          <small>한국 실질 최저임금 (${periodLabel} · ${wageUnitLabel})</small>
          <strong>${kWage !== null && kWage !== undefined ? "$" + kWage.toLocaleString() : "데이터 없음"}</strong>
        </div>
        <div class="korea-stat">
          <small>한국 청년 임시직 비율 (15~24세)</small>
          <strong>${kTemp !== null && kTemp !== undefined ? kTemp + "%" : "데이터 없음"}</strong>
        </div>
      </div>
    `;
  } else {
    korCard.innerHTML = "";
  }

  document.getElementById("oecd-ref-bar").innerHTML = `
    <div class="ref-box">
      <div class="ref-label">OECD 평균 청년 실업률 (${periodText})</div>
      <div class="ref-value">${ref.unemployment_rate_avg !== null ? ref.unemployment_rate_avg + "%" : "-"}</div>
    </div>
    <div class="ref-box">
      <div class="ref-label">OECD 평균 실질 최저임금 (${periodLabel} · ${wageUnitLabel})</div>
      <div class="ref-value">${ref.min_wage_avg !== null ? "$" + ref.min_wage_avg.toLocaleString() : "-"}</div>
    </div>
    <div class="ref-box">
      <div class="ref-label">OECD 평균 청년 임시직 비율 (15~24세)</div>
      <div class="ref-value">${ref.temp_emp_avg !== null ? ref.temp_emp_avg + "%" : "-"}</div>
    </div>
  `;

  const allItems = data.countries || [];
  const shouldTruncate = state.allOecdMode && !state.expanded && allItems.length > TOP_LIMIT;
  const visibleItems = shouldTruncate ? allItems.slice(0, TOP_LIMIT) : allItems;

  document.getElementById("cards-heading").textContent = state.allOecdMode
    ? `한국 대비 OECD ${state.expanded ? `전체 ${allItems.length}개국` : `상위 ${Math.min(TOP_LIMIT, allItems.length)}개국`}`
    : `선택 국가 비교 (${allItems.length}개국)`;
  document.getElementById("cards-subheading").textContent =
    `${periodText} 반영${data.complete_only ? " · 3대 지표 완비 국가만" : ""} · 총 ${allItems.length}개국 중 ${visibleItems.length}개국 표시 중`;

  const expandWrap = document.getElementById("expand-wrap");
  const expandBtn = document.getElementById("btn-toggle-expand");
  if (state.allOecdMode && allItems.length > TOP_LIMIT) {
    expandWrap.classList.remove("hidden");
    const restCount = allItems.length - TOP_LIMIT;
    expandBtn.textContent = state.expanded
      ? "상위 10개국만 보기 (접기)"
      : `나머지 ${restCount}개국 확장하기 (전체 ${allItems.length}개국 보기)`;
  } else {
    expandWrap.classList.add("hidden");
  }

  document.getElementById("th-wage").textContent = `실질 최저임금 (${periodLabel} · ${wageUnitLabel})`;

  const maxWage = Math.max(...allItems.map((c) => (c.minimum_wage?.value || 0)), 1);

  document.getElementById("cards-grid").innerHTML = visibleItems
    .map((c, idx) => {
      const unemp = c.labor_market ? c.labor_market.unemployment_rate : null;
      const wage = c.minimum_wage ? c.minimum_wage.value : null;
      const temp = c.temporary_employment ? c.temporary_employment.rate : null;
      const vs = c.vs_korea || {};

      const unempPct = unemp !== null ? Math.min(100, unemp * 3) : 0;
      const wagePct = wage !== null ? Math.min(100, (wage / maxWage) * 100) : 0;
      const tempPct = temp !== null ? Math.min(100, temp) : 0;

      const notesHtml = c.notes && c.notes.length > 0
        ? `<div class="card-notes">${c.notes.join("<br>")}</div>`
        : "";

      const bonusTag = c.wh_bonus_applied > 0
        ? `<span class="wh-bonus-tag">워홀 가산 +${c.wh_bonus_applied}점</span>`
        : "";
      const scoreDetail = c.wh_bonus_applied > 0 && c.base_score !== null
        ? `<div class="score-breakdown">기본 ${c.base_score} +${c.wh_bonus_applied}</div>`
        : "";

      return `
        <article class="country-card ${idx < 3 ? "top-rank" : ""}">
          <div class="card-top">
            <div>
              <div class="card-rank">#${idx + 1} ${c.is_wh_partner ? "· 워홀 협정국" : ""} ${bonusTag}</div>
              <h3 class="card-title">${c.name_ko} (${c.code})</h3>
              <div class="card-sub">${c.name}</div>
            </div>
            <div class="score-pill">
              <small>종합점수</small>
              <strong>${c.score !== null ? c.score : "-"}</strong>
              ${scoreDetail}
            </div>
          </div>

          <div class="metric-row">
            <div class="metric-head">
              <span>청년 실업률 ${formatDiffBadge(vs.unemployment_rate_diff, "%p", true)}</span>
              <strong>${unemp !== null ? unemp + "%" : "데이터 없음"}</strong>
            </div>
            <div class="bar-track"><div class="bar-fill" style="width:${unempPct}%"></div></div>
          </div>

          <div class="metric-row">
            <div class="metric-head">
              <span>실질 최저임금 ${formatDiffBadge(vs.min_wage_ratio_pct, "%", false)}</span>
              <strong>${wage !== null ? "$" + wage.toLocaleString() : "법정 최저임금 없음/결측"}</strong>
            </div>
            <div class="bar-track"><div class="bar-fill wage" style="width:${wagePct}%"></div></div>
          </div>

          <div class="metric-row">
            <div class="metric-head">
              <span>청년 임시직 비율 ${formatDiffBadge(vs.temp_emp_diff, "%p", false)}</span>
              <strong>${temp !== null ? temp + "%" : "데이터 없음"}</strong>
            </div>
            <div class="bar-track"><div class="bar-fill temp" style="width:${tempPct}%"></div></div>
          </div>

          ${notesHtml}
        </article>
      `;
    })
    .join("");

  document.getElementById("table-body").innerHTML = visibleItems
    .map((c, idx) => {
      const lm = c.labor_market;
      const vs = c.vs_korea || {};
      const unemp = lm && lm.unemployment_rate !== null ? `${lm.unemployment_rate}%` : `<span class="null-text">null</span>`;
      const emp = lm && lm.employed_thousands !== null ? `${lm.employed_thousands.toLocaleString()}천 명` : `<span class="null-text">null</span>`;
      const wage = c.minimum_wage && c.minimum_wage.value !== null ? `$${c.minimum_wage.value.toLocaleString()}` : `<span class="null-text">null</span>`;
      const temp = c.temporary_employment && c.temporary_employment.rate !== null ? `${c.temporary_employment.rate}%` : `<span class="null-text">null</span>`;
      const scoreDiff = formatDiffBadge(vs.score_diff, "점", false);
      const bonusCell = c.wh_bonus_applied > 0 ? `<span class="wh-bonus-tag">+${c.wh_bonus_applied}점</span>` : "";
      const noteText = c.notes && c.notes.length > 0 ? c.notes.join(" / ") : "정상";

      return `
        <tr>
          <td><strong>${idx + 1}</strong></td>
          <td>${c.name_ko} (${c.code}) ${bonusCell}</td>
          <td><strong>${c.score !== null ? c.score : "-"}</strong> ${scoreDiff}</td>
          <td>${unemp}</td>
          <td>${emp}</td>
          <td>${wage}</td>
          <td>${temp}</td>
          <td>${noteText}</td>
        </tr>
      `;
    })
    .join("");

  logEvent("RENDER", "비교 카드 및 차트/표 렌더링 완료");
}

function showError(messages) {
  const banner = document.getElementById("error-banner");
  banner.innerHTML = messages.map((m) => `<div>• ${m}</div>`).join("");
  banner.classList.remove("hidden");
}

function hideError() {
  const banner = document.getElementById("error-banner");
  banner.classList.add("hidden");
  banner.innerHTML = "";
}
