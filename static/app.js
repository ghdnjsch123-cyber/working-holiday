const state = {
  allCountries: [],
  selectedCodes: new Set(["AUS", "CAN", "GBR", "JPN", "DEU"]),
  years: [],
};

const POPULAR_PRESET = ["AUS", "CAN", "GBR", "JPN", "DEU"];
const ENGLISH_PRESET = ["AUS", "CAN", "GBR", "NZL"];

document.addEventListener("DOMContentLoaded", () => {
  console.log("[PAGE] 페이지 로드 완료");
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
  });

  document.getElementById("filter-wh-only").addEventListener("change", renderCountryChips);

  document.getElementById("preset-popular").addEventListener("click", () => {
    state.selectedCodes = new Set(POPULAR_PRESET);
    renderCountryChips();
    runComparison();
  });

  document.getElementById("preset-english").addEventListener("click", () => {
    state.selectedCodes = new Set(ENGLISH_PRESET);
    renderCountryChips();
    runComparison();
  });

  document.getElementById("btn-clear").addEventListener("click", () => {
    state.selectedCodes.clear();
    renderCountryChips();
    document.getElementById("results-section").classList.add("hidden");
  });

  document.getElementById("btn-compare").addEventListener("click", runComparison);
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

    const yearSelect = document.getElementById("select-year");
    yearSelect.innerHTML = state.years
      .map((y) => `<option value="${y}">${y}년</option>`)
      .join("");
    if (state.years.includes("2025")) {
      yearSelect.value = "2025";
    }

    console.log(`[INIT] 국가 목록 로드 완료 (총 ${state.allCountries.length}개국)`);
    renderCountryChips();
    runComparison();
  } catch (err) {
    console.error("[ERROR] 요청 또는 렌더링 중 오류 발생", err);
    showError([err.message]);
  }
}

function renderCountryChips() {
  const whOnly = document.getElementById("filter-wh-only").checked;
  const container = document.getElementById("country-chips");
  const filtered = state.allCountries.filter((c) => !whOnly || c.is_wh_partner);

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
      if (state.selectedCodes.has(code)) {
        state.selectedCodes.delete(code);
      } else {
        state.selectedCodes.add(code);
      }
      renderCountryChips();
    });
  });

  document.getElementById("selected-count").textContent = state.selectedCodes.size;
}

async function runComparison() {
  const countries = Array.from(state.selectedCodes);
  const year = document.getElementById("select-year").value;
  const sex = document.getElementById("select-sex").value;
  const wageUnit = document.getElementById("select-wage-unit").value;
  const payPeriod = document.getElementById("select-pay-period").value;
  const tempPreference = document.getElementById("select-temp-pref").value;
  const weights = {
    unemployment: Number(document.getElementById("weight-unemp").value),
    min_wage: Number(document.getElementById("weight-wage").value),
    temp_emp: Number(document.getElementById("weight-temp").value),
  };

  console.log("[COMPARE] 국가 비교 요청 시작", { countries, year, sex, wageUnit, payPeriod, weights });

  if (countries.length === 0) {
    showError(["비교할 국가를 최소 1개 이상 선택해 주세요."]);
    return;
  }

  hideError();

  try {
    const res = await fetch("/api/compare", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        countries,
        year,
        sex,
        wage_unit: wageUnit,
        pay_period: payPeriod,
        weights,
        temp_preference: tempPreference,
      }),
    });
    const data = await res.json();
    console.log(`[DATA] 비교 데이터 수신 완료 (국가 수=${(data.countries || []).length}, 에러 수=${(data.errors || []).length})`);

    if (data.errors && data.errors.length > 0) {
      showError(data.errors);
    }

    if (!res.ok) {
      return;
    }

    renderResults(data);
  } catch (err) {
    console.error("[ERROR] 요청 또는 렌더링 중 오류 발생", err);
    showError(["서버와 통신하는 중 오류가 발생했습니다."]);
  }
}

function renderResults(data) {
  const section = document.getElementById("results-section");
  section.classList.remove("hidden");

  const ref = data.oecd_reference || {};
  const wageUnitLabel = data.wage_unit === "USD_PPP" ? "USD (PPP)" : "USD (환율)";
  const periodLabel = data.pay_period === "H" ? "시급" : "연봉";

  document.getElementById("oecd-ref-bar").innerHTML = `
    <div class="ref-box">
      <div class="ref-label">OECD 개별국 평균 청년 실업률 (${data.year})</div>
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

  document.getElementById("th-wage").textContent = `실질 최저임금 (${periodLabel} · ${wageUnitLabel})`;

  const items = data.countries || [];
  const maxWage = Math.max(...items.map((c) => (c.minimum_wage?.value || 0)), 1);

  document.getElementById("cards-grid").innerHTML = items
    .map((c, idx) => {
      const unemp = c.labor_market ? c.labor_market.unemployment_rate : null;
      const wage = c.minimum_wage ? c.minimum_wage.value : null;
      const temp = c.temporary_employment ? c.temporary_employment.rate : null;

      const unempPct = unemp !== null ? Math.min(100, unemp * 3) : 0;
      const wagePct = wage !== null ? Math.min(100, (wage / maxWage) * 100) : 0;
      const tempPct = temp !== null ? Math.min(100, temp) : 0;

      const notesHtml = c.notes && c.notes.length > 0
        ? `<div class="card-notes">${c.notes.join("<br>")}</div>`
        : "";

      return `
        <article class="country-card">
          <div class="card-top">
            <div>
              <div class="card-rank">#${idx + 1} 추천</div>
              <h3 class="card-title">${c.name_ko} (${c.code})</h3>
              <div class="card-sub">${c.name} ${c.is_wh_partner ? "· 워홀 협정국" : ""}</div>
            </div>
            <div class="score-pill">
              <small>종합점수</small>
              <strong>${c.score !== null ? c.score : "-"}</strong>
            </div>
          </div>

          <div class="metric-row">
            <div class="metric-head">
              <span>청년 실업률 (15~29세)</span>
              <strong>${unemp !== null ? unemp + "%" : "데이터 없음"}</strong>
            </div>
            <div class="bar-track"><div class="bar-fill" style="width:${unempPct}%"></div></div>
          </div>

          <div class="metric-row">
            <div class="metric-head">
              <span>실질 최저임금 (${periodLabel})</span>
              <strong>${wage !== null ? "$" + wage.toLocaleString() : "법정 최저임금 없음/결측"}</strong>
            </div>
            <div class="bar-track"><div class="bar-fill wage" style="width:${wagePct}%"></div></div>
          </div>

          <div class="metric-row">
            <div class="metric-head">
              <span>청년 임시직 비율 (15~24세)</span>
              <strong>${temp !== null ? temp + "%" : "데이터 없음"}</strong>
            </div>
            <div class="bar-track"><div class="bar-fill temp" style="width:${tempPct}%"></div></div>
          </div>

          ${notesHtml}
        </article>
      `;
    })
    .join("");

  document.getElementById("table-body").innerHTML = items
    .map((c, idx) => {
      const lm = c.labor_market;
      const unemp = lm && lm.unemployment_rate !== null ? `${lm.unemployment_rate}%` : `<span class="null-text">null</span>`;
      const emp = lm && lm.employed_thousands !== null ? `${lm.employed_thousands.toLocaleString()}천 명` : `<span class="null-text">null</span>`;
      const wage = c.minimum_wage && c.minimum_wage.value !== null ? `$${c.minimum_wage.value.toLocaleString()}` : `<span class="null-text">null</span>`;
      const temp = c.temporary_employment && c.temporary_employment.rate !== null ? `${c.temporary_employment.rate}%` : `<span class="null-text">null</span>`;
      const noteText = c.notes && c.notes.length > 0 ? c.notes.join(" / ") : "정상";

      return `
        <tr>
          <td><strong>${idx + 1}</strong></td>
          <td>${c.name_ko} (${c.code})</td>
          <td><strong>${c.score !== null ? c.score : "-"}</strong></td>
          <td>${unemp}</td>
          <td>${emp}</td>
          <td>${wage}</td>
          <td>${temp}</td>
          <td>${noteText}</td>
        </tr>
      `;
    })
    .join("");

  console.log("[RENDER] 비교 카드 및 차트/표 렌더링 완료");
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
