import {width, height, plate, traceCsv} from './records.mjs';
import {saveShift, openShift} from './archive.mjs';
import {
  createShift,
  applyShiftAction,
  selectPlan,
  selectedPlan,
  nextGuidedAction,
  planProgress,
  matchingPlan,
  logClampRun,
  shiftReading,
  SHIFT_HANDOFF_KEY,
} from './shift.mjs';
import {WORK_ORDER, ACTION_LABELS, buildPlans, enumerateGearGrid, stockComparison} from './order.mjs';
import {
  verifyBothClamps,
  returnLabelJudgments,
  preserveLengthReading,
  verifyEvidenceSeal,
} from './clamp.mjs';

const fmt = (value, digits = 3) => (Number.isFinite(value) ? value.toFixed(digits) : '–');
const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[ch]));

function downloadBlob(blob, name) {
  const href = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = href;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(href), 2000);
}

function canvasDataUrl(buffer, mode) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.getContext('2d').putImageData(new ImageData(buffer, width, height), 0, 0);
  return canvas.toDataURL('image/png');
}

const TEMPLATE = `
<div class="sh-wrap">
  <div class="sh-head">
    <div>
      <h2>出线班单 <span class="sh-en">Outgoing-line shift sheet · Brack batch</span></h2>
      <p class="sh-desc">旧直弦 PNG 对 Rill、Brack 两张原照完全相同，不能证明线能过沿。本班只认真实连续悬线的最低点与每一端的真实合力：最低值取精确悬链线连续解，不取 PNG 像素，也不用抛物线代整根实际线。</p>
    </div>
    <div class="sh-head-actions">
      <button type="button" id="sh-new" class="sh-btn-ghost">换新班（Brack 10 / 等高 6）</button>
      <button type="button" id="sh-handoff" class="sh-btn-ghost">在新页面开本班</button>
    </div>
  </div>

  <section class="card sh-card sh-order" aria-labelledby="sh-order-h">
    <h3 id="sh-order-h">工单条件（本次固定起点）</h3>
    <ul class="sh-chips">
      <li>绳种 <b>Brack</b> 原长 <b>10.00</b></li>
      <li>两端等高 <b>6.00</b></li>
      <li>原跨度 <b>8</b>（半跨 4）</li>
      <li>均匀线重 · 精确悬链线</li>
      <li>真最低坐标 <b class="sh-req">≥ 4.25</b></li>
      <li>每端合力 <b class="sh-req">≤ 7.00</b></li>
      <li>升钩档距 <b>0.50</b>（一次真实半程）</li>
      <li>收索档距 <b>0.25</b></li>
    </ul>
  </section>

  <div class="sh-grid">
    <section class="card sh-card sh-live" aria-labelledby="sh-live-h">
      <div class="sh-line">
        <h3 id="sh-live-h">现场实读与真判</h3>
        <select id="sh-view" aria-label="班单图视图">
          <option value="live">真实悬线</option>
          <option value="old">旧直弦</option>
        </select>
        <span id="sh-stamp" class="sh-stamp" data-approved="false">—</span>
      </div>
      <canvas id="sh-plot" width="161" height="181" aria-label="Brack 弦与 4.25 沿口的实测截面图"></canvas>
      <dl class="sh-reads">
        <div><dt>真最低坐标</dt><dd id="sh-min">–</dd><small id="sh-min-delta"></small></div>
        <div><dt>左端合力 Fₗ</dt><dd id="sh-fl">–</dd><small id="sh-fl-delta"></small></div>
        <div><dt>右端合力 Fᵣ</dt><dd id="sh-fr">–</dd><small id="sh-fr-delta"></small></div>
        <div><dt>锚高 / 自由长</dt><dd id="sh-hl">–</dd><small id="sh-hl-note">两端等高</small></div>
        <div><dt>升钩次数</dt><dd id="sh-lifts">0</dd><small>每次 +0.50 锚高</small></div>
        <div><dt>真实收走自由长</dt><dd id="sh-wound">0.00</dd><small id="sh-wound-note">0 档 × 0.25</small></div>
      </dl>
      <div class="sh-actions">
        <button type="button" id="sh-lift" class="sh-btn-lift">升钩一次 · 真实半程</button>
        <button type="button" id="sh-wind" class="sh-btn-wind">收索一档 · 收 0.25</button>
      </div>
      <p class="sh-reason" id="sh-reason"></p>
      <div class="sh-exports">
        <button type="button" id="sh-png-old">旧直弦 PNG</button>
        <button type="button" id="sh-png-live">实悬线 PNG</button>
        <button type="button" id="sh-csv">实线表 CSV</button>
      </div>
    </section>

    <section class="card sh-card sh-plans" aria-labelledby="sh-plans-h">
      <h3 id="sh-plans-h">真正能交的方案：升钩次数 × 实收长度</h3>
      <p class="sh-hint">下列三项都满足工单，且在「升钩次数」与「真实收走的自由长度」两项上互不被支配（Pareto）。选定目标后，每一步仍须值班员真实按键，动作才写入过程。</p>
      <div id="sh-plans" class="sh-plan-list"></div>
      <div id="sh-target" class="sh-target"></div>
      <details class="sh-grid-detail">
        <summary>全部 24 档真值（含净空不足与超载拦截格，★为 Pareto 方案）</summary>
        <div id="sh-geargrid" class="sh-geargrid"></div>
      </details>
    </section>
  </div>

  <section class="card sh-card sh-contrast" aria-labelledby="sh-contrast-h">
    <div class="sh-line">
      <h3 id="sh-contrast-h">同一端钩 · 同一张旧直弦照：为什么不能给两根索签一样</h3>
      <button type="button" id="sh-goto-rig" class="sh-btn-ghost">到原台实装 Rill / Brack 对照</button>
    </div>
    <div id="sh-contrast-rows" class="sh-contrast-rows"></div>
    <p class="sh-contrast-note">旧直弦 PNG 只画两端等高的水平弦（两索都在锚高 6.00，两张旧照逐字节相同）；真实悬线的最低点与端力随自由长变化。请回原台分别 Mount Rill 与 Brack，切换「Old chord / Hanging cord」并下载两种原照与实线表核对——班单只认真实连续线与两端合力。</p>
  </section>

  <section class="card sh-card sh-logcard" aria-labelledby="sh-log-h">
    <div class="sh-line sh-log-head">
      <h3 id="sh-log-h">每次现场进展（只记真实动作与实测量值）</h3>
      <div class="sh-save-row">
        <button type="button" id="sh-save" class="sh-btn-primary">存班单（JSON · 随班存原照）</button>
        <label class="sh-file-label" for="sh-open">读班单 / 新页开回</label>
        <input type="file" id="sh-open" accept="application/json,.json" hidden>
      </div>
    </div>
    <ol id="sh-log" class="sh-log" aria-live="polite"></ol>
    <p id="sh-status" class="sh-status" role="status"></p>
    <div id="sh-originals" class="sh-originals"></div>
  </section>

  <section class="card sh-card sh-clampcard" aria-labelledby="sh-clamp-h">
    <h3 id="sh-clamp-h">接台两种实斜夹 · 同一完好左端原件分别实核</h3>
    <p class="sh-clamp-params">两夹参数相同：预紧 N₀ = 4，摩擦系数 μ = 0.5；斜夹号 s = +1 或 −1，实法向 n = (1, s)/√2，实切向 t = (−s, 1)/√2。接触判据 N = 4 + F·n &gt; 0；持得住判据 |F·t| ≤ 0.5 N。</p>
    <div id="sh-evidence" class="sh-evidence"></div>
    <div id="sh-clamps" class="sh-clamps"></div>
    <div id="sh-labelcard"></div>
    <div class="sh-clamp-actions">
      <button type="button" id="sh-reread" class="sh-btn-ghost">补读端力并重新实核</button>
      <button type="button" id="sh-record-clamps" class="sh-btn-ghost">把本次双核验记入班单</button>
      <span id="sh-reread-note" class="sh-reread-note">尚未补读</span>
    </div>
    <div id="sh-clamplog" class="sh-clamplog"></div>
  </section>
</div>`;

export function mountShiftSheet(root, options = {}) {
  if (!root) throw new RangeError('A sheet mount root is required.');
  root.classList.add('sh-root');
  root.innerHTML = TEMPLATE;

  let doc = createShift();
  let rereads = 0;
  const standalone = options.standalone === true;

  const $ = selector => root.querySelector(selector);
  const plot = $('#sh-plot');
  const viewSelect = $('#sh-view');
  const statusLine = $('#sh-status');

  function setStatus(message) {
    statusLine.textContent = message;
  }

  function drawPlot(r) {
    const ctx = plot.getContext('2d');
    ctx.putImageData(new ImageData(plate(r, viewSelect.value), width, height), 0, 0);
  }

  function paintLive() {
    const r = shiftReading(doc);
    drawPlot(r);
    const stamp = $('#sh-stamp');
    let className;
    let text;
    if (r.approved) {
      className = 'sh-stamp ok';
      text = '准交 · CLEAR';
    } else if (r.clearance < 0) {
      className = 'sh-stamp block-clear';
      text = '净空不足 · BLOCK';
    } else {
      className = 'sh-stamp block-force';
      text = '端力超限 · BLOCK';
    }
    stamp.className = className;
    stamp.dataset.approved = String(r.approved);
    stamp.textContent = text;

    $('#sh-min').textContent = fmt(r.minimum, 4);
    const minDelta = r.minimum - WORK_ORDER.floor;
    const minDeltaEl = $('#sh-min-delta');
    minDeltaEl.textContent = `对沿口 4.25：${minDelta >= 0 ? '+' : ''}${fmt(minDelta, 4)}`;
    minDeltaEl.className = minDelta >= 0 ? 'sh-pos' : 'sh-neg';

    for (const [id, force] of [['#sh-fl', r.anchorForce], ['#sh-fr', r.anchorForce]]) {
      $(id).textContent = fmt(force, 4);
      const delta = WORK_ORDER.forceLimit - force;
      const note = $(`${id}-delta`);
      if (note) {
        note.textContent = `限 7.00：余量 ${delta >= 0 ? '+' : ''}${fmt(delta, 4)}`;
        note.className = delta >= 0 ? 'sh-pos' : 'sh-neg';
      }
    }
    $('#sh-hl').textContent = `${fmt(r.height, 2)} / ${fmt(r.length, 2)}`;
    $('#sh-lifts').textContent = String(r.lift);
    const wound = r.original - r.length;
    $('#sh-wound').textContent = fmt(wound, 2);
    $('#sh-wound-note').textContent = `${r.winds} 档 × 0.25`;

    $('#sh-lift').disabled = r.lift >= WORK_ORDER.maxLift;
    $('#sh-wind').disabled = r.length - WORK_ORDER.windingPitch < WORK_ORDER.shortestFree;

    const reason = $('#sh-reason');
    if (r.approved) {
      reason.className = 'sh-reason sh-ok-text';
      reason.textContent = '两条硬判据同时成立：连续线最低点过 4.25 沿口，左右两端合力均不超过 7.00。';
    } else {
      reason.className = 'sh-reason sh-bad-text';
      const parts = [];
      if (r.clearance < 0) parts.push(`最低点 ${fmt(r.minimum, 4)} 低于 4.25（差 ${fmt(-r.clearance, 4)}）`);
      if (r.overloaded) parts.push(`端合力 ${fmt(r.anchorForce, 4)} 超过 7.00（净空即使够也仍拦截）`);
      reason.textContent = `拦截：${parts.join('；')}。`;
    }
  }

  function planCard(plan) {
    const selected = doc.selectedPlanId === plan.id;
    const meterLift = Math.min(1, plan.lifts / WORK_ORDER.maxLift);
    const meterWind = Math.min(1, plan.woundLength / 1.25);
    return `
      <article class="sh-plan ${selected ? 'is-target' : ''}" data-plan-card="${esc(plan.id)}">
        <header class="sh-plan-head">
          <span class="sh-code">${esc(plan.code)}</span>
          <h4>${esc(plan.title)}</h4>
          <span class="sh-verdict ok">真能交</span>
        </header>
        <div class="sh-plan-actions">${plan.actions.map(a => `<code>${esc(ACTION_LABELS[a] ?? a)}</code>`).join('<span class="sh-arrow">→</span>')}</div>
        <dl class="sh-plan-metrics">
          <div><dt>升钩次数</dt><dd>${plan.lifts} 次</dd></div>
          <div><dt>实收自由长</dt><dd>${fmt(plan.woundLength, 2)}<small>（${plan.winds} 档）</small></dd></div>
          <div><dt>终态最低坐标</dt><dd>${fmt(plan.minimum, 4)}<small class="sh-pos">裕 +${fmt(plan.clearanceMargin, 4)}</small></dd></div>
          <div><dt>每端合力</dt><dd>${fmt(plan.endForce, 4)}<small class="${plan.forceMargin >= 0 ? 'sh-pos' : 'sh-neg'}">裕 ${fmt(plan.forceMargin, 4)}</small></dd></div>
        </dl>
        <div class="sh-meters">
          <div class="sh-meter"><span>升钩代价</span><i style="--fill:${meterLift * 100}%"></i><b>${plan.lifts}/2</b></div>
          <div class="sh-meter"><span>收索代价</span><i style="--fill:${meterWind * 100}%"></i><b>${fmt(plan.woundLength, 2)}/1.25</b></div>
        </div>
        <p class="sh-costnote">${esc(plan.costNote)}</p>
        <div class="sh-plan-btns">
          <button type="button" data-act="select" data-id="${esc(plan.id)}">定为目标方案</button>
          <button type="button" class="sh-btn-primary" data-act="next" data-id="${esc(plan.id)}">执行下一步真实动作</button>
        </div>
      </article>`;
  }

  function paintPlans() {
    $('#sh-plans').innerHTML = doc.plans.map(planCard).join('');
    const plan = selectedPlan(doc);
    const target = $('#sh-target');
    if (!plan) {
      target.innerHTML = '<p class="sh-target-empty">尚未选定目标方案。可直接用左侧升钩/收索按钮实做，或在某张方案卡上点「定为目标方案」。值班员应至少实做一条保原长（P3）与一条不升台（P1）方案并对照代价。</p>';
      return;
    }
    const progress = planProgress(doc, plan);
    const next = progress.guidedNext;
    target.innerHTML = `
      <div class="sh-target-box">
        <div class="sh-target-title">目标：${esc(plan.code)} · ${esc(plan.title)} ${progress.complete ? '<span class="sh-verdict ok">已走完</span>' : ''}</div>
        <div class="sh-target-counts">
          <span>升钩 <b>${progress.lifts}/${progress.liftsRequired}</b></span>
          <span>收索 <b>${progress.winds}/${progress.windsRequired}</b> 档（实收 ${fmt(progress.winds * WORK_ORDER.windingPitch, 2)}）</span>
        </div>
        <div class="sh-target-btns">
          <button type="button" class="sh-btn-primary" data-act="guided" ${next ? '' : 'disabled'}>
            ${next ? `执行下一步：${esc(ACTION_LABELS[next])}` : '目标动作已全部完成'}
          </button>
        </div>
      </div>`;
  }

  function paintGearGrid() {
    const cells = new Map(enumerateGearGrid().map(cell => [cell.key, cell]));
    const paretoKeys = new Set(doc.plans.map(p => p.key));
    const head = ['升钩＼收档', ...Array.from({length: 8}, (_, w) => `${w}档`)]
      .map((label, i) => `<th scope="col">${esc(label)}</th>`).join('');
    const rows = [0, 1, 2].map(lifts => {
      const tds = Array.from({length: 8}, (_, winds) => {
        const cell = cells.get(`${lifts}:${winds}`);
        const cls = cell.passes ? 'g-ok' : cell.blockedByClearance ? 'g-clear' : 'g-force';
        const star = paretoKeys.has(cell.key) ? '<span class="sh-star" title="Pareto 方案">★</span>' : '';
        const planId = doc.plans.find(p => p.key === cell.key)?.id ?? '';
        return `<td class="g-cell ${cls} ${planId ? 'g-pareto' : ''}" ${planId ? `data-act="select" data-id="${esc(planId)}" role="button" tabindex="0"` : ''}
          title="升钩 ${lifts} 次 / 收 ${winds} 档：最低 ${fmt(cell.minimum, 6)}，端力 ${fmt(cell.endForce, 6)}；${esc(cell.reasons.join('；') || '满足工单')}">
          ${star}<b>${fmt(cell.minimum, 2)}</b><small>F ${fmt(cell.endForce, 2)}</small>
        </td>`;
      }).join('');
      return `<tr><th scope="row">${lifts} 次</th>${tds}</tr>`;
    }).join('');
    $('#sh-geargrid').innerHTML = `<table class="sh-geartable"><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table>`;
  }

  function paintContrast() {
    const rows = stockComparison();
    $('#sh-contrast-rows').innerHTML = rows.map(c => `
      <article class="sh-stock ${c.approved ? 'ok' : 'bad'}">
        <header>
          <b>${esc(c.label)}</b>
          <span class="sh-verdict ${c.approved ? 'ok' : 'bad'}">真实悬线：${c.approved ? '可过沿' : '不能过沿'}</span>
        </header>
        <dl class="sh-stock-metrics">
          <div><dt>旧直弦（两索相同）</dt><dd>水平 y=${fmt(c.oldChordHeight, 2)} · 旧照相同</dd></div>
          <div><dt>真实最低坐标</dt><dd>${fmt(c.minimum, 4)}<small class="${c.clearance >= 0 ? 'sh-pos' : 'sh-neg'}"> 对 4.25：${c.clearance >= 0 ? '+' : ''}${fmt(c.clearance, 4)}</small></dd></div>
          <div><dt>每端合力</dt><dd>${fmt(c.endForce, 4)}<small class="${c.endForce <= 7 ? 'sh-pos' : 'sh-neg'}"> 限 7.00</small></dd></div>
        </dl>
      </article>`).join('');
  }

  function paintLog() {
    const log = $('#sh-log');
    if (!doc.progress.length) {
      log.innerHTML = '<li class="sh-empty">过程为空：方案步序不会预写进过程；只有真实按下升钩/收索（或方案的下一步）后，才在此记录动作与实测量值。</li>';
      return;
    }
    log.innerHTML = doc.progress.map(entry => `
      <li class="sh-log-entry ${entry.approved ? 'is-ok' : 'is-block'}">
        <span class="sh-log-seq">#${entry.seq}</span>
        <span class="sh-log-action">${esc(entry.label)}</span>
        <span class="sh-log-read">最低 <b>${fmt(entry.minimum, 4)}</b> · 端力 <b>${fmt(entry.endForce, 4)}</b> · ${entry.approved ? '<span class="sh-pos">准交</span>' : `<span class="sh-neg">拦截：${esc((entry.blockedBy || []).join('/') || '未达标')}</span>`}</span>
        ${entry.at ? `<time>${esc(new Date(entry.at).toLocaleTimeString())}</time>` : ''}
      </li>`).join('');
  }

  function paintOriginals() {
    const box = $('#sh-originals');
    const pngs = doc.artifacts.png || {};
    const labels = {
      currentLive: '当前台 · 实悬线原照',
      currentOld: '当前台 · 旧直弦原照',
      preserveLive: '保原长批 · 实悬线原照',
      preserveOld: '保原长批 · 旧直弦原照',
    };
    const figures = Object.entries(pngs).filter(([, dataUrl]) => typeof dataUrl === 'string' && dataUrl.startsWith('data:image/png'))
      .map(([key, dataUrl]) => `
        <figure class="sh-original">
          <img src="${dataUrl}" alt="${esc(labels[key] ?? key)}" width="161" height="181">
          <figcaption>${esc(labels[key] ?? key)}</figcaption>
          <a href="${dataUrl}" download="${esc(key)}.png">下载原件</a>
        </figure>`).join('');
    box.innerHTML = figures ? `<h4>随班存读的旧原件</h4><div class="sh-original-row">${figures}</div>` : '';
  }

  function paintEvidence() {
    const e = doc.evidence;
    const sealOk = verifyEvidenceSeal(e);
    $('#sh-evidence').innerHTML = `
      <div class="sh-ev-grid">
        <div><span>发件记录</span><b>${esc(e.recordId)}</b></div>
        <div><span>固定批次</span><b>${esc(e.batchName)}（${e.actions.map(esc).join(' → ')}）</b></div>
        <div><span>端别 / 坐标</span><b>左端 · x 指向跨中、y 向下</b></div>
        <div><span>真实有向端力 F</span><b class="sh-fvec">F = (${fmt(e.F.x, 6)}, ${fmt(e.F.y, 6)})</b></div>
        <div><span>合力 |F|</span><b>${fmt(e.resultant, 6)} <small>（工单端限 7.00，仅作对照）</small></b></div>
        <div><span>原件封存</span><b class="${sealOk ? 'sh-pos' : 'sh-neg'}">${sealOk ? `seal ${esc(e.seal)} 校验通过` : '封存校验失败：证据可能被改写'}</b></div>
      </div>
      <p class="sh-ev-note">接台固定使用这条完好端记录；不换用 Rill 或另一根索的端力，也不仅凭 |F| ≤ 7 签字。切换斜夹号、补读都只生成派生核验，不改写本证据。</p>`;
  }

  function clampCard(check) {
    return `
      <article class="sh-clamp ${check.held ? 'hold' : 'slip'}" data-s="${check.s}">
        <header>
          <h4>实斜夹 s = ${check.sLabel}</h4>
          <span class="sh-verdict ${check.held ? 'ok' : 'bad'}">${check.held ? '真持 · HOLD' : '滑动 · SLIP'}</span>
        </header>
        <table class="sh-clamp-table">
          <tbody>
            <tr><th>实法向 n=(1,s)/√2</th><td>(${fmt(check.n.x, 5)}, ${fmt(check.n.y, 5)})</td></tr>
            <tr><th>实切向 t=(−s,1)/√2</th><td>(${fmt(check.t.x, 5)}, ${fmt(check.t.y, 5)})</td></tr>
            <tr><th>F·n</th><td>${fmt(check.forceNormal, 6)}</td></tr>
            <tr><th>接触 N = 预紧 4 + F·n</th><td><b>${fmt(check.normalLoad, 6)}</b>　${check.contact ? '<span class="sh-pos">N &gt; 0 · 接触</span>' : '<span class="sh-neg">N ≤ 0 · 不接触</span>'}</td></tr>
            <tr><th>切向负荷 F·t（有符号）</th><td>${fmt(check.forceTangent, 6)}</td></tr>
            <tr><th>切向大小 |F·t|</th><td><b>${fmt(check.tangentialMagnitude, 6)}</b></td></tr>
            <tr><th>抗滑容量 0.5·N</th><td>${fmt(check.capacity, 6)}</td></tr>
            <tr><th>实核判据</th><td>${check.tangentialMagnitude <= check.capacity
              ? `<span class="sh-pos">|F·t| ≤ 0.5N（负荷/容量 ${fmt(check.utilization, 3)} ≤ 1）→ 持得住</span>`
              : `<span class="sh-neg">|F·t| &gt; 0.5N（负荷/容量 ${fmt(check.utilization, 3)} &gt; 1）→ 夹不住、真滑</span>`}</td></tr>
          </tbody>
        </table>
      </article>`;
  }

  function paintClamps() {
    const checks = verifyBothClamps(doc.evidence.F);
    $('#sh-clamps').innerHTML = checks.map(clampCard).join('');
    const label = returnLabelJudgments(doc.evidence.F);
    $('#sh-labelcard').innerHTML = `
      <div class="sh-label-box">
        <h4>返标相容判断（返标只读到倾角绝对值 45°）</h4>
        <div class="sh-label-pair">
          <span class="sh-label-judge ${label.checks[0].held ? 'ok' : 'bad'}">与返标相容 · s=+1：${label.checks[0].held ? '接触且真持' : '接触但滑动'}</span>
          <span class="sh-label-judge ${label.checks[1].held ? 'ok' : 'bad'}">与返标相容 · s=-1：${label.checks[1].held ? '接触且真持' : '接触但滑动'}</span>
        </div>
        <p>${esc(label.conclusion)}</p>
      </div>`;
    $('#sh-reread-note').textContent = rereads
      ? `已补读实核 ${rereads} 次 · 证据 seal ${esc(doc.evidence.seal)} 未变`
      : '尚未补读';
  }

  function paintClampLog() {
    const box = $('#sh-clamplog');
    if (!doc.clampLog.length) {
      box.innerHTML = '';
      return;
    }
    box.innerHTML = `<h4>夹核记录（派生核验，不改动原件）</h4><ol>${doc.clampLog.map(entry => `
      <li>#${entry.seq} ${esc(entry.evidenceRecordId)} seal ${esc(entry.evidenceSeal ?? '–')}：
        ${entry.results.map(r => `s=${r.sLabel ?? (r.s === 1 ? '+1' : '-1')} ${r.held ? '持' : '滑'}`).join('；')}
        ${entry.at ? `<time>${esc(new Date(entry.at).toLocaleTimeString())}</time>` : ''}
      </li>`).join('')}</ol>`;
  }

  function paintAll() {
    paintLive();
    paintPlans();
    paintGearGrid();
    paintContrast();
    paintLog();
    paintOriginals();
    paintEvidence();
    paintClamps();
    paintClampLog();
  }

  function doAction(action) {
    try {
      applyShiftAction(doc, action, new Date().toISOString());
      paintAll();
      const r = shiftReading(doc);
      const plan = matchingPlan(doc);
      let message = `已真实执行「${ACTION_LABELS[action]}」：最低 ${fmt(r.minimum, 4)}，端力 ${fmt(r.anchorForce, 4)}，${r.approved ? '当前态满足工单。' : '当前态仍被拦截。'}`;
      if (plan) message += `  当前计数正好走完 Pareto 方案 ${plan.code}「${plan.title}」。`;
      setStatus(message);
    } catch (error) {
      paintAll();
      setStatus(`动作被 rig 机械止挡拒绝：${error.message}`);
    }
  }

  function doGuided(planId) {
    try {
      if (planId) selectPlan(doc, planId);
      const plan = selectedPlan(doc);
      if (!plan) {
        setStatus('请先在方案卡上选定目标方案。');
        return;
      }
      const next = nextGuidedAction(doc, plan);
      if (!next) {
        paintAll();
        setStatus(`目标「${plan.title}」动作已走完：最低 ${fmt(plan.minimum, 4)}、端力 ${fmt(plan.endForce, 4)}，两项硬判据均过。`);
        return;
      }
      doAction(next);
      const progress = planProgress(doc, plan);
      if (progress.complete) {
        setStatus(`方案 ${plan.code}「${plan.title}」实做完成并真交：最低 ${fmt(shiftReading(doc).minimum, 4)} ≥ 4.25，端力 ${fmt(shiftReading(doc).anchorForce, 4)} ≤ 7.00。`);
      }
    } catch (error) {
      setStatus(`引导动作失败：${error.message}`);
    }
  }

  /* ----------------------------- wiring ----------------------------- */

  $('#sh-lift').addEventListener('click', () => doAction('lift'));
  $('#sh-wind').addEventListener('click', () => doAction('wind'));
  viewSelect.addEventListener('change', paintLive);

  $('#sh-new').addEventListener('click', () => {
    doc = createShift();
    rereads = 0;
    paintAll();
    setStatus('已换新班：Brack 回到自由长 10.00、两端等高 6.00、零升钩零收索；过程已清空，原方案与夹核原件仍按工单重建。');
  });

  root.addEventListener('click', event => {
    const trigger = event.target.closest('[data-act]');
    if (!trigger || !root.contains(trigger)) return;
    const act = trigger.dataset.act;
    const id = trigger.dataset.id;
    if (act === 'select') {
      try {
        selectPlan(doc, id);
        paintPlans();
        setStatus(`已把「${id}」设为目标方案；步序仍需真实按键执行。`);
      } catch (error) {
        setStatus(error.message);
      }
    } else if (act === 'next') {
      doGuided(id);
    } else if (act === 'guided') {
      doGuided(null);
    }
  });

  function downloadDataUrl(dataUrl, name) {
    const link = document.createElement('a');
    link.href = dataUrl;
    link.download = name;
    document.body.appendChild(link);
    link.click();
    link.remove();
  }

  $('#sh-png-old').addEventListener('click', () => {
    downloadDataUrl(canvasDataUrl(plate(shiftReading(doc), 'old')), 'brack-shift-old-chord.png');
  });
  $('#sh-png-live').addEventListener('click', () => {
    downloadDataUrl(canvasDataUrl(plate(shiftReading(doc), 'live')), 'brack-shift-live-cord.png');
  });
  $('#sh-csv').addEventListener('click', () => {
    downloadBlob(new Blob([traceCsv(shiftReading(doc))], {type: 'text/csv'}), 'brack-shift-trace.csv');
  });

  $('#sh-save').addEventListener('click', () => {
    try {
      const r = shiftReading(doc);
      const batchR = preserveLengthReading();
      doc.artifacts.png = {
        currentOld: canvasDataUrl(plate(r, 'old')),
        currentLive: canvasDataUrl(plate(r, 'live')),
        preserveOld: canvasDataUrl(plate(batchR, 'old')),
        preserveLive: canvasDataUrl(plate(batchR, 'live')),
      };
      doc.artifacts.traceCsvCurrent = traceCsv(r);
      doc.artifacts.traceCsvPreserve = traceCsv(batchR);
      const name = `catenary-outgoing-shift-${doc.rig.cord}-${doc.progress.length}steps.json`;
      downloadBlob(new Blob([saveShift(doc)], {type: 'application/json'}), name);
      paintOriginals();
      setStatus(`班单已存：含三张 Pareto 原方案、${doc.progress.length} 条现场进展、保全原长左端原件与两种原照；可用「读班单」在新页面开回。`);
    } catch (error) {
      setStatus(`存班失败：${error.message}`);
    }
  });

  $('#sh-open').addEventListener('change', async event => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      doc = openShift(text);
      rereads = 0;
      paintAll();
      const r = shiftReading(doc);
      setStatus(`班单已读回：${doc.rig.cord}，真实动作 ${doc.rig.actions.length} 步、进展 ${doc.progress.length} 条；当前最低 ${fmt(r.minimum, 4)}、端力 ${fmt(r.anchorForce, 4)}（${r.approved ? '准交' : '仍拦截'}）。`);
    } catch (error) {
      setStatus(`读班失败：${error.message}`);
    } finally {
      input.value = '';
    }
  });

  $('#sh-handoff').addEventListener('click', () => {
    try {
      localStorage.setItem(SHIFT_HANDOFF_KEY, saveShift(doc));
      window.open('shift.html#handoff', '_blank', 'noopener');
      setStatus('已把本班单交给新页面（shift.html#handoff）打开；同样可先存 JSON，再在新页面用「读班单」开回。');
    } catch (error) {
      setStatus(`新页面交接失败：${error.message}（可改用存班后在 shift.html 读文件）。`);
    }
  });

  $('#sh-reread').addEventListener('click', () => {
    rereads += 1;
    paintClamps();
    setStatus(`已对同一封存端记录补读并重新实核两夹（第 ${rereads} 次）；证据 seal ${doc.evidence.seal} 保持不变。`);
  });

  $('#sh-record-clamps').addEventListener('click', () => {
    try {
      logClampRun(doc, verifyBothClamps(doc.evidence.F), new Date().toISOString());
      paintClampLog();
      setStatus('本次 s=+1 / s=-1 双核验已写入班单夹核记录；改变斜夹与补读均未改写原出线证据。');
    } catch (error) {
      setStatus(`记录夹核失败：${error.message}`);
    }
  });

  $('#sh-goto-rig').addEventListener('click', () => {
    const stockSelect = document.getElementById('stock');
    if (stockSelect) {
      stockSelect.scrollIntoView({behavior: 'smooth', block: 'center'});
      stockSelect.focus();
      setStatus('已定位到原台绳种选择：分别 Mount Brack 与 Rill，用视图切换和两种 PNG 对照同一旧弦照。');
    } else {
      window.location.href = 'index.html';
    }
  });

  // Standalone new page: pick up the handoff document written by index page.
  if (standalone && window.location.hash === '#handoff') {
    try {
      const raw = window.localStorage.getItem(SHIFT_HANDOFF_KEY);
      if (raw) {
        doc = openShift(raw);
        paintAll();
        setStatus('已从原台新页面交接开回班单；可继续真实动作并逐档核验。');
        return {getDoc: () => doc};
      }
    } catch (error) {
      setStatus(`交接班单打开失败：${error.message}；请用「读班单」打开存好的 JSON。`);
    }
  }

  paintAll();

  const controller = {
    getDoc: () => doc,
    reload: next => { doc = next; paintAll(); },
  };
  return controller;
}

// Re-export the pure surface for consumers that import the panel module.
export {
  createShift,
  applyShiftAction,
  selectPlan,
  shiftReading,
  buildPlans,
  verifyBothClamps,
  returnLabelJudgments,
};
